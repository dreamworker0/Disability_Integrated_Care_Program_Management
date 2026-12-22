# 배포 전용 서비스 계정 만들기 (최소 권한)

> CI 배포(`.github/workflows/deploy.yml`)가 쓸 **배포 전용 서비스 계정**을 최소 권한으로 만드는
> 절차입니다. [ADR-0006](decisions/0006-cloud-migration-deploy-leg.md) Phase 0-1 / (4) 에 해당하며,
> **Actions 를 켜기 전 남은 마지막 선행 조건**입니다.
>
> ⚠️ 이 문서의 역할 목록은 **이 저장소가 실제로 배포하는 것에서 역산한 시작점**입니다.
> GCP 프로젝트에서 실제로 시도해 보지 않고 확정할 수 없는 부분이 있어, 4절의 검증 절차로
> 좁혀 나가는 방식을 함께 적었습니다. 2세대 Functions 배포는 필요한 역할이 특히 많고
> 문서화가 잘 안 된 영역이라, **한두 번의 반복을 예상하는 것이 정상**입니다.

---

## 1. 원칙

- **새로 만든다.** 기존 키(개인 계정, 다른 프로젝트에서 쓰던 것)를 재사용하지 않는다.
  이 계정이 하는 일은 "CI 가 통합돌봄 프로젝트에 배포한다" 하나뿐이어야 한다.
- **`Owner`/`Editor` 를 주지 않는다.** 두 역할은 Firestore 데이터 읽기·쓰기, 사용자 삭제,
  결제 설정 변경까지 포함한다. 이 저장소는 장애인 복지 서비스의 다기관 운영 데이터를 다루므로
  배포 계정이 이용자 데이터에 닿을 이유가 없다.
- **키는 GitHub Secrets 에만 둔다.** 클라우드 세션 환경변수 칸에 넣지 않는다 — 그쪽은 비밀
  저장소가 아니고, 환경을 쓰는 누구나 값을 읽을 수 있다(ADR-0006 참고).
- **장수명 키는 과도기 수단이다.** 더 나은 방식은 6절의 Workload Identity Federation 이다.

---

## 2. 이 저장소가 실제로 배포하는 것

역할 목록은 여기서 나온다. `deploy.yml` 은 `hosting`, `functions`, `firestore:rules`,
`firestore:indexes` 를 배포하고, 2026-09-26 부터 별도 스텝으로 `storage`(Storage 규칙)도 배포한다.

| 배포 대상 | 내용 | 권한에 미치는 영향 |
|---|---|---|
| Hosting | 정적 번들 | Hosting 릴리스 생성 |
| Firestore rules | `firestore.rules` | Firebase Rules 배포 |
| Storage rules | `storage.rules` | Firebase Rules 배포(버킷 대상) — `firebaserules.admin` + `storage.admin` + `firebase.viewer` 로 충분할 것으로 보나, 첫 자동 배포로 확인 전. 실패하면 이 스텝만 빨간불이 된다 |
| Firestore indexes | `firestore.indexes.json` | Datastore 인덱스 관리 |
| Functions — callable/HTTP | 19 callable + `holidayProxy`(onRequest) | **2세대 = Cloud Run + Artifact Registry + Cloud Build** |
| Functions — Firestore 트리거 | 5개 (`setCustomClaims` 등) | **Eventarc + Pub/Sub** |
| Functions — 스케줄러 | 7개 (`backupFirestore` 등) | **Cloud Scheduler + Pub/Sub** |
| Functions — Auth 트리거 | 없음 — 1세대 `onUserDelete` 는 2026-12-08 Node 24 전환 때 스케줄러 `anonymizeDeletedAuthUsers` 로 바뀌었다 | (1세대 함수는 nodejs24 를 지원하지 않는다) |
| Functions — 비밀 5개 | `ALIMTALK_PROXY_TOKEN`, `ANTHROPIC_API_KEY`(2026-12-16 추가), `GEMINI_API_KEY`, `GMAIL_APP_PASSWORD`, `TOSS_SECRET_KEY` | **Secret Manager** — 배포 시 런타임 SA 에 접근 권한을 부여해야 한다 |

`HOLIDAY_API_KEY` 는 `defineString` 파라미터로 `.env` 에서 오므로 Secret Manager 와 무관하다.

여기에 하나 더 — 배포 직후 도는 `npm run verify:invoker-bindings` 가 **Cloud Run IAM 을 읽으므로**
`run.services.getIamPolicy` 권한이 필요하다(`roles/run.admin` 에 포함).

---

## 3. 계정 생성과 역할 부여

`gcloud` 가 설치되고 `disability-integrated-care` 에 대한 관리 권한으로 로그인된 상태에서 실행한다.

### 3.1 변수 준비

```bash
export PROJECT_ID=disability-integrated-care
export SA_NAME=github-deploy
export SA_EMAIL="${SA_NAME}@${PROJECT_ID}.iam.gserviceaccount.com"

# 런타임 SA(함수가 실제로 실행될 때의 신분)
# ⚠️ 이 프로젝트는 계정이 둘 얽혀 있다. 배포 때 ActAs 를 요구한 것은 App Engine 기본 SA 였고(2026-08-08),
#    함수 37개가 실제로 실행되는 신분은 Compute 기본 SA 다(2026-12-22 실측).
#    serviceAccountUser 는 둘 다에 유지하고, 런타임 권한 문제는 Compute 쪽을 본다.
export PROJECT_NUMBER=$(gcloud projects describe "$PROJECT_ID" --format='value(projectNumber)')
export RUNTIME_SA_APPENGINE="${PROJECT_ID}@appspot.gserviceaccount.com"
export RUNTIME_SA_COMPUTE="${PROJECT_NUMBER}-compute@developer.gserviceaccount.com"
```

### 3.2 계정 생성

```bash
gcloud iam service-accounts create "$SA_NAME" \
  --project "$PROJECT_ID" \
  --display-name "GitHub Actions 배포 전용" \
  --description "deploy.yml 전용. 배포 외 용도로 쓰지 않는다."
```

### 3.3 프로젝트 수준 역할

```bash
for ROLE in \
  roles/firebasehosting.admin \
  roles/firebaserules.admin \
  roles/datastore.indexAdmin \
  roles/cloudfunctions.admin \
  roles/run.admin \
  roles/eventarc.admin \
  roles/cloudscheduler.admin \
  roles/pubsub.editor \
  roles/artifactregistry.admin \
  roles/cloudbuild.builds.editor \
  roles/storage.admin \
  roles/secretmanager.admin \
  roles/serviceusage.serviceUsageConsumer \
  roles/firebase.viewer
do
  gcloud projects add-iam-policy-binding "$PROJECT_ID" \
    --member "serviceAccount:${SA_EMAIL}" --role "$ROLE" --condition=None
done
```

각 역할이 왜 필요한지:

| 역할 | 이유 |
|---|---|
| `firebasehosting.admin` | Hosting 릴리스 생성 |
| `firebaserules.admin` | `firestore.rules` 배포 |
| `datastore.indexAdmin` | `firestore.indexes.json` 반영. **데이터 읽기 권한은 없다**(의도적) |
| `cloudfunctions.admin` | 함수 생성·수정·삭제 (2026-12-08 1세대 `onUserDelete` 삭제 배포에도 쓰였다) |
| `run.admin` | 2세대 함수는 Cloud Run 서비스. invoker 바인딩 조회·설정도 여기 포함 |
| `eventarc.admin` | Firestore 트리거 5개가 Eventarc 를 쓴다 |
| `cloudscheduler.admin` | 스케줄 함수 6개 |
| `pubsub.editor` | Eventarc·Scheduler 가 내부적으로 Pub/Sub 토픽을 만든다 |
| `artifactregistry.admin` | 2세대 빌드 이미지 저장. **첫 배포 때 저장소를 새로 만들어야 하므로** `writer` 로는 부족할 수 있다 |
| `cloudbuild.builds.editor` | 2세대는 Cloud Build 로 컨테이너를 빌드한다 |
| `storage.admin` | 함수 소스가 `gcf-sources-*` 버킷에 업로드된다. 첫 배포 때 버킷 생성이 필요하다 |
| `secretmanager.admin` | 비밀 4개를 함수에 바인딩할 때 **런타임 SA(Compute 기본 SA)에 접근 권한을 부여**해야 한다 |
| `serviceusage.serviceUsageConsumer` | API 활성화 여부 확인 |
| `firebase.viewer` | Firebase CLI 가 프로젝트 메타데이터를 읽는다 |

### 3.4 런타임 SA 에 대한 `serviceAccountUser` — 프로젝트 전체가 아니라 그 계정에만

2세대 함수를 배포할 때 배포 계정은 **런타임 SA 로 함수를 실행하도록 지정**한다. 그래서
그 SA(이 프로젝트는 3.1 의 두 계정)에 대한 `iam.serviceAccountUser` 가 필요하다. 프로젝트 수준으로 주면 *모든* 서비스
계정을 가장할 수 있게 되므로, **해당 SA 리소스에만** 준다.

> ⚠️ **이 단계를 빼먹으면 3절의 프로젝트 수준 역할을 전부 제대로 줘도 functions 배포만
> 실패한다.** 그리고 **프로젝트 IAM 화면(`iam-admin/iam`)에는 이 바인딩이 보이지 않는다** —
> 서비스 계정 리소스에 붙는 권한이라 그 목록의 대상이 아니다. 2026-08-08 에 실제로
> 겪었다: 프로젝트 IAM 만 보고 "역할이 충분하다"고 판단했으나 배포가 아래 에러로 멈췄다.
>
> ```
> Error: Missing permissions required for functions deploy. You must have permission
> iam.serviceAccounts.ActAs on service account disability-integrated-care@appspot.gserviceaccount.com.
> ```
>
> 이 에러 메시지가 런타임 SA 의 정확한 주소를 알려주므로, **런타임 SA 를 모르겠으면 일부러
> 한 번 실패시켜 확인하는 것이 가장 빠르다.** (하나만 배포되는 상태를 만들지 않으려면
> `deploy.yml` 의 `scope: functions-rules-indexes` 로 좁혀서 시도한다.)
>
> 현재 상태 확인은 이렇게 한다:
> ```bash
> gcloud iam service-accounts get-iam-policy "$RUNTIME_SA_APPENGINE" --project "$PROJECT_ID"
> gcloud iam service-accounts get-iam-policy "$RUNTIME_SA_COMPUTE" --project "$PROJECT_ID"
> ```

```bash
# 두 계정 모두에 준다
gcloud iam service-accounts add-iam-policy-binding "$RUNTIME_SA_APPENGINE" \
  --project "$PROJECT_ID" \
  --member "serviceAccount:${SA_EMAIL}" \
  --role roles/iam.serviceAccountUser

gcloud iam service-accounts add-iam-policy-binding "$RUNTIME_SA_COMPUTE" \
  --project "$PROJECT_ID" \
  --member "serviceAccount:${SA_EMAIL}" \
  --role roles/iam.serviceAccountUser
```

> PowerShell 에서는 줄바꿈이 `\` 가 아니라 백틱(`` ` ``)이다. 헷갈리면 **한 줄로** 붙여넣는다.

### 3.5 넓은 역할로 시작하고 싶다면

시행착오를 줄이려면 `roles/firebase.developAdmin` 하나로 시작하는 방법이 있다. 다만 이 역할은
**Firestore 데이터 접근을 포함**하므로 1절의 원칙과 어긋난다. 쓰더라도 배포가 성공하는 것을
확인한 뒤 3.3 의 목록으로 **반드시 되돌릴 것**. 되돌리지 않으면 "임시로 넓게 열어두고 잊는"
전형적인 경로가 된다.

---

## 4. 검증 — 좁게 시작해서 넓힌다

한 번에 전체 배포를 시도하지 않는다. 부족한 역할은 이 순서로 찾는 게 가장 빠르다.

### 4.1 키 발급과 로컬 확인

```bash
gcloud iam service-accounts keys create /tmp/deploy-sa.json \
  --iam-account "$SA_EMAIL" --project "$PROJECT_ID"

export GOOGLE_APPLICATION_CREDENTIALS=/tmp/deploy-sa.json
npx firebase-tools projects:list          # 계정이 프로젝트를 보는지
npm run verify:invoker-bindings           # Cloud Run IAM 읽기 권한 확인
```

`verify:invoker-bindings` 가 통과하면 `run.services.getIamPolicy` 가 되는 것이고, 동시에
현재 운영 환경의 invoker 바인딩 상태도 함께 점검된다.

### 4.2 단계별 배포 시도

```bash
npx firebase-tools deploy --only hosting --project "$PROJECT_ID"
npx firebase-tools deploy --only firestore:rules,firestore:indexes --project "$PROJECT_ID"
npx firebase-tools deploy --only functions --project "$PROJECT_ID"
npm run verify:invoker-bindings --project "$PROJECT_ID"
```

`--only functions` 가 가장 까다롭다. 실패하면 에러 메시지에 **부족한 권한 이름이 그대로
나온다**(예: `Permission 'eventarc.triggers.create' denied`). 그 권한을 포함하는 역할을 찾아
추가하고 다시 시도한다. 역할을 짐작해서 미리 넓게 주는 것보다 이 방식이 결과적으로 좁다.

```bash
# 특정 권한이 어느 역할에 있는지 찾기
gcloud iam roles list --filter="includedPermissions:eventarc.triggers.create" --limit 5
```

### 4.3 다 되면 키 정리

```bash
unset GOOGLE_APPLICATION_CREDENTIALS
shred -u /tmp/deploy-sa.json   # 없으면 rm -f
```

로컬 확인이 끝난 키는 지운다. GitHub Secret 에 넣을 키는 5절에서 새로 발급하는 편이 낫다 —
로컬 디스크를 거친 키를 CI 에 그대로 쓰지 않는다.

---

## 5. GitHub 에 등록

Settings → Secrets and variables → Actions.

| 종류 | 이름 | 값 |
|---|---|---|
| Secret | `FIREBASE_SERVICE_ACCOUNT` | 서비스 계정 JSON **전체** (`{` 부터 `}` 까지) |
| Secret | `ENV_FILE` | 루트 `.env` **+ `functions/.env`** 를 합친 내용 (아래 참고) |
| Secret | `HOLIDAY_API_KEY` | 공휴일 API 키 — `deploy.yml` 이 `functions/.env` 에만 덧붙인다 |
| ~~Secret~~ | ~~`EMAILJS_PRIVATE_KEY`~~ | **폐기(2026-11)** — EmailJS 를 쓰지 않아 `deploy.yml` 이 더는 주입하지 않는다. 남아 있으면 리포 시크릿에서 삭제 |
| Variable | `FIREBASE_PROJECT_ID` | `disability-integrated-care` |

`GEMINI_REVIEW_API_KEY` 는 **넣지 않는다** — ADR-0006 (6) 참고(무료 티어는 전송 코드가 모델
학습에 쓰일 수 있어 보류 대상이다).

### `ENV_FILE` 은 두 파일의 합집합이다

`deploy.yml` 은 `ENV_FILE` **하나**로 루트 `.env`(프런트엔드 빌드용)와 `functions/.env`
(백엔드용)를 **둘 다** 만든다. 그런데 로컬 개발 환경은 보통 그 둘이 나뉘어 있다 —
`VITE_FIREBASE_*` 는 루트 `.env` 에, `ALIMTALK_PROXY_URL` 같은 백엔드 변수는 `functions/.env`
에 있다. 따라서 **루트 `.env` 만 넣으면 백엔드 변수가 빠져 배포가 실패한다.**

합쳐서 클립보드에 담는 방법 (PowerShell):

```powershell
# 루트 .env 와 functions/.env 를 합친다(빈 줄·주석 제거, 중복 키는 루트가 우선)
$merged = @{}
foreach ($f in @(".env", "functions\.env")) {
  if (-not (Test-Path $f)) { continue }
  foreach ($line in Get-Content $f) {
    if ($line -match '^\s*#' -or $line -notmatch '=') { continue }
    $k, $v = $line -split '=', 2
    if (-not $merged.ContainsKey($k.Trim())) { $merged[$k.Trim()] = $v }
  }
}
($merged.GetEnumerator() | Sort-Object Name | ForEach-Object { "$($_.Name)=$($_.Value)" }) -join "`n" | Set-Clipboard
```

붙여넣기 전에 **`npm run validate:deploy-env` 로 검증할 것.** 이 검사는 루트 `.env` 와
`functions/.env` 를 함께 읽으므로 로컬 상태 그대로 확인할 수 있고, `deploy.yml` 이 같은 기준을
쓴다. 두 파일이 같은 키에 다른 값을 갖고 있으면 그것도 잡아낸다 — 시크릿 하나로는 둘을 동시에
만족시킬 수 없기 때문이다.

값이 온전한지도 이 검사가 본다. 콘솔에서 복사할 때 화면에 잘려 보이는 부분까지 함께 들어오면
API 키가 42자짜리 잘린 값이 된다(2026-08-04 실제 사례).

---

## 6. 더 나은 방식: Workload Identity Federation (권장 후속)

3절은 **장수명 JSON 키**를 만든다. 유출되면 만료 없이 쓸 수 있고, 회전은 사람이 기억해야 한다.
GitHub Actions 는 키 없이 인증하는 방법을 지원한다 — Workload Identity Federation.

- GCP 에 Workload Identity Pool + Provider 를 만들고, 이 저장소의 `master` 브랜치에서 오는
  요청만 배포 SA 를 가장하도록 조건을 건다.
- `deploy.yml` 에서 `secrets.FIREBASE_SERVICE_ACCOUNT` 대신
  `google-github-actions/auth` 로 짧은 수명 토큰을 받는다.
- 저장소에 **영구 비밀이 하나도 남지 않는다.**

`deploy.yml` 의 인증 부분을 바꿔야 하므로 Phase 3-b 를 마치고 배포가 안정된 뒤에 하는 것이
순서상 낫다. 다만 **후속 과제로 남겨 두는 것을 권한다** — 지금 방식이 임시라는 사실이
잊히기 쉽다.

---

## 7. 유지

- **회전**: 6절로 옮기지 않았다면 키를 정기적으로 재발급한다. 오래된 키는
  `gcloud iam service-accounts keys list --iam-account "$SA_EMAIL"` 로 확인해 삭제한다.
- **폐기**: 이전을 되돌리면 계정을 지운다(`gcloud iam service-accounts delete`).
  Actions 를 끄는 것만으로는 키가 유효한 상태로 남는다.
- **역할 변경 기록**: 4.2 에서 추가한 역할이 있으면 **3.3 목록을 갱신**한다. 그러지 않으면
  다음 사람이 이 문서를 따라 만든 계정으로는 배포가 안 된다.

---

## 관련 문서

- [ADR-0006](decisions/0006-cloud-migration-deploy-leg.md) — 클라우드 이전 계획, 이 문서의 상위 맥락
- [ADR-0001](decisions/0001-deploy-env-and-secret-hardening.md) — `.env` 검증과 Secret Manager 키 분리
- [.agent/rules/deploy-guard.md](../.agent/rules/deploy-guard.md) — 배포 가드 규칙
- [ROLLBACK.md](../ROLLBACK.md) — 배포 실패 시 롤백
