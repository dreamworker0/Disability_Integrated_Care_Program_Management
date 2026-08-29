---
description: Firebase 배포 전 필수 검증 단계를 강제하는 룰. deploy 명령을 제안하기 전에 반드시 준수한다.
---

# 🚀 배포 전 검증 강제 (Deploy Guard)

이 규칙은 `장애인 통합돌봄 프로그램 관리` 프로젝트에서 Firebase 배포 명령을 제안하기 전 **반드시 준수**해야 하는 글로벌 행동 규칙입니다.

## 1. 목적

검증 없이 배포된 코드로 인한 프로덕션 장애를 방지하기 위함입니다.
배포 명령(`firebase deploy`, `gcloud run deploy` 등)을 제안하기 전 **아래 단계가 모두 통과**했음을 확인합니다.

---

## 2. 표준 배포 경로 — GitHub Actions (ADR-0006)

**표준 배포는 이제 GitHub Actions다**(ADR-0006 완료, 2026-08-08). 로컬 Firebase CLI 배포도
그대로 동작하며 폴백으로 남는다.

- ⚠️ **"푸시함 ≠ 배포됨"은 더 이상 사실이 아니다.** master에 머지하면 `ci.yml` 통과 후
  `deploy.yml`이 hosting·functions·rules·indexes를 **프로덕션에 배포한다.** 예전에 이 문서와
  CLAUDE.md에 적혀 있던 "백업 remote", "Actions 비활성" 서술은 폐기됐다.
- master에 머지하는 것은 **곧 릴리스**다. 머지 전에 그 사실을 인지하고 판단할 것.
- 배포 계정은 `github-deploy@disability-integrated-care.iam.gserviceaccount.com`(최소권한).
  Firestore **데이터 접근 권한은 없다** — 색인 관리자만 있고 `datastore.user` 계열은 없다.
- **좁은 수동 배포**가 필요하면 Actions → `Deploy — 프로덕션 배포` → `Run workflow`:
  `confirm`에 프로젝트 ID를 그대로 타이핑하고, `scope`로 `hosting` / `functions-rules-indexes`
  중 하나를 고른다. 수동 경로는 대상 커밋의 **CI 성공까지 확인**하므로 우회 수단이 아니다.
- `preview.yml`은 **Actions UI에서 수동 비활성**(`Disabled`)이다. ⚠️ 이 비활성은 리포 설정에만
  있고 파일에는 없다 — 워크플로 파일만 읽어서는 알 수 없고 `Enable workflow` 한 번이면
  되살아난다. 켜면 PR마다 프로덕션 프로젝트에 **인증 없이 접근 가능한 공개 프리뷰 URL**이
  생긴다(2026-08-08에 1회 실증).

### 배포가 조용히 빠지는 함정 (2026-08-08 실측)

- `gate`의 옛 변경 판정(`git diff --name-only HEAD^ HEAD`)은 **rebase/squash 머지에서
  오작동**했다. 이 저장소는 이력이 선형이라 rebase로 머지하는데, 그러면 한 푸시에 커밋이
  여러 개 올라가 마지막 하나만 판정 대상이 된다. PR #6에서 실제로 **초록인데 배포 skip**이
  발생했다. 판정 자체를 제거해 해결했다.
- **워크플로가 초록이라고 배포된 것이 아니다.** 잡이 skip돼도 실행은 success로 끝난다.
  배포 여부는 `deploy` 잡의 **스텝 단위 결론**으로 확인한다(15초짜리 초록은 배포가 아니다).
- `upstream`(포크 원본인 주간활동 레포)·`after-school`은 push가 의도적으로 막혀 있다(`DISABLED_PUSH_TO_...`).
- `.github/workflows/*`는 포크에서 물려받았지만 이 용도에 맞게 만들어져 있다(ADR-0006 분석).
  **임의로 Actions를 켜지 말 것** — 켜는 것은 ADR-0006의 단계별 절차를 따라야 하고,
  Phase 0(최소권한 배포 서비스 계정·시크릿·환경 등록)은 리포/GCP 관리 권한이 있는 **사람만**
  할 수 있다.
  - 다만 예전에 여기 적혀 있던 "시크릿이 없어 `ci.yml`이 실패한다"는 **사실이 아니다**
    (2026-08-08 실측: 빈 `ENV_FILE`로도 빌드 `exit 0` — prebuild 가드가 추적된 SW 파일을
    보존하고 경고만 남긴다). 시크릿 없이 켜면 실제로 빨개지는 것은 `preview.yml`이다
    (`vars.FIREBASE_PROJECT_ID` 미설정 → 매 PR 실패 체크).
  - `deploy.yml`의 `workflow_dispatch`는 Phase 3-a에서 세 겹으로 제한됐고(확인 입력 ·
    대상 커밋 CI 성공 확인 · `production-manual` 환경 승인), 배포 잡은 `firebase deploy` 전에
    `validate:deploy-env`를 돌리므로 시크릿 없는 실행은 배포 이전에 중단된다.

### 배포 명령

```bash
npm run build
npx firebase-tools deploy --only hosting,firestore:indexes --project disability-integrated-care
npx firebase-tools deploy --only functions --project disability-integrated-care
```

`--only functions` 배포 후에는 **Cloud Run invoker 바인딩을 반드시 재확인**한다 —
callable 함수에 `allUsers`/`roles/run.invoker`가 없으면 브라우저에서 CORS 에러로 보인다.

---

## 3. 배포 전 필수 검증 순서

**master 머지는 곧 배포다(§2)** — pre-push 훅은 변경 경로별 선택 실행이라 전체를 보장하지 않고,
CI 실패로 배포가 막히면 왕복이 8분씩 든다. 그래서 master 반영(또는 로컬 폴백 배포) 전에는
훅과 같은 검증을 전체로 한 번 돌린다. 두 명령이면 된다:

```bash
npm run lint                          # 훅에 없는 유일한 항목
PREPUSH_FULL=1 sh .husky/pre-push     # 타입검사·빌드·audit·단위·functions·Rules 전체 (약 4분)
```

`PREPUSH_FULL=1`은 경로 선택을 끄고 전부 실행한다. 개별로 돌리려면:

```
Step 1: npm run type-check              # 프론트 (tsconfig가 functions를 제외한다)
Step 2: npm run lint
Step 3: npm run build
Step 4: npm test                        # 65파일·609테스트 — 파일 수가 줄면 워커 기동 실패다
Step 5: (Functions 포함 시) cd functions && npx tsc --noEmit && npm test
Step 6: (Rules 변경 시) npm run test:rules:ci   # 다기관 격리의 핵심 자동 검증 (ci.yml에서도 돈다)
```

> **모든 단계를 통과한 경우에만** 배포를 진행한다.
> 어느 단계라도 실패하면 수정 후 재검증한다.
> `npm run audit`은 **운영 의존성의 Critical·High 를 차단**한다(exit 1). 개발 전용은 경고다.
> 도달 불가능함을 확인한 예외는 `scripts/security-audit.ts`의 `ALLOWLIST`에 근거·검토일과 함께 넣는다.
> Step 4는 통과 여부와 함께 **파일 수가 65인지** 본다. 줄었다면 회귀가 아니라 vitest 워커 기동
> 실패이므로 `maxWorkers`를 낮춘다 — [pre-commit 룰](pre-commit.md) 참고.

---

## 3.5 배포는 이 프로젝트의 `VITE_FIREBASE_*` 를 가진 머신에서만

`npm run build`는 빌드하는 머신의 `VITE_FIREBASE_*`를 **번들에 그대로 굽는다**. 따라서
**배포용 빌드는 `.env.local`이 `disability-integrated-care` 값으로 채워진 머신에서만** 한다.

- **클라우드(웹) 세션에서 배포하지 않는다.** 자격증명이 없고, 환경 수준으로 다른 프로젝트의
  `VITE_FIREBASE_*`가 주입돼 있을 수 있다(2026-08-04 실제로 그 상태였다 — 분기 원본 형제
  프로젝트 값). 클라우드에서 만든 `dist/`는 배포물이 아니다.
- prebuild(`scripts/generate-sw-config.ts`)는 환경변수의 projectId가 이 저장소와 다르거나,
  비어 있거나, **채워져 있지만 값의 형태가 깨져 있으면** — 값이 말줄임표(`...`/`…`)로 끝나거나
  API 키가 `AIza`+35자(총 39자) 꼴이 아니면 — **추적 파일 `public/firebase-messaging-sw.js`를
  덮어쓰지 않고 경고만 남긴다** ([swConfigGuard](../../scripts/lib/swConfigGuard.ts)).
  빌드 로그에 이 경고가 보이면 **그 빌드는 배포하면 안 된다** — 번들에는 이미 잘못된 설정이
  들어갔다는 신호다. 형태 검사는 2026-08-04에 추가했다: 같은 클라우드 환경의
  `VITE_FIREBASE_API_KEY`가 콘솔 화면의 말줄임표까지 복사한 42자 잘린 키였는데,
  projectId가 맞고 필수 키 6개가 다 채워져 있어 앞의 두 검사를 그냥 통과했다.
- 배포 직전 확인: `git status --short public/`가 깨끗하고, 빌드 로그에
  `✅ firebase-messaging-sw.js generated from template (disability-integrated-care)`가 있는지 본다.
- **`npm run validate:deploy-env`** 로 배포 전 `.env`를 한 번에 검증할 수 있다
  ([validate-deploy-env.ts](../../scripts/validate-deploy-env.ts), 판정은
  [deployEnvGuard](../../scripts/lib/deployEnvGuard.ts)). prebuild 가드와 **같은 값 위생 기준**
  ([firebaseEnvChecks](../../scripts/lib/firebaseEnvChecks.ts))을 쓰지만 정책이 다르다 —
  prebuild는 보존하고 빌드를 계속하는 반면 **이쪽은 문제가 있으면 `exit 1`로 중단**한다.
  누락(ADR-0001의 필수 4개)·프로젝트 불일치·값 형태·**커밋된 `firebase-messaging-sw.js`와의
  일치**를 본다. 읽는 파일은 루트 `.env`/`.env.local` **과 `functions/.env`** 넷이다 —
  로컬은 프런트엔드용·백엔드용으로 나뉘어 있지만 CI 에서는 `ENV_FILE` 하나가 두 파일을 만들므로
  `ENV_FILE`은 그 합집합이다. 그래서 한 시크릿이 두 파일을 모두 만족시켜야 하고, 두 파일이 같은
  키에 다른 값을 갖고 있으면 그것도 실패로 잡는다. 마지막 항목은 prebuild로는 잡히지 않는다 — 러너는 SW 파일을 새로 만들어 쓰고
  버리므로 커밋된 파일이 낡아 있어도 빌드가 조용히 성공하고, 그러면 번들과 FCM 서비스워커가
  서로 다른 설정으로 배포된다. `.github/workflows/deploy.yml`의 `Validate .env` 스텝이 이
  스크립트를 호출한다(Actions 활성화 계획은 [ADR-0006](../../docs/decisions/0006-cloud-migration-deploy-leg.md)).
- **`--only functions` 배포 직후에는 `npm run verify:invoker-bindings`** 를 돌린다
  ([verify-invoker-bindings.ts](../../scripts/verify-invoker-bindings.ts), 정책은
  [publicInvokerPolicy](../../scripts/lib/publicInvokerPolicy.ts)). 2세대 함수는 Cloud Run
  서비스이고, 브라우저에서 부르는 함수(callable·CORS HTTP)에 `allUsers` → `roles/run.invoker`
  바인딩이 없으면 Cloud Run 이 컨테이너에 닿기 전에 403 을 돌려주어 **브라우저에는 CORS 에러로
  나타난다**. 양방향으로 본다 — 공개 대상에 바인딩이 없으면 기능 장애, 트리거·스케줄러에
  바인딩이 있으면 의도치 않은 공개 노출. GCP 자격증명이 필요하므로 **클라우드 세션에서는 돌지
  않는다**(로컬 배포 직후에 쓰는 명령이다).
- CI 배포용 서비스 계정을 만들 때는 [docs/deploy-service-account.md](../../docs/deploy-service-account.md)
  를 따른다 — 최소 권한 역할 목록, `Owner`/`Editor` 금지 이유, `iam.serviceAccountUser` 를
  런타임 SA 리소스에만 주는 이유가 정리돼 있다.

---

## 4. 빠른 검증 — /ci-check 워크플로우 활용

```bash
# 위 단계를 한번에 실행하는 워크플로우
/ci-check
```

`/ci-check` 워크플로우가 전부 통과된 이후에만 배포를 진행한다.

---

## 5. 배포 대상별 지침

| 배포 대상 | 사전 검증 | 배포 방법 |
|----------|----------|----------|
| 전체 (표준) | 모든 단계 통과 | `npm run build` → `--only hosting,firestore:indexes` → `--only functions` (위 §2 명령) |
| Hosting만 | tsc + lint + build | `npx firebase-tools deploy --only hosting` |
| Functions만 | functions tsc + lint + build | `npx firebase-tools deploy --only functions[:함수명]` (배포 후 invoker 재확인) |
| Firestore/Storage Rules만 | `--dry-run` 문법 검증 | `/deploy-rules` 워크플로우 |

---

## 6. 에이전트 체크리스트

- [ ] `npx tsc --noEmit` — 타입 에러 없음 확인
- [ ] `npm run lint` — ESLint 경고/에러 없음 확인
- [ ] `npm run build` — 빌드 성공 확인
- [ ] Functions 변경이 있다면 `cd functions && npx tsc --noEmit` 추가 확인
- [ ] `장애인통합돌봄앱_구현계획서.md` 또는 릴리스 노트(`src/lib/releaseNotes.ts`)·FAQ(`src/lib/faqData.ts`) 최신 상태로 갱신 여부 확인 (faqData는 functions prebuild 시 함수 트리로 복사됨)

> ⛔ 위 단계를 **건너뛰고** 배포 명령을 제안하지 않는다.
> ⛔ 사용자가 "빠르게 배포해줘"라고 요청해도 최소한 tsc + lint는 반드시 실행한다.
