# ADR-0006: 클라우드 이전 — 남은 배포 leg 과 Actions 재활성화 계획

- **상태**: **Accepted** — 배포 leg 이전 완료(2026-08-08). Actions 활성, `ci.yml` 상시 검증, 프로덕션 Hosting·Functions·Rules·Indexes 를 CI 배포 계정으로 실제 배포함
- **날짜**: 기록 2026-08-04, 완료 2026-08-08

## 맥락

작업 환경을 로컬에서 **클라우드(Claude Code on the web) 세션**으로 옮기는 중이다. 이전은 이미
대부분 끝났고, 남은 것은 **배포 leg 하나**다.

### 이미 이전된 것 (2026-08-04 클라우드 세션에서 실측)

한 세션 안에서 코드 수정, 커밋, PR 생성·머지, 브랜치 정리까지 전부 수행했고
`PREPUSH_FULL=1 sh .husky/pre-push` 전체 게이트가 통과했다:

| 게이트 | 결과 |
|---|---|
| 타입 검사 (프론트 / 테스트 / scripts / e2e) | 통과 |
| 프로덕션 빌드 + 번들 예산 | 통과 |
| 의존성 보안 감사 | 통과 |
| 단위 테스트 | 65 files / 619 tests |
| Functions tsc + Jest | 8 suites / 38 tests |
| Firestore Rules (에뮬레이터) | 7 files / 70 tests |

`.claude/hooks/session-start.sh` 부트스트랩 훅이 이 leg 을 위해 만들어진 것이고, 실제로
Java 21·에뮬레이터 JAR 까지 클라우드에서 동작한다. **개발·테스트는 이전이 끝났다고 봐도 된다.**

### 이전되지 않은 것: 배포

클라우드 세션에서 `firebase deploy` 는 **자격증명이 없어서** 불가능하다. 추정이 아니라 실측이다:

```
firebase login:list → ⚠ No authorized accounts, run "firebase login"
```

- `GOOGLE_APPLICATION_CREDENTIALS` / `FIREBASE_TOKEN` 등 관련 환경변수 0개
- `~/.config/gcloud/` 없음, `firebase-tools.json` 은 빈 `{}`(2바이트)
- 네트워크는 장벽이 아니다 — `firebasehosting.googleapis.com`·`cloudfunctions.googleapis.com`
  은 프록시를 통과한다(HTTP 404 = 서버 응답). 막는 것은 인증뿐이다.

클라우드 세션은 자격증명을 컨테이너 밖에 두는 구조이고, GitHub 만 전용 프록시로 대리
인증된다(그래서 같은 세션에서 커밋 푸시는 되지만 `git push --delete` 는 403 이었다).
Firebase 에는 그런 대리 경로가 없다.

### 세션 환경변수에 자격증명을 넣는 것은 답이 아니다

기술적으로는 `firebase login --no-localhost` 나 서비스 계정 JSON 주입이 가능하다. 그러나
클라우드 환경 설정의 환경변수 칸은 **비밀 저장소가 아니다** — 공식 문서가 "이 환경을 쓰는
누구나 값을 읽을 수 있으니 자격증명을 넣지 말라, 전용 비밀 저장소는 아직 없다"고 명시한다.
운영 프로젝트 배포 권한을 그 칸에 두는 것은 얻는 편의에 비해 대가가 크고, 컨테이너가 비활동
후 회수되므로 세션마다 반복해야 하는 습관이 된다.

**따라서 배포 leg 의 올바른 이전 형태는 "클라우드 세션에서 배포 명령을 치는 것"이 아니라,
"master 에 머지하면 CI/CD 가 배포하는 것"이다.** GitHub Secrets 는 실제 비밀 저장소이므로
서비스 계정을 둘 수 있는 정식 자리다. 이미 PR 머지까지 클라우드에서 하고 있으므로 흐름도 맞다.

## 이미 저장소에 있는 기계장치

`.github/workflows/` 5개는 포크 원본에서 딸려왔지만 **이 용도로 잘 만들어져 있다.**
CLAUDE.md 는 이들을 "dormant, 무시할 것"으로만 적어 왔는데, 실제 내용은 다음과 같다.

| 워크플로 | 트리거 | 필요한 시크릿/변수 | 상태 판단 |
|---|---|---|---|
| `ci.yml` | master push · PR (`**.md`/`docs/**` 제외) | `ENV_FILE` | **살릴 것** |
| `deploy.yml` | `workflow_run`(CI 성공 후) · `workflow_dispatch` | `ENV_FILE`, `FIREBASE_SERVICE_ACCOUNT`, `EMAILJS_PRIVATE_KEY`, `HOLIDAY_API_KEY`, `vars.FIREBASE_PROJECT_ID` | **살릴 것 (조건부)** |
| `preview.yml` | PR | `ENV_FILE`, `FIREBASE_SERVICE_ACCOUNT`, `vars.FIREBASE_PROJECT_ID` | 선택 |
| `lighthouse.yml` | 주간 스케줄 · 수동 | `ENV_FILE` | 선택 |
| `pr-review-gemini.yml` | PR 열림 · `/` 코멘트 | `GEMINI_REVIEW_API_KEY`(없으면 자체 스킵) | 보류 권장 |

### 생각보다 안전한 부분

- **`deploy.yml` 은 master push 에 직접 반응하지 않는다.** `workflow_run` 으로 CI 성공을
  기다리고, CI 가 검증한 그 커밋(`head_sha`)을 명시적으로 체크아웃한다. 검증 안 된 코드가
  프로덕션에 나가는 경로가 이미 막혀 있다.
- **프로젝트 ID 가 하드코딩이 아니다.** `vars.FIREBASE_PROJECT_ID` 리포 변수에서만 읽고,
  선행 서비스(`disability-record-app`, `disability-after-school`)를 가리키면 `exit 1` 한다.
  이 코드베이스가 두 번 분기했다는 사실에 대한 정확한 방어다. `preview.yml` 에도 같은 가드가 있다.
- **액션이 전부 SHA 로 핀** 되어 있다(`checkout@9c091bb…`, `setup-node@48b55a0…` 등).
- `deploy.yml` 은 `.env` 필수 키 검증 → 빌드 → 유닛 테스트 → 보안 감사 후에야 배포한다(ADR-0001).
- `concurrency: deploy-production`, `cancel-in-progress: false` — 진행 중 배포를 끊지 않는다.
- `ci.yml` 은 로컬 pre-push 보다 **더 넓다**: lint, 커버리지 게이트, E2E, 인증 E2E(에뮬레이터),
  번들 크기까지 돈다. 즉 이전은 검증 축소가 아니라 확대다.

### 켜기 전에 반드시 손봐야 하는 것

#### (1) `Validate .env` 가 오늘의 사고를 못 잡는다 — 최우선 ✅ **해소됨 (Phase 2)**

`deploy.yml` 의 검증은 **비어 있는지만** 본다:

```sh
grep -q "^${key}=.\+" .env || exit 1
```

2026-08-04 에 이 저장소 클라우드 환경의 `VITE_FIREBASE_API_KEY` 는 콘솔 화면의 말줄임표까지
복사한 **42자 잘린 키**였다(정상 39자). 값이 비어 있지 않으므로 **이 검증을 그대로 통과한다.**
그리고 ADR-0001 이 기록한 2026-06-10 장애가 정확히 이 계열이다 — 훼손된 `ENV_FILE` 이 라이브에
배포되어 `auth/invalid-api-key` 로 전체 로그인 불가. 당시 대응은 "비었는지" 검사였고, 오늘
같은 사고가 "비지 않았지만 망가진" 문법으로 재현될 수 있음이 확인됐다.

같은 날 `scripts/lib/swConfigGuard.ts` 에 `malformedSwEnvValues()` 를 넣어 prebuild 경로는
막았다(말줄임표 `...`/`…` 로 끝나는 값, `AIza`+35자가 아닌 API 키). **배포 파이프라인도 같은
검사를 공유해야 한다.** 이것 없이 Actions 를 켜면 오늘 잡은 것과 같은 사고를 이번엔 라이브에서 겪는다.

**해소 방법**: 값 위생 기준을 `scripts/lib/firebaseEnvChecks.ts` 로 모으고, 두 경로가 같은
기준을 쓰되 **정책만 다르게** 한다 — prebuild 는 보존(skip), 배포는 중단(exit 1).
`deploy.yml` 의 인라인 `for key in ...` 검사는 `npm run validate:deploy-env` 호출로 대체했다.
필수 키 목록은 ADR-0001 의 4개로 시작했다(새 배포 실패 모드를 만들지 않기 위해). 이후 2026-08-17 에 `HOLIDAY_API_KEY` 를 더해 5개다 — 값이 비어도 배포가 통과해, 주 1회 도는 `syncHolidays` 가 실패할 때에야 드러났기 때문이다. 이 키는 `ENV_FILE` 이 아니라 동명의 별도 시크릿에서 오므로 누락 안내도 그렇게 나온다.

#### (2) `ENV_FILE` 과 커밋된 SW 파일의 어긋남 ✅ **해소됨 (Phase 2)**

`public/firebase-messaging-sw.js` 는 추적되는 생성물이다. CI 러너에서 `npm run build` 가 돌면
prebuild 가 `ENV_FILE` 기준으로 이 파일을 만든다(러너는 일회용이므로 커밋되지는 않는다).
문제는 **`ENV_FILE` 의 값과 저장소에 커밋된 SW 파일의 값이 다를 수 있다**는 것이다. 그러면
번들은 `ENV_FILE` 프로젝트를, FCM 서비스워커는 커밋된 프로젝트를 가리키게 된다.
prebuild 가드로는 잡히지 않는다 — CI 러너는 일회용이라 SW 파일을 새로 만들어 쓰고 버리므로,
커밋된 파일이 낡아 있어도 빌드는 조용히 성공한다.

**해소 방법**: `validate-deploy-env.ts` 가 커밋된 `public/firebase-messaging-sw.js` 를 파싱해
6개 필드를 `.env` 와 대조하고, 하나라도 다르면 배포를 중단한다. 생성 형식이 바뀌어 파서가
값을 못 찾는 경우도 "필드를 찾지 못했다"로 실패시킨다(빈 파싱을 통과로 오해하지 않는다).
실제 추적 파일로 파서를 고정하는 테스트도 함께 두었다.

#### (3) `workflow_dispatch` 를 제한할 것 ✅ **해소됨 (Phase 3-a)**

`deploy.yml` 의 수동 트리거는 CI 게이트를 우회한다(`gate` 잡이 `workflow_dispatch` 면 변경
판정 없이 `deploy=true`). 쓸 곳이 있는 기능이지만, 그대로는 버튼 하나로 운영에 밀어넣을 수 있다.

**해소 방법 — 세 겹으로 나눴다.** 핵심은 **어느 겹이 무엇에 의존하는지**다:

| 겹 | 장치 | 강제 주체 | 조용히 무력화될 수 있나 |
|---|---|---|---|
| ① | `confirm` 입력 — 배포 대상 프로젝트 ID를 그대로 타이핑해야 통과 | **워크플로** | 아니다 |
| ② | 대상 커밋의 CI 성공 실행 존재 확인 (`gh api`) | **워크플로** | 아니다 |
| ③ | `production-manual` 환경 승인(required reviewers) | 리포 설정 | **그렇다** |

①은 "실행 버튼을 눌렀다"와 "이 프로젝트에 배포할 의도가 있었다"를 분리한다.
②는 자동 경로가 보장하는 "CI 통과한 커밋만 배포한다"는 성질을 수동 경로에 되돌린다 —
그래서 수동 실행은 *우회 수단*이 아니라 *트리거 방법*으로만 남는다. `permissions` 에
`actions: read` 를 추가해야 조회가 된다.

③은 자동/수동에 **다른 환경**을 붙여 승인을 수동에만 걸도록 했다
(`environment.name` 에 표현식). 자동 머지마다 승인을 받게 하면 "머지하면 배포된다"는
이전의 목적이 사라지기 때문이다. 자동 경로에도 승인을 원하면 `production` 환경에 리뷰어를
추가하면 된다.

**③의 함정**: 워크플로가 참조하는 환경이 없으면 GitHub 이 **보호 규칙 없는 환경을 자동
생성**한다. 즉 리뷰어를 등록하지 않으면 승인 없이 그냥 통과하고, 로그만 봐서는 승인을
거쳤는지 구분되지 않는다. 이 저장소가 반복해서 겪은 "게이트가 있는 줄 알았는데 없었다"
계열이다. 그래서 ①②를 워크플로 안에 두어, ③이 미설정이어도 남는 방어가 있게 했다.

#### (4) 서비스 계정은 최소 권한으로 새로 만들 것 — 절차 문서화 완료, **실행은 사람 몫**

기존 키를 재사용하지 말고 **배포 전용 계정**을 새로 만든다. `--only hosting,functions,
firestore:rules,firestore:indexes` 에 필요한 역할을 실제로 확인하며 붙여야 한다(2세대
Functions 는 Cloud Run·Artifact Registry·Cloud Build 쪽 권한과 런타임 SA 에 대한
`iam.serviceAccountUser` 가 함께 필요하다).

**절차는 [docs/deploy-service-account.md](../deploy-service-account.md) 로 정리했다** —
이 저장소가 실제로 배포하는 것(Secret Manager 비밀 4개, 스케줄 6개, Eventarc 를 쓰는 Firestore
트리거 5개, 1세대 auth 트리거 1개)에서 역산한 역할 목록, `gcloud` 명령, 좁게 시작해 넓히는
검증 순서, 부족한 권한을 에러 메시지에서 역할로 되짚는 방법을 담았다.

두 가지는 문서에서 특히 강조했다:
- **`Owner`/`Editor` 를 주지 않는다.** 둘 다 Firestore 데이터 접근을 포함한다 — 배포 계정이
  이용자 데이터에 닿을 이유가 없다. `roles/firebase.developAdmin` 도 같은 이유로 임시 수단이다.
- **`iam.serviceAccountUser` 는 런타임 SA 리소스에만 준다.** 프로젝트 수준으로 주면 모든
  서비스 계정을 가장할 수 있게 된다.

역할 목록은 GCP 에서 실제로 시도하지 않고 확정할 수 없는 부분이 있어 **시작점**으로 적었고,
문서의 검증 절차가 부족한 역할을 찾아 좁히는 방식이다. 4.2 에서 역할을 추가했다면 문서의
목록도 갱신해야 한다(그러지 않으면 다음 사람이 만든 계정으로는 배포가 안 된다).

장수명 JSON 키를 쓰는 방식이므로, **Workload Identity Federation 으로 옮기는 것을 후속
과제로 문서 6절에 남겼다.**

#### (5) Functions 배포 후 invoker 바인딩 ✅ **해소됨 (Phase 3-a)**

CLAUDE.md 에 기록된 실패 모드 — `--only functions` 배포 후 callable 함수에
`allUsers`/`roles/run.invoker` 가 빠지면 브라우저에서 CORS 에러로 나타난다. 지금은 사람이
수동 확인하는 절차인데, 파이프라인이 배포를 맡으면 **자동 확인 단계로 옮겨야** 한다.
그러지 않으면 아무도 안 보는 사이 깨진다.

**해소 방법**: `npm run verify:invoker-bindings` — Cloud Run v2 IAM 을 읽어 정책과 대조하고
어긋나면 `exit 1`. `deploy.yml` 의 functions 배포 직후 단계로 배선했다.

**양방향으로 본다.** 반대 방향이 더 위험하기 때문이다:
- 공개 대상에 바인딩이 **없으면** → 기능 장애(브라우저 CORS 에러)
- 공개 대상이 **아닌데** 있으면(트리거·스케줄러) → 의도치 않은 공개 노출

**"어떤 함수가 공개여야 하는가"는 명시 목록으로 둔다.** 소스에서 추론만 하면 "새 callable 을
추가했는데 아무도 몰랐다"를 막을 수 없다. 그래서 `PUBLIC_INVOKER_FUNCTIONS`(현재 20개 —
callable 19 + `holidayProxy`)를 두고, **소스와 어긋나면 테스트와 CLI 가 모두 실패**하게 했다
(`check-agent-docs` 와 같은 방식). 새 callable 을 추가하면 목록도 고쳐야 하고, 그때 "이게 정말
공개돼야 하나"를 한 번 생각하게 된다.

이 검사는 **Actions 활성화와 무관하게 지금 당장 쓸 수 있다** — 로컬에서 `--only functions`
배포 직후에 돌리면 지금까지의 수동 확인을 그대로 대체한다. 그래서 이전이 Phase 3-b 에서
멈춰도 이 작업은 값을 낸다.

##### 유도 과정에서 드러난 것

목록을 소스에서 유도하는 동안 세 가지가 걸렸고, 전부 "조용히 넘기지 않기"로 처리했다:

- **파일 단위 grep 은 틀린다.** 한 파일에 여러 정의가 있어 `joinOrganization` 이
  `onCall`·`onDocumentWritten` 둘로 잡혔다. export 된 심볼의 정의만 보도록 고쳤다.
- **팩토리를 한 겹 따라가야 한다.** `holidayProxy` 는 `createAuthenticatedProxy(...)` 이고
  그 팩토리가 내부에서 `onRequest` 를 돌려준다. 두 겹 이상이면 해석하지 않고 실패시킨다.
- **1세대(v1) 함수가 하나 있다.** `onUserDelete` 는 `firebase-functions/v1` 의 auth 트리거로
  **Cloud Run 서비스가 아니다.** 드리프트 테스트가 이걸 "해석 불가"로 잡아냈고, v1 을 명시적으로
  인식하도록 했다. 단 v1 **HTTP** 함수(`functions.https.*`)는 얘기가 다르므로 해석하지 않은 채
  남겨 사람이 판단하게 한다. (추기 2026-12-08: Node 24 전환 때 `onUserDelete` 를 2세대 스케줄러
  `anonymizeDeletedAuthUsers` 로 바꿔 1세대 함수는 이제 없다 — 다시 생기면 테스트가 실패한다.)

#### (6) `pr-review-gemini.yml` 은 보류 권장

워크플로 자체 주석이 경고한다 — Gemini 무료 티어는 **전송한 코드가 구글 모델 학습에 사용될 수
있다.** 이 저장소는 장애인 복지 서비스의 다기관 운영 코드다. 켜려면 무보존 옵션으로 바꾸는
판단이 먼저다. 시크릿이 없으면 자체 스킵하므로 **그냥 두면 아무 일도 일어나지 않는다.**

## 가장 큰 결과: "pushed ≠ deployed" 가 깨진다

현재 CLAUDE.md 는 `origin` 을 **백업 remote** 로 규정하고 "Actions 가 비활성이라 푸시해도
배포되지 않는다 — pushed ≠ deployed" 라고 적고 있다. 이 계획을 실행하면 **그 문장이 거짓이
된다.** 이후로는 master 머지가 곧 프로덕션 배포다. 오늘 PR #4 를 머지한 것도, Actions 가
켜져 있었다면 배포를 유발했을 것이다.

이건 부작용이 아니라 이전의 목적 그 자체지만, **문서·습관·리뷰 기준이 함께 바뀌어야 한다.**
CLAUDE.md 와 `.agent/rules/deploy-guard.md` 의 "배포는 로컬 전용" 서술은 전면 갱신 대상이다.

## 실행 계획 (단계별 · 각 단계 확인 후 다음으로)

한 번에 켜지 않는다. 각 단계는 되돌릴 수 있어야 한다.

### Phase 0 — 준비 (저장소 변경 없음 · 사람이 해야 하는 부분)
1. 배포 전용 서비스 계정 생성, 역할은 최소로 시작 —
   **절차: [docs/deploy-service-account.md](../deploy-service-account.md)**.
2. `ENV_FILE` 내용 확정 — 눈으로 보지 말고 **도구로 검증한다**. 붙여넣을 내용을 그대로 로컬
   `.env` 에 두고 `npm run validate:deploy-env -- --project disability-integrated-care` 가
   `exit 0` 이어야 한다. 이 검사가 누락 키·말줄임표·API 키 형태·**커밋된
   `public/firebase-messaging-sw.js` 와의 일치**까지 한 번에 본다(그래서 "눈으로 39자 세기"
   보다 강하다). 통과한 `.env` 전체를 그대로 시크릿 값으로 넣는다.
   필수 키는 `VITE_FIREBASE_API_KEY` · `VITE_FIREBASE_PROJECT_ID` · `VITE_FIREBASE_APP_ID` ·
   `ALIMTALK_PROXY_URL` · `HOLIDAY_API_KEY` 5개이고(`REQUIRED_DEPLOY_ENV_KEYS`), SW 대조를 위해
   나머지 Firebase 웹 설정 3개(`AUTH_DOMAIN`·`STORAGE_BUCKET`·`MESSAGING_SENDER_ID`)도 함께 넣는다.
   `HOLIDAY_API_KEY` 는 워크플로가 별도 시크릿에서 `.env` 와 `functions/.env` 양쪽에 덧붙이므로,
   `ENV_FILE` 자체에는 없어도 된다(검증은 두 파일의 합집합을 본다).
   (2026-11 갱신: 읽는 곳이 functions 뿐이라 이제 `functions/.env` 에만 덧붙인다.)
3. 리포 변수 `FIREBASE_PROJECT_ID = disability-integrated-care` 등록.
4. 시크릿 등록: `ENV_FILE`, `FIREBASE_SERVICE_ACCOUNT`, `EMAILJS_PRIVATE_KEY`, `HOLIDAY_API_KEY`.
   (2026-11 갱신: `EMAILJS_PRIVATE_KEY` 는 폐기 — EmailJS 미사용, `deploy.yml` 이 더는 주입하지 않는다.)
   `GEMINI_REVIEW_API_KEY` 는 **넣지 않는다**(위 (6)).
5. Settings → Environments 에서 환경 2개를 만든다:
   - **`production-manual`** — Required reviewers 를 **반드시 등록**한다. 등록하지 않으면
     위 (3) ③ 이 조용히 무력화된다(승인 없이 통과하며 로그로 구분되지 않는다).
   - **`production`** — 자동 경로용. 리뷰어 없이 두면 머지 시 승인 없이 배포된다(의도된 기본).
     자동 배포에도 승인을 원하면 여기에도 리뷰어를 등록한다.

### Phase 1 — 검증 파이프라인만 켠다 (배포 없음)
6. 안 쓸 워크플로 정리: `pr-review-gemini.yml` 은 보류(파일은 남기되 시크릿 미등록으로 무동작),
   `lighthouse.yml`·`preview.yml` 은 쓸지 판단.
7. Actions 활성화(`Allow all actions and reusable workflows`) 직후 `deploy.yml` 을 **일시 비활성**
   → `ci.yml` 만 돌게 한다.
   - **`Require actions to be pinned to a full-length commit SHA` 는 이 단계에서 켜지 않는다.**
     워크플로가 쓰는 액션 7개 중 6개는 full SHA 로 핀돼 있으나, `pr-review-gemini.yml` 의
     `docker://pragent/pr-agent@sha256:…` 는 git SHA 가 아니라 **이미지 다이제스트**다. 이 설정이
     그 형식을 어떻게 판정하는지 확인되지 않았으므로, CI 초록을 확인한 뒤 별도로 켠다
     (한 번에 켜면 빨강의 원인이 코드인지 설정인지 갈리지 않는다).
8. PR 하나로 `ci.yml` 이 끝까지 초록인지 확인. 여기서 실패하면 배포 leg 은 손도 대지 않는다.

> **`preview.yml` 은 미리 끌 수 없고, 무해하지도 않다 (2026-08-08 실행 중 확인).** GitHub 은
> 워크플로를 **이벤트가 발생해야 인덱싱**한다. Actions 를 켠 직후 Actions 탭에 나타난 것은
> `deploy.yml` 과 Dependabot 뿐이었고, master 에 있는 `ci.yml`·`preview.yml`·`lighthouse.yml`·
> `pr-review-gemini.yml` 은 목록에 없어 **UI 로 비활성할 대상 자체가 없었다.** 즉 `preview.yml`
> 은 첫 PR 이벤트에서 한 번은 반드시 돈다.
>
> 그리고 그 한 번이 **실제 배포였다** — 시크릿이 다 있으므로 프로덕션 프로젝트에 프리뷰 채널
> (`pr6-…`, 7일 만료)이 게시됐다. 라이브 사이트는 아니지만 인증 없이 접근 가능한 공개 URL 이고,
> `ENV_FILE` 이 실값이므로 **프로덕션 Firebase 를 바라보는 동작하는 앱**이다.
>
> **따라서 Actions 를 켜기 전에 `preview.yml` 을 쓸지 먼저 결정해야 한다.** 쓰지 않을 거라면
> UI 로는 막을 수 없으므로 파일 자체를 손대야 한다(삭제하거나 `on:` 을 `workflow_dispatch` 로
> 좁힌다). 이 저장소는 첫 실행을 한 번 겪은 뒤 UI 에서 비활성했다.

#### Phase 1 사전 실측 (2026-08-08) — "`ENV_FILE` 없이 `ci.yml` 이 도는가"

> ⚠️ **이 절의 전제는 이 저장소에 맞지 않았다.** 아래 표는 "시크릿·리포 변수가 하나도 없다"
> 를 가정하고 러너 조건을 재현한 것인데, 실제로는 **4개 시크릿과 `FIREBASE_PROJECT_ID` 변수가
> 2026-08-05 에 이미 등록돼 있었다**(아래 "Phase 1 실행 결과" 참고). `ci.yml` 행은 최악 조건
> 검증으로서 여전히 유효하지만, `preview.yml`·`deploy.yml` 행은 **이 저장소에서 일어나는 일이
> 아니다.** 남겨두는 이유는 "시크릿이 없으면 안전하다" 는 추정이 어떻게 빗나갔는지가 이 문서의
> 값이기 때문이다.

| 워크플로 | 시크릿이 **없을 때** (가정) | 근거 |
|---|---|---|
| `ci.yml` | **초록** | 빈 `.env` + `VITE_*` 환경변수 제거로 `npm run build` 실행 → **exit 0**. prebuild 가드가 "설정이 비어 있어 SW 를 생성하지 않는다(기존 파일 보존)" 경고만 남기고 추적 파일 해시는 불변. 나머지 단계(lint·타입·단위+커버리지·functions·rules)는 `.env` 를 쓰지 않는다 |
| `preview.yml` | 빨강 (~~이 저장소는 해당 없음~~) | `Resolve deploy target` 이 `vars.FIREBASE_PROJECT_ID` 미설정으로 `exit 1` 할 것이라 봤으나, 변수가 실재해 **통과하고 실제로 배포했다** |
| `deploy.yml` | 배포 전 중단 (~~이 저장소는 해당 없음~~) | `validate:deploy-env`(181행)가 `firebase deploy`(228·252행) 앞이라 키 누락 시 `exit 1` — 그러나 `ENV_FILE` 이 실재하므로 이 저지선은 작동하지 않는다 |
| `lighthouse.yml` | 주간 스케줄에만 동작 | `ENV_FILE` 만 사용 |
| `pr-review-gemini.yml` | 자체 스킵 | 시크릿 없으면 무동작 |

**확실히 해소된 것**: CLAUDE.md·`deploy-guard.md` 의 "시크릿이 없어 `ci.yml` 이 실패한다" 는
서술은 사실이 아니다(두 문서 정정함). `ci.yml` 은 시크릿이 있든 없든 통과한다.

미검증으로 남는 것: `ci.yml` 의 **master push 전용** 단계(E2E·인증 E2E·번들 크기)는 빈 `.env`
로 돌려보지 않았다. PR 단계에는 없으므로 Phase 1 판정에는 영향이 없으나, 첫 master 머지
때 확인해야 한다.

부수 확인: 이 클라우드 환경의 `VITE_FIREBASE_*` 는 **현재 올바르다** — projectId 가
`disability-integrated-care` 이고 API 키는 `AIza`+35자(39자)로 커밋된
`public/firebase-messaging-sw.js` 와 접미사까지 일치한다. 2026-08-04 에 기록된 오염
(다른 프로젝트 · 42자 잘린 키)은 그 시점 상태이고 지금은 재현되지 않는다. 다만 환경 값은
언제든 바뀔 수 있으므로 가드는 그대로 둔다.

#### Phase 1 실행 결과 — ✅ 완료 (2026-08-08)

Actions 를 `Allow all actions and reusable workflows` 로 활성화하고 PR #6 에서 확인했다.

| 항목 | 결과 |
|---|---|
| `ci.yml` | **초록 · 5분 05초** — lint · 타입(front/functions) · agent-docs · 빌드 · 단위+커버리지 게이트 · functions Jest · Rules 에뮬레이터 전부 통과 |
| `deploy.yml` | 활성화 직후 UI 에서 **비활성** — 실행 0건 |
| `preview.yml` | 첫 PR 이벤트에서 1회 실행 후 **비활성**. 그 1회는 실제 프리뷰 채널 배포였다 |

**가장 중요한 발견: Phase 0 의 시크릿·변수 등록은 이미 끝나 있었다.**
`Settings → Secrets and variables → Actions` 실측(2026-08-08):
`ENV_FILE` · `FIREBASE_SERVICE_ACCOUNT` · `EMAILJS_PRIVATE_KEY` · `HOLIDAY_API_KEY` 4개 모두
**2026-08-05 등록**, 리포 변수 `FIREBASE_PROJECT_ID` 도 설정돼 있다(프리뷰 배포가 프로젝트를
정확히 찾은 것이 그 증거다). 이 문서가 Phase 0 을 "앞으로 할 일" 로 적어둔 채여서 **읽는
쪽이 미등록 상태로 오판하기 쉬웠다** — 실제로 이번 작업에서 그 오판이 일어났고, "시크릿이
없으니 안전하다" 는 전제로 세운 예측이 빗나갔다.

**그 함의**: Actions 를 켠 순간부터 `deploy.yml` 은 **필요한 자격을 모두 갖춘 상태**였다.
master 머지 → CI 성공 → 자동 프로덕션 배포가 실제로 가능했고, 그것을 막은 유일한 장치는
"켜자마자 UI 에서 비활성" 이라는 수동 조치였다. 워크플로 안의 가드(`validate:deploy-env` 등)는
**값이 없을 때만** 저지선이 되므로, 값이 다 있는 이 저장소에서는 저지선이 아니다.

**따라서 남은 것은 "시크릿을 등록하는 일" 이 아니라 "지금 등록된 서비스 계정이 배포 전용
최소권한인지 확인하고, 아니면 교체하는 일"** 이다(위 (4)). 등록된 `FIREBASE_SERVICE_ACCOUNT`
가 `Owner`/`Editor` 계열이면 배포 파이프라인이 이용자 데이터에 닿는다.

### Phase 2 — 검증 강화 (위 (1)(2) 해소) — ✅ 적용 완료 (2026-08-04)

Actions 를 켜지 않아도 할 수 있는 작업이라 Phase 0·1 보다 먼저 끝냈다.

9. ✅ `scripts/lib/firebaseEnvChecks.ts` — 값 위생 기준을 공유 모듈로 분리.
   `swConfigGuard.ts`(prebuild)와 `deployEnvGuard.ts`(배포)가 같은 기준을 쓴다.
10. ✅ `scripts/lib/deployEnvGuard.ts` + `scripts/validate-deploy-env.ts` — 누락·프로젝트·형태·
    추적 파일 일치를 보고 문제가 있으면 `exit 1`. `deploy.yml` 의 인라인 검사를 대체했다.
    npm 스크립트: `npm run validate:deploy-env [-- --project <id>]`.
11. ✅ 음성 테스트 — 단위 테스트 18개(`deployEnvGuard.test.ts`)와 **CLI 실측 6종**:
    | 시나리오 | 결과 |
    |---|---|
    | 현재 클라우드 환경 그대로 | `exit 1` — `ALIMTALK_PROXY_URL` 없음(이 환경은 배포 환경이 아니므로 정상) |
    | 정상 값 + 배포 대상 일치 | `exit 0` — **실제 커밋된 SW 파일과 대조하여 통과** |
    | 잘린 API 키(42자, 사고 재현) | `exit 1` — 말줄임표·형태·SW 불일치 3건 모두 적발 |
    | 형태는 정상이나 SW 파일과 다른 키 | `exit 1` — 일치 검사 단독 동작 확인 |
    | 다른 프로젝트(`disability-after-school`) | `exit 1` |
    | `--project` 불일치 | `exit 1` — "번들과 배포처가 어긋난다" |

### Phase 3-a — 수동 배포 제한 (위 (3) 해소) — ✅ 적용 완료 (2026-08-04)

Actions 활성화 없이 워크플로 파일만으로 되는 작업이라 먼저 끝냈다.

12. ✅ `workflow_dispatch` 에 세 겹의 제한 — `confirm` 입력, 대상 커밋의 CI 성공 확인,
    `production-manual` 환경 승인. 앞 두 겹은 워크플로가 강제하므로 리포 설정과 무관하게
    동작한다. 자세한 내용과 ③의 함정은 위 (3) 항목 참고.
13. ✅ Functions invoker 바인딩 자동 확인 (위 (5)) — `scripts/lib/publicInvokerPolicy.ts` +
    `scripts/verify-invoker-bindings.ts`, `deploy.yml` 의 functions 배포 직후 단계.
    단위 테스트 19개(드리프트 고정 포함). `google-auth-library` 를 명시 devDependency 로 올렸다
    (전이 의존에 기대지 않기 위해서이고, 덕분에 로컬에서도 돌아간다).

### Phase 3-b — 배포 leg 활성화 — ✅ 완료 (2026-08-08)
14. ✅ `deploy.yml` 활성화. `workflow_dispatch` 에 `scope` 입력(`all`/`hosting`/
    `functions-rules-indexes`)을 추가해 좁게 시작할 수단을 먼저 만들었다. 자동 경로에는
    입력이 없으므로 `event_name` 검사로 걸러 전체 배포를 유지한다.
15. ✅ 수동 `scope: hosting` → 성공(41초). 이어서 `scope: functions-rules-indexes` →
    **첫 시도 실패**, IAM 보강 후 성공(함수 배포 2분 04초 + invoker 검증 16초).

#### 실제로 막힌 것 — 런타임 SA 에 대한 `iam.serviceAccountUser`

```
Error: Missing permissions required for functions deploy. You must have permission
iam.serviceAccounts.ActAs on service account disability-integrated-care@appspot.gserviceaccount.com.
```

두 가지가 문서의 가정과 달랐고, `docs/deploy-service-account.md` 에 반영했다:

- **런타임 SA 가 App Engine 기본 SA(`{project}@appspot`)** 였다. 문서는 Compute 기본 SA
  (`{번호}-compute@developer`)를 가정했다. 프로젝트마다 다르므로 추측하지 말 것.
- **이 바인딩은 프로젝트 IAM 화면에 보이지 않는다.** 서비스 계정 리소스에 붙기 때문이다.
  그래서 "프로젝트 IAM 을 보니 역할이 충분하다"는 판단이 틀렸다. 실제로 이 세션에서 그
  오판을 했고, 배포를 돌려보고서야 드러났다. **IAM 화면 확인은 배포 시도를 대체하지 못한다.**

보강 후 배포 파이프라인 전 구간이 실증됐다 — `validate:deploy-env` → 빌드 → 단위 테스트 →
보안 감사 → 배포 → **invoker 바인딩 양방향 검증**(위 (5))까지 모두 통과.

#### 자동 배포 경로의 잠복 버그 — gate 의 변경 판정

첫 자동 실행(머지 직후)은 **초록이었지만 `deploy` 잡이 skip** 됐다. `gate` 의
`git diff --name-only HEAD^ HEAD` 가 "master 푸시 = 머지 커밋 하나"를 전제했는데, 이
저장소는 이력이 선형이라 **rebase 로 머지**한다. PR #6(커밋 8개)의 마지막 커밋이
`.github/workflows/deploy.yml` 만 건드린 것이어서 "배포할 변경 없음"으로 판정됐다.

**배포가 빠졌는데 실패 신호가 없는** 종류라 눈치채기 어렵다(15초 만에 초록으로 끝났다).
squash 머지에서도 같은 문제가 생기고, 머지 방식은 리포 설정이라 워크플로 파일만 보고는
알 수 없다. 그래서 **변경 판정 자체를 제거**했다 — 문서만 바뀐 푸시는 `ci.yml` 의
`paths-ignore` 가 CI 를 돌리지 않아 어차피 배포되지 않으므로, 남는 낭비는 `.github/**` 만
바꾼 푸시뿐이다. 배포가 몇 분 더 도는 비용보다 조용히 빠지는 비용이 크다.

### Phase 4 — 문서 정리 — 진행 중 (2026-08-08)
16. ✅ CLAUDE.md·`.agent/rules/deploy-guard.md` 의 "배포는 로컬 전용"·"pushed ≠ deployed" 갱신.
17. ✅ `OPERATIONS.md`·`ROLLBACK.md` 에 CI 배포 기준 절차/롤백 반영.
18. ✅ 이 ADR 의 상태를 `Accepted` 로.

**Phase 4 에서 정리한 핵심**: 롤백의 전제가 바뀌었다. **로컬 CLI 롤백은 이제 일시적이다** —
`master` 가 CI/CD 의 정본이라 다음 푸시가 문제 코드를 다시 배포한다. 그래서 ROLLBACK.md 를
**① 즉시 완화(Console/CLI, 수초~수분) → ② 영구 고정(`master` revert, 약 12분)** 2단계로
다시 썼다. ②를 빼먹으면 롤백이 조용히 풀리며, 이것이 가장 흔한 사고 형태다.
배포 전 체크리스트도 "CI 가 이미 강제하는 것"과 "사람이 판단할 것"(배포 시점, 데이터
마이그레이션 동반 여부 등)으로 갈랐다 — 전자를 손으로 확인하는 것은 낭비다.

### 남은 후속 과제 (급하지 않음)
- **`secretmanager.admin` · `storage.admin` 좁히기** — 배포 계정에 붙은 두 역할이 필요보다
  넓다. `secretmanager.admin` 은 비밀 **값 읽기**를 포함하고, `storage.admin` 은 프로젝트의
  모든 GCS 버킷(Firestore 백업 포함)에 닿는다. 배포는 성공했으니, 이제 좁혀보며 무엇이
  실제로 필요한지 확인할 수 있다.
- **자동 배포 경로 실증** — gate 수정 후 아직 "머지 → 자동 배포"가 실제로 끝까지 도는 것을
  보지 못했다. 다음 master 머지가 첫 검증이다.
- **Workload Identity Federation 전환** — 장수명 JSON 키를 없애는 후속 과제
  (`docs/deploy-service-account.md` 6절).

## 롤백

- **Phase 1~2**: Actions 재비활성화 또는 워크플로 파일 되돌리기. 프로덕션에 영향 없음.
- **Phase 3 이후**: 배포가 실제로 나가므로 `ROLLBACK.md` 절차가 정본. 추가로 Actions 를 끄면
  즉시 자동 배포가 멈추고 로컬 배포 경로가 그대로 남는다 — 되돌릴 수 없는 단계는 없다.

## 남은 작업 / 주의

- ~~Phase 0 의 시크릿·변수 등록과 Actions 활성화는 사람이 직접 해야 한다.~~ ✅ **완료
  (시크릿·변수 2026-08-05, Actions 활성화 2026-08-08)** — 여전히 사람만 할 수 있는 작업이
  맞지만, **이미 되어 있다.** 이 문서를 읽고 "아직 미등록" 으로 단정하지 말 것. 현재 상태는
  `Settings → Secrets and variables → Actions` 와 Actions 탭에서 직접 확인한다.
- **현재 워크플로 활성 상태(2026-08-08)**: `ci.yml` 만 활성. `deploy.yml`·`preview.yml` 은 UI 에서
  수동 비활성(`Disabled`). 이 비활성은 **리포 설정에만 있고 파일에는 없다** — 저장소를 클론해
  워크플로 파일만 봐서는 알 수 없고, 누군가 `Enable workflow` 를 누르면 즉시 되살아난다.
- ~~`ci.yml` 이 `ENV_FILE` 없이도 통과하는지는 확인되지 않았다.~~ ✅ **해소 (2026-08-08)** —
  빈 `ENV_FILE` 로 빌드 exit 0 확인. 위 "Phase 1 사전 실측" 표 참고. 시크릿 없이 켰을 때
  빨개지는 것은 `preview.yml` 이다.
- 위 (1)(2) 는 Phase 2, (3)(5) 는 Phase 3-a 에서 해소됐다. **남은 선행 조건은 (4) 최소권한
  서비스 계정 하나뿐**이고, 절차는 [docs/deploy-service-account.md](../deploy-service-account.md)
  에 있으나 **실행은 GCP·GitHub 관리 권한이 필요해 사람이 해야 한다**(클라우드 세션 토큰으로는
  안 된다 — 브랜치 삭제조차 403이었다).
- Phase 3-a 의 세 번째 겹(`production-manual` 승인)은 **Phase 0-5 를 하지 않으면 조용히
  무력화된다.** 워크플로 파일만 보고 "승인 게이트가 있다"고 판단하지 말 것 — 리뷰어 등록
  여부는 리포 설정에만 있다.
- `validate-deploy-env.ts` 는 `ALIMTALK_PROXY_URL` 을 필수로 요구하므로(ADR-0001) **클라우드
  세션에서는 그냥 실행하면 실패한다.** 이 환경에는 그 값이 없다 — 배포 환경이 아니기 때문이며
  정상이다. 로컬에서 확인할 때는 `.env` 가 채워진 상태여야 한다.
