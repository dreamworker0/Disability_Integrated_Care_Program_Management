# 🛠️ 운영 가이드 (OPERATIONS)

> 슈퍼관리자 및 운영 담당자를 위한 서비스 운영 매뉴얼
>
> 이 문서의 스케줄·함수명·환경변수는 `functions/src/` 코드를 근거로 한다.
> 코드와 어긋난 내용을 발견하면 문서를 코드에 맞춰 고친다 (검증 근거가 없는 항목은 적지 않는다).

---

## 0. 배포는 어떻게 나가는가 (2026-08-08 변경)

> ⚠️ **`master` 에 머지하면 프로덕션에 자동 배포된다.** 예전 문서의 "푸시로는 배포되지
> 않는다"는 서술은 폐기됐다([ADR-0006](docs/decisions/0006-cloud-migration-deploy-leg.md)).

```
PR 머지 → ci.yml (린트·타입·테스트·커버리지·Rules·E2E·번들, 약 8분)
        → 성공 시 deploy.yml 자동 실행 (약 4분)
        → Hosting + Functions + Firestore Rules/Indexes 배포
        → Cloud Run invoker 바인딩 자동 검증
```

**머지는 곧 릴리스다.** 머지 버튼을 누르기 전에 그 사실을 인지하고 판단한다.

### 배포 상태 확인

GitHub → Actions → `Deploy — 프로덕션 배포`.

> 🚨 **워크플로가 초록이라고 배포된 것이 아니다.** 잡이 건너뛰어져도 실행은 `success` 로
> 끝난다. 실제 배포 여부는 `deploy` **잡의 스텝 단위 결론**으로 확인한다 —
> `Deploy Hosting` 과 `Deploy Functions & Rules & Indexes` 가 `success` 여야 한다.
> 실행 시간이 1분 미만이면 배포가 아니라 건너뛴 것이다(2026-08-08 실제 사례).

### 좁은 수동 배포

Actions → `Deploy — 프로덕션 배포` → `Run workflow`:

| 입력 | 값 |
|---|---|
| `confirm` | `disability-integrated-care` (그대로 타이핑해야 통과) |
| `scope` | `all` · `hosting` · `functions-rules-indexes` 중 선택 (`functions-rules-indexes` 에는 Storage 규칙도 포함 — 2026-09-26 부터 별도 스텝으로 배포) |

수동 실행도 **대상 커밋의 CI 성공을 확인**하므로 검증 우회 수단이 아니다.

### 로컬 CLI 배포는 폴백으로 남는다

여전히 동작하지만 **일시적**이다 — `master` 가 CI/CD 의 정본이므로, 로컬에서 배포해도 다음
`master` 푸시가 그 위에 덮어쓴다. 긴급 조치로 쓰고, 반드시 `master` 에도 같은 내용을 반영한다.

### 자동 PR 리뷰 (2026-12-15)

PR 이 열리거나 드래프트가 풀리면 두 AI 리뷰어가 한 번씩 코멘트를 단다(다시 열릴 때는 Claude 만 돈다).
커밋을 더 올려도 다시 돌지 않는다 — Claude 는 PR 을 닫았다 다시 열면, Gemini 는 PR 코멘트에
`/review`(·`/improve`·`/ask ...`)를 달면 다시 받는다(저장소 OWNER·MEMBER·COLLABORATOR 만).

| 워크플로 | 모델 | 인증(GitHub 시크릿) | 요금 |
|---|---|---|---|
| `pr-review-gemini.yml` | `gemini-flash-latest` (PR-Agent) | `GEMINI_REVIEW_API_KEY` | 무료 티어(결제 꺼진 별도 프로젝트의 키) |
| `pr-review-claude.yml` | `claude-opus-5-5` (claude-code-action) | `CLAUDE_CODE_OAUTH_TOKEN` (`claude setup-token` 으로 발급) | Claude 구독 사용량에서 차감 |

> 🚨 **`review` 체크가 초록이라고 리뷰를 받은 것이 아니다.** 시크릿이 없거나, Claude 쪽은
> 워크플로 파일이 `master` 판과 다른 PR(그 파일을 고치는 PR 자체)이면 리뷰 없이 `success` 로
> 끝난다. 실제로 받았는지는 PR 의 코멘트로 확인한다. Claude 리뷰는 저장소에
> Claude GitHub 앱이 설치돼 있어야 코멘트를 달 수 있다.

---

## 1. 일상 운영 체크리스트

### 매일 확인

| 항목 | 확인 방법 | 정상 기준 |
|------|----------|----------|
| Functions 에러 | `npm run health` 또는 Firebase Console → Functions → 로그 | ERROR 0건 |
| Sentry 에러 | [Sentry 대시보드](https://sentry.io) | 새 이슈 없음 |

### 주간 확인

| 항목 | 확인 방법 |
|------|----------|
| Firestore 백업 | Cloud Storage → `backups/firestore/YYYY-MM-DD/` — 매주 일요일 03:00 KST 실행이므로 주초에 최신 일요일 폴더 존재 확인 |
| Dependabot 알림 | GitHub → Security → Dependabot alerts |
| npm 보안 감사 | `npm run audit` |
| Functions 사용량 | Firebase Console → Functions → 사용량 탭 |
| Firestore 읽기/쓰기 | Firebase Console → Firestore → Usage 탭 |

---

## 2. 기관 관리 절차

### 2.1 기관 신청 승인

```
1. 슈퍼관리자 로그인 → 기관 신청 관리
2. "대기 중" 탭에서 신청 확인
3. AI 검증 결과 확인:
   - ✅ aiVerified: true → 이미 자동 승인됨
   - ⚠️ aiVerified: false → 수동 검토 필요
     → 고유번호증 사본 이미지 확인
     → 기관명 일치 여부, 문서 유형 확인
4. "승인" 클릭 → 초대 코드 자동 생성 + 이메일 발송
5. 이메일 발송 실패 시 → 수동으로 초대 코드 전달
```

### 2.2 기관 삭제

```
1. 기관 관리 → 대상 기관 → "삭제" 클릭
2. soft delete 적용 (status: 'deleted')
3. 소속 직원은 즉시 로그인 불가 (실시간 감지)
4. 30일 이내: "삭제된 기관" 탭에서 복구 가능
5. 30일 경과: autoPurgeOrgs 함수가 자동 영구 삭제 (매주 일요일 04:00 KST 실행)
   — "삭제된 기관"/"탈퇴 기관" 탭의 "영구 삭제" 버튼으로 즉시 할 수도 있다(purgeOrganization, superAdmin 전용)
```

**영구 삭제 범위** (두 경로 공통 — `functions/src/utils/purgeOrganization.ts`, 2026-09-26 확대):
이용자·시간 이력·월별 활동·반·반 매칭·프로그램·활동계획·활동기록·바우처·대체인력·알림·의견·즐겨찾기,
기관 문서와 하위 설정 전부, 소속 직원의 users 문서와 **로그인 계정**, Storage(기관 폴더·직원 의견 첨부)를 지운다.
**결제 기록(`orders`·`payments`)만 거래 증빙 보관 의무 때문에 남긴다.** 소속으로 잡힌 superAdmin 계정은
지우지 않고 기관 연결만 끊는다. 기관 문서를 마지막에 지우므로 중간에 실패하면 다음 실행(또는 버튼 재시도)이
이어서 지운다 — 실패는 ERROR 로그로 Sentry·Discord 에 알린다. 되돌릴 수 없으니 필요하면 먼저 백업한다.

### 2.3 기관 복구

```
1. 기관 관리 → "삭제된 기관" 탭
2. 대상 기관 → "복구" 클릭
3. status가 'approved'로 복원
4. 소속 직원이 다시 로그인 가능
```

---

## 3. 장애 대응

### 3.1 Cloud Functions 에러 발생 시

```bash
# 최근 로그의 에러·경고를 함수별로 집계 (기본: 최근 200줄)
npm run health
npm run health -- --lines 1000            # 더 넓게 (최대 1000)
npm run health -- --dry-run               # 조회 없이 대상 함수·실행 명령만 확인

# 또는 Firebase CLI로 직접 확인 (예: OCR 함수만)
# .firebaserc 의 projects 가 일부러 비어 있으므로 --project 를 반드시 붙인다
npx firebase-tools functions:log --only ocrDocument -n 50 --project disability-integrated-care
```

`npm run health` 는 `functions/src/index.ts` 의 export 에서 대상 함수를 유도하고, 로그를
`--json` 으로 받아 Cloud Logging **severity**(ERROR 이상 = 에러, WARNING = 경고)로 센다.
로그를 읽지 못하면(미로그인·권한·네트워크) `exit 1` 이다. index.ts 에 없는 출처의 로그가
보이면 삭제했는데 배포에 남은 함수일 수 있으니 `firebase functions:list` 로 확인한다.
인증은 `firebase login` 계정 또는 `GOOGLE_APPLICATION_CREDENTIALS`(서비스 계정 JSON)이고,
계정에 `logging.logEntries.list` 권한이 있어야 한다.

**자주 발생하는 에러:**

| 에러 | 원인 | 조치 |
|------|------|------|
| `[askAI] Claude 실패 → Gemini 로 대신 처리` 경고가 계속 찍힘 | Claude API 장애·한도·키 문제 (사용자에게는 Gemini 답이 나가 티가 안 난다) | Claude Console 에서 사용량·결제·키 상태 확인. 키를 바꿨다면 `firebase functions:secrets:set ANTHROPIC_API_KEY` 후 재배포 |
| `Gemini API quota exceeded` | 예비 AI(Gemini) 한도 초과 — Claude 도 실패했다는 뜻 | Claude 쪽 원인부터 확인, 그다음 Google Cloud Console → API 할당량 |
| `messaging/registration-token-not-registered` | FCM 토큰 만료 | 자동 삭제됨 (조치 불필요, `functions/src/utils/sendNotification.ts`) |
| `GMAIL_USER 또는 GMAIL_APP_PASSWORD 환경변수가 설정되지 않았습니다` | `functions/.env`의 `GMAIL_USER` 누락 또는 호출 함수의 `secrets: [GMAIL_APP_PASSWORD]` 미선언 | `functions/src/utils/secretParams.ts` 주석 참고 → 수정 후 `firebase deploy --only functions` |

### 3.2 외부 API 장애 시

| API | 영향 | 대응 |
|-----|------|------|
| 공휴일 API (공공데이터 포털) | 신규/임시 공휴일 미반영 — 클라이언트는 Firestore 캐시(`system/holidays`)만 읽으므로 기존 데이터는 유지 | data.go.kr 이 실패한 연도는 구글 공휴일 피드로 자동 보충(없는 날짜만 추가, `_sync.lastFallbackAt` 에 흔적). 둘 다 실패하면 `syncHolidaysScheduled`(매주 월 06:00 KST) 재시도를 기다리거나 `system/holidays` 문서에 수동 입력. 2026-11 부터 GCP → data.go.kr 은 타임아웃(국내 PC 는 정상) |

### 3.3 서비스 전체 장애 시

1. [Firebase Status](https://status.firebase.google.com/) 확인
2. Sentry 대시보드에서 에러 패턴 확인
3. 최근 배포가 원인이면 → [ROLLBACK.md](ROLLBACK.md) 절차대로 Rules → Functions → Hosting 순 롤백

---

## 4. 데이터 관리

### 4.1 스케줄 함수 현황

`functions/src/scheduler/` 기준 (모두 `timeZone: Asia/Seoul`):

| 함수 | 스케줄 (KST) | 하는 일 |
|------|-------------|---------|
| `backupFirestore` | 매주 일요일 03:00 | Firestore **전체** 관리형 export (`collectionIds: []`) → `gs://<프로젝트>.firebasestorage.app/backups/firestore/YYYY-MM-DD/` (버킷은 `FIREBASE_CONFIG.storageBucket` 에서 읽는다). 주 1회인 이유: 내보내기는 문서당 1 read 로 과금된다 — [ADR-0008](docs/decisions/0008-dashboard-batch-read-cost.md) |
| `autoPurgeOrgs` | 매주 일요일 04:00 | soft delete/탈퇴 30일 경과 기관의 모든 데이터·로그인 계정·파일 영구 삭제 (결제 기록만 보존 — 2.2 참고) |
| `cleanupCertificateImages` | 매일 04:00 | 승인 30일 경과 기관의 고유번호증 사본 Storage 삭제 |
| `syncHolidaysScheduled` | 매주 월요일 06:00 | 공공데이터 공휴일 → `system/holidays` 캐싱 |
| `sendInactiveOrgAlimtalkScheduled` | 평일 14:00 | 미활동 기관 리마인드 알림톡 |
| `computeDashboardStats` | 6시간 간격 (00·06·12·18시) | 슈퍼관리자 대시보드 통계 사전 집계. 실행당 전 기간 풀스캔(2026-08 실측 약 750 문서)이라 **빈도 상향은 `docReads=` 로그를 보고 판단** — [R8](.agent/rules/do-not-reintroduce.md) · [ADR-0008](docs/decisions/0008-dashboard-batch-read-cost.md). 즉시 반영은 대시보드의 "전체 통계 갱신" 버튼(신선도 60초 가드 + 10분 5회 제한) |

> 💡 **스케줄 함수는 잡 개수당 과금된다** — Cloud Scheduler 잡당 $0.10/월(결제 계정당 3잡-월 무료).
> 현재 6개로 월 약 ₩360이다. 무료 한도가 월 중반에 소진돼 그때부터 하루 28원이 찍히는 패턴이
> 매달 반복된다(2026-08 확인 — [ADR-0008](docs/decisions/0008-dashboard-batch-read-cost.md)).
> 스케줄 함수를 추가하면 잡당 월 ₩140 이 붙는다. 실행 빈도는 이 요금과 무관하다.

### 4.2 백업 확인·복구

- **자동 백업**: 위 `backupFirestore` — 매주 일요일 03:00 KST, 전체 컬렉션.
- **확인**: Firebase Console → Storage → `backups/firestore/` 폴더에 최신 일요일 날짜 존재.
  로그로도 본다 — `firebase functions:log --only backupFirestore` 에 `Firestore 백업 시작` (INFO) 이 있어야 한다.
  실패 시 ERROR 로그를 남겨 **Sentry + Discord 로 알림**이 가고, 예외를 던져 스케줄 실행도 실패로 기록된다
  (2026-08-22 이전에는 조용히 삼켰고, 2026-09-26 이전에는 알림 없이 로그에만 남았다).
  단, 알림은 내보내기 **시작** 실패만 잡는다 — 시작된 작업이 나중에 실패하는 경우는 폴더 존재 여부로 확인한다.
- **복구**: 관리형 export 포맷이므로 `gcloud firestore import gs://<프로젝트>.firebasestorage.app/backups/firestore/<날짜>/` 로 복원한다.
  ⚠️ import는 기존 문서를 덮어쓴다 — 부분 복구가 필요하면 별도 프로젝트/에뮬레이터에 import 후 필요한 문서만 옮길 것.
- **수동 JSON 내보내기**: `npm run db-export` (`scripts/db-export.ts`).
- **보존**: `backups/` 접두사는 180일 후 자동 삭제(주 1회 기준 약 26세대) — `storage-lifecycle.json`. 규칙 변경 후에는 `gsutil lifecycle set` 재실행이 필요하다.

#### 필요 IAM — 이게 없으면 백업이 조용히 실패한다

2026-08-16 실행 로그가 `Firestore backup failed: 7 PERMISSION_DENIED` 였다. 함수 런타임
서비스 계정(Compute Engine 기본 SA — `<프로젝트번호>-compute@developer.gserviceaccount.com`,
Cloud Run 서비스 상세나 배포 감사 로그의 `serviceAccountEmail` 에서 확인)에 내보내기 권한이 없었다.

⚠️ **함정**: 이 SA 는 프로젝트 `roles/editor` 를 이미 갖고 있었다. 그런데 Editor 에는
`datastore.databases.export` 가 **포함되지 않는다** — 내보내기·가져오기는 별도 역할이다.
"관리자급 권한이 있는데 왜 PERMISSION_DENIED 인가"로 진단이 오래 걸리는 지점이니,
백업 실패를 볼 때 IAM 페이지의 넓은 역할을 근거로 권한 문제를 배제하지 말 것.
같은 이유로 버킷 쪽 `roles/storage.admin` 은 Editor 가 이미 덮으므로 보통 불필요하다
(내보내기가 스토리지 오류로 실패할 때만 추가한다).

```bash
PROJECT=disability-integrated-care
SA=$(gcloud functions describe backupFirestore --gen2 --region asia-northeast3       --project $PROJECT --format='value(serviceConfig.serviceAccountEmail)')

# 1) Firestore 내보내기 권한 (프로젝트 수준)
gcloud projects add-iam-policy-binding $PROJECT   --member="serviceAccount:$SA" --role="roles/datastore.importExportAdmin"

# 2) 대상 버킷 쓰기 권한
gcloud storage buckets add-iam-policy-binding gs://$PROJECT.firebasestorage.app   --member="serviceAccount:$SA" --role="roles/storage.admin"
```

> **PowerShell 에서는 위 `\` 줄바꿈이 동작하지 않는다**(cmd 는 `^`, PowerShell 은 백틱).
> 각 명령을 한 줄로 붙여 실행하거나, 아래 콘솔 절차를 쓴다.

콘솔로 할 때는 IAM 및 관리자 → 액세스 권한 부여에서 같은 SA 에 두 역할을 준다.
부여 후 Cloud Scheduler 에서 `firebase-schedule-backupFirestore-asia-northeast3` 를
**지금 실행**해 로그에 `Firestore backup started:` 가 뜨는지 확인한다.
과거 실패 이력은 `npx firebase-tools functions:log --only backupFirestore -n 1000` 로 훑는다.

---

## 5. 보안 관리

### 5.1 환경변수·시크릿 갱신

시크릿(비밀값)은 Secret Manager, 비밀이 아닌 설정은 `.env` — 분리 기준과 배포 충돌 주의사항은
`functions/src/utils/secretParams.ts` 주석과 [ADR-0001](docs/decisions/0001-deploy-env-and-secret-hardening.md) 참고.

| 키 | 위치 | 갱신 방법 |
|----|------|----------|
| `ANTHROPIC_API_KEY` `GEMINI_API_KEY` `TOSS_SECRET_KEY` `GMAIL_APP_PASSWORD` `ALIMTALK_PROXY_TOKEN` | Secret Manager | `firebase functions:secrets:set <키>` → `firebase deploy --only functions` (**`functions/.env`에 같은 키가 남아 있으면 배포가 400으로 실패**) |
| `GMAIL_USER` `ALIMTALK_PROXY_URL` `NEW_ORG_ALERT_EMAIL` `HOLIDAY_API_KEY` `DISCORD_WEBHOOK_URL` `SENTRY_DSN_FUNCTIONS` | 로컬 `functions/.env` + **GitHub `ENV_FILE` 시크릿**(프로덕션 정본) | 아래 절차 참고. 로컬 파일만 고치면 폴백 CLI 배포에만 반영된다 |
| `VITE_SENTRY_DSN` 등 `VITE_*` | **GitHub `ENV_FILE` 시크릿**(정본) + 로컬 `.env` | 아래 절차 참고 |

**`ENV_FILE` 갱신 절차** — CI 가 배포하므로 이 시크릿이 프로덕션의 정본이다.

> ⚠️ **`ENV_FILE` 은 로컬 `.env` 와 `functions/.env` 의 합집합이다.** `deploy.yml` 이 이 시크릿
> 하나로 두 파일을 만든다(백엔드용은 Secret Manager 키를 걸러낸 뒤 — `deploy.yml` 의
> `Create .env files` 참고). **`.env` 만 올리면 `ALIMTALK_PROXY_URL` 이 빠져 배포가 막힌다** —
> 그 키는 `functions/.env` 소속이면서 필수 키다. 두 파일에 같은 키가 겹치지 않는 것이 전제이며,
> 겹치는데 값이 다르면 검증이 실패한다.

1. 로컬 `.env` / `functions/.env` 를 고친 뒤
   `npm run validate:deploy-env -- --project disability-integrated-care` 가 `exit 0` 인지
   확인한다. 두 파일을 함께 읽으며 누락 키·말줄임표 오염·API 키 형태·**커밋된
   `public/firebase-messaging-sw.js` 와의 일치**까지 한 번에 본다.

2. 두 파일을 합쳐 파일로 만들고 **`gh secret set` 으로 올린다. 브라우저 텍스트박스에
   붙여넣지 않는다** — 전체 선택이 덜 된 채 붙여넣어지거나 잘려도 아무 경고가 없다.

   ```powershell
   $out = Join-Path $env:TEMP 'env_file_upload.txt'
   $a = ((Get-Content .env -Raw) -replace "`r`n","`n").TrimEnd("`n")
   $b = ((Get-Content functions/.env -Raw) -replace "`r`n","`n").TrimEnd("`n")
   [System.IO.File]::WriteAllText($out, "$a`n$b`n", (New-Object System.Text.UTF8Encoding $false))
   cmd /c "gh secret set ENV_FILE --repo dreamworker0/Disability_Integrated_Care_Program_Management < $out"
   Remove-Item $out   # 평문 시크릿이므로 반드시 지운다
   ```

   PowerShell 은 `<` 리다이렉트를 지원하지 않아 `cmd /c` 로 감쌌다. 파이프(`|`)로 넘기면
   인코딩·줄바꿈이 바뀔 수 있으니 쓰지 않는다.

3. **올린 뒤 반드시 배포로 검증한다.** GitHub 시크릿은 다시 읽을 수 없어, 실제 배포가 유일한
   확인 수단이다. 좁게 돌리려면 0절의 수동 배포(`scope=functions-rules-indexes`)를 쓴다.
   배포가 성공하면 실제로 반영된 키를 확인한다:

   ```bash
   gcloud run services describe sendapprovalemail --region asia-northeast3 --project disability-integrated-care --format='value(spec.template.spec.containers[0].env[].name)'
   ```

4. Firebase 웹 설정 6개를 바꿨다면 `public/firebase-messaging-sw.js` 도 함께 갱신·커밋해야
   한다. 그러지 않으면 번들과 FCM 서비스워커가 서로 다른 프로젝트를 가리키고, 배포 단계의
   일치 검사가 `exit 1` 로 막는다.

> **왜 이렇게까지 하나** — 2026-06-10 로그인 전면 장애(`auth/invalid-api-key`)가 훼손된
> `ENV_FILE` 때문이었다([ADR-0001](docs/decisions/0001-deploy-env-and-secret-hardening.md)).
> 2026-09-11 에는 `SENTRY_DSN_FUNCTIONS` 한 줄을 추가하려다 브라우저 붙여넣기가 두 번 연속
> 실패해 필수 키 4개(`VITE_FIREBASE_API_KEY`·`VITE_FIREBASE_PROJECT_ID`·`VITE_FIREBASE_APP_ID`·
> `ALIMTALK_PROXY_URL`)가 사라졌다. 두 번 모두 `Validate .env` 가 막아 프로덕션은 무사했고,
> `gh secret set` 으로 파일에서 올리자 한 번에 통과했다. **1번을 건너뛰지 말 것.**

### 5.2 Firebase 보안 규칙

```bash
# 현재 규칙 확인
cat firestore.rules
cat storage.rules

# 규칙만 배포
firebase deploy --only firestore:rules,storage
```

**핵심 원칙:**
- 슈퍼관리자: 모든 organizations 읽기/쓰기
- 기관관리자: 자기 기관 데이터만
- 직원: 자기 기관 읽기, 자기 기록만 쓰기
- 기관 간 데이터 완전 격리 — 격리 필드는 컬렉션별로 다름: 대부분 `orgId`, 일부(`organizations`·`users`·`classMatchings`)는 `organizationId` ([AGENTS_SHARED.md](AGENTS_SHARED.md) §4 매핑 참고)

---

## 6. 모니터링 도구

| 도구 | 대상 | URL |
|------|------|-----|
| Firebase Console | Firestore, Auth, Functions, Hosting | [console.firebase.google.com](https://console.firebase.google.com) |
| Sentry | 프론트엔드 런타임 에러 | Sentry 프로젝트 대시보드 |
| GitHub Actions | CI/CD 파이프라인 상태 | GitHub → Actions 탭 |
| Cloud Storage | 백업 데이터 | Firebase Console → Storage |

---

## 7. 유용한 명령어 모음

```bash
# 개발 서버 실행
npm run dev

# 전체 배포 — 표준 경로는 master 머지(자동)다. 아래는 긴급 폴백이며 일시적이다
# (다음 master 푸시가 덮어쓰므로 master 에도 같은 내용을 반영할 것 — 0절 참고)
fnm use 24 && npm run build && firebase deploy

# Functions만 배포
firebase deploy --only functions

# 보안 규칙만 배포
firebase deploy --only firestore:rules,storage

# Functions 로그 확인 (.firebaserc 가 비어 있어 --project 필수)
npx firebase-tools functions:log -n 50 --project disability-integrated-care

# 보안 감사
npm run audit

# Functions 상태 점검
npm run health

# 단위 테스트
npm test

# E2E 테스트
npm run test:e2e
```
