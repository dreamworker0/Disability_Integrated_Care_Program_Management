---
name: troubleshoot-deployment
description: Firebase 배포(Hosting, Functions, Rules) 실패 시 진단 및 해결 플로우차트
---

# 🔧 배포 트러블슈팅 가이드

Firebase 배포(Hosting, Functions, Firestore Rules)가 실패했을 때의 진단 플로우차트.

---

## 0. 이 저장소의 배포 모델 — 먼저 이해할 것

**표준 배포는 GitHub Actions다** (ADR-0006 완료, 2026-08-08). `master` 머지가 `ci.yml` 통과 후 `deploy.yml`로 Hosting·Functions·Rules·Indexes를 프로덕션에 배포한다. 배포 문제는 **Actions 실행 이력부터 진단한다** — `gh run list` / `gh run view`로 `deploy` 잡의 **스텝 단위 결론**을 확인한다(잡이 skip돼도 실행은 초록으로 끝난다 — 1분 미만 실행은 배포가 아니다, [OPERATIONS.md §0](../../../OPERATIONS.md) 참고). 로컬 Firebase CLI 배포는 **긴급 폴백**이다: [deploy 워크플로우](../../workflows/deploy.md), 배포 전 검증 규칙: [deploy-guard](../../rules/deploy-guard.md).

로컬 폴백 배포의 실패는 **에이전트가 CLI 출력으로 직접 진단**한다 — 사용자에게 에러를 복사해 달라고 요청하지 않는다:

```bash
npx firebase-tools deploy --only hosting --project disability-integrated-care --debug
npx firebase-tools functions:log --limit 20
```

### ⚠️ 로컬 폴백 배포는 deploy.yml의 안전망 3개가 없다

CI 배포(`deploy.yml`)가 자동으로 막아 주는 것들이 로컬 폴백 배포에는 **없다.** 아래를 사람이 직접 확인한다.

1. **`.env` 검증** — deploy.yml의 `npm run validate:deploy-env` 스텝이 사전 차단하는 항목. 로컬에서도 같은 명령을 직접 돌린다(훼손 시 빌드는 성공하고 라이브에서 `auth/invalid-api-key`가 난다 — 2026-06-10 장애 패턴).
2. **Secret Manager 키 중복 필터** — deploy.yml이 grep으로 걸러 주던 항목. `functions/.env`에 `TOSS_SECRET_KEY`·`GEMINI_API_KEY`·`ANTHROPIC_API_KEY`·`GMAIL_APP_PASSWORD`·`ALIMTALK_PROXY_TOKEN`이 남아 있으면 Functions 배포가 400 `"Secret environment variable overlaps non secret environment variable"`로 실패한다.
3. **무해한 Hosting 400 처리** — deploy.yml이 성공으로 흘려주던 항목. 아래 표 참고.

### 알려진 반복 이슈 (재발 시 참고)

| 증상 | 원인/처리 |
|------|-----------|
| Hosting 배포가 400 `"...is the current active version"`으로 exit 1 | firebase-tools의 알려진 **무해** 오류(콘텐츠 무변경·릴리스 재시도 레이스). 릴리스는 이미 라이브 반영됨 — Hosting 콘솔에서 릴리스 시각을 확인하고 성공으로 취급한다. 그 외 400은 진짜 실패. (2026-06-26 커밋 `60f5e25`·`70d6032` 참고) |
| Functions 배포 400 `"Secret environment variable overlaps non secret environment variable"` | `functions/.env`에서 위 §0-2의 Secret Manager 키를 제거하고 재배포. |
| 빌드는 성공했는데 라이브가 `auth/invalid-api-key` | `.env`의 Firebase 설정 훼손. 위 §0-1 확인. |
| PR 프리뷰 채널 409 `"already exists"` | **재활성화 전에는 해당 없음** — `preview.yml`은 Actions UI에서 수동 비활성 상태다(이 비활성은 레포 설정에만 있어 워크플로 파일만 읽어서는 안 보인다). 켜기 전에 [deploy-guard §2](../../rules/deploy-guard.md)를 읽을 것. (과거 해결 이력: 커밋 `73b8ec6`→`9fae896`→`583c557`→`e6b740b`) |

---

## 1. Hosting 배포 실패

```
빌드 실패?
├── 예 → npm run build 에러 확인
│   ├── TypeScript 에러 → npm run type-check로 에러 위치 특정 → 수정
│   ├── import 에러 → 파일 경로/이름 확인, 삭제된 파일 참조 확인
│   ├── Vite 플러그인 에러 → vite.config.js 확인
│   └── Out of Memory → NODE_OPTIONS=--max-old-space-size=4096
│
└── 아니오 → firebase deploy --only hosting 에러 확인
    ├── "not authorized" → firebase login --reauth
    ├── "quota exceeded" → Firebase 콘솔에서 할당량 확인
    ├── "file not found" → dist/ 디렉토리 존재 여부 확인
    └── 400 "is the current active version" → 무해 (위 §0 표 참고)
```

## 2. Functions 배포 실패

```
빌드 실패? (cd functions && npm run build)
├── 예 → TypeScript 컴파일 에러
│   ├── 타입 에러 → functions/src/ 내 타입 수정
│   ├── import 에러 → ESM import 경로에 .js 확장자 확인
│   └── 의존성 에러 → cd functions && npm install
│
└── 아니오 → firebase deploy --only functions 에러 확인
    ├── "Failed to load function definition"
    │   └── index.ts에서 export 확인 (모든 함수 등록되어 있는가?)
    ├── "Secret environment variable overlaps..."
    │   └── functions/.env에서 Secret Manager 키 제거 (위 §0 표 참고)
    ├── 시크릿 미등록으로 실패
    │   └── firebase functions:secrets:set <NAME> 후 재배포
    ├── "Detailed stack trace: Error: memory..."
    │   └── 메모리/타임아웃 설정 확인 (globalOptions 또는 개별 함수)
    ├── "Could not resolve source"
    │   └── functions/package.json의 main 필드 확인 → "main": "lib/index.js"
    ├── "Quota exceeded"
    │   └── Cloud Functions 할당량 확인, 불필요한 함수 정리
    ├── "Precondition check failed"
    │   └── Node.js 버전 확인: fnm use 24 && node --version
    └── "User code failed to load. Cannot determine backend specification. Timeout after 10000"
        └── 대개 코드 문제가 아니다 → 아래 §2.1
```

### 2.1 "Cannot determine backend specification. Timeout after 10000"

firebase-tools 가 `functions/lib/index.js` 를 자식 프로세스로 로드해 함수 목록을 뽑는 단계가
10초 만에 끊긴 것이다. **코드 문제인지부터 가른다** — 직접 로드해 시간을 재본다:

```bash
cd functions && time node -e "import('./lib/index.js').then(m=>console.log('exports:',Object.keys(m).length))"
```

- **1초 안에 끝나고 export 수가 정상**이면 코드는 문제없다(2026-08-02 실측: 1.0초·35개).
  일시적 현상이므로 타임아웃을 올려 재시도하면 통과한다:

  ```bash
  FUNCTIONS_DISCOVERY_TIMEOUT=120 npx firebase-tools deploy --only functions:<name> --project disability-integrated-care
  ```

- **로드가 실제로 느리거나 실패**하면 모듈 최상단에서 무거운 초기화·네트워크 호출을 하고 있다는
  뜻이다. `index.ts` 는 re-export 만 해야 한다(`.agent/rules/cloud-functions.md`).

> 이 저장소의 배포는 이 단계에서 **간헐적으로 실패한다**(2026-08-02 세션에서 2회). 재시도가
> 정답인 경우가 많으니, 실패 메시지를 보고 코드를 고치기 전에 위 로드 시간을 먼저 재라.

### 2.2 배포 후 필수 확인 — Cloud Run invoker

`--only functions` 계열 배포 뒤에는 callable 이 브라우저에서 CORS 에러로 죽는 실패 모드가 있다.
원인은 CORS 가 아니라 Cloud Run 의 `allUsers` / `roles/run.invoker` 바인딩 누락이다.

⚠️ **조회 시 서비스명은 전부 소문자다**(`createOrder` → `createorder`). 대소문자를 섞으면 에러가
아니라 **빈 정책(`etag: ACAB`)이 조용히 반환**돼 "바인딩 없음"으로 오독한다(2026-08-02에 실제로
오진했다 — 정상 동작 중인 함수까지 비어 보였다. **대조군이 함께 비어 보이면 쿼리를 의심할 것.**)

쿼리 실수에 영향받지 않는 검증은 인증 없이 그냥 호출해 보는 것이다(부수효과 없음 — 인증 검사에서 끊긴다):

```bash
curl -s -w "%{http_code}" -X POST \
  https://asia-northeast3-disability-integrated-care.cloudfunctions.net/<functionName> \
  -H "Content-Type: application/json" -d '{"data":{}}'
```

- **401 `UNAUTHENTICATED`**(JSON 본문) → 요청이 함수까지 닿았다 = invoker 정상
- **403**(Cloud Run 인프라) → invoker 누락. 이것이 브라우저에서 CORS 로 보이는 그 응답이다

단 이 검사로 **App Check 강제 여부는 구분되지 않는다** — 토큰이 없으면 강제와 무관하게 401 이다.
강제는 실제 브라우저 호출로만 검증된다(`handle-sentry-and-appcheck` §3.1).

## 3. Firestore Rules 배포 실패

```
firebase deploy --only firestore:rules 실패?
├── "Line X: ..." → 해당 줄 문법 에러 수정
│   ├── 세미콜론 누락
│   ├── 함수명 오타
│   └── match 경로 오류 (와일드카드 중첩 확인)
│
├── "rules file ... not found"
│   └── firebase.json의 firestore.rules 경로 확인
│
└── 인덱스 배포 실패
    └── firestore.indexes.json 문법 확인
        ├── 필드명 오타
        └── 중복 인덱스 제거
```

## 4. 배포 전 로컬 게이트 실패

`.husky` 훅은 푸시 전 마지막 로컬 게이트다 — 여기서 잡히는 것은 `ci.yml`에서도 실패해 배포(`deploy.yml`)까지 막으므로, 로컬에서 먼저 고치는 편이 빠르다.

```
pre-push (type-check + build + audit) 실패?
├── type-check 실패 → npm run type-check로 에러 위치 특정 → 수정
├── build 실패 → 위 §1 Hosting 플로우차트의 빌드 분기
├── npm run audit High 검출 → 의존성 bump 또는 예외 근거 기록
└── 훅 자체를 우회하지 않는다 (--no-verify 금지)

pre-commit (type-check + check:agent-docs + lint-staged) 실패?
├── check:agent-docs 실패 → .agent/ 문서·스킬 표와 디스크 상태 불일치 → 표 갱신
└── lint-staged 실패 → ESLint --fix 후에도 남은 에러 수정, vitest related 통과 확인
```

> `.github/workflows/*`는 dormant이므로 **GitHub Actions 실패를 진단할 상황은 발생하지 않는다.**
> Actions를 켜려는 경우의 선행 조건은 [`/deploy-gh-actions`](../../workflows/deploy-gh-actions.md) 참고.

## 5. 공통 진단 명령어

```bash
# Node.js 버전 확인
fnm use 24 && node --version

# Firebase CLI 인증 상태
firebase login:list

# 프로젝트 설정 확인
firebase projects:list
firebase use --add

# Functions 로그 확인 (배포 직후 에러)
firebase functions:log --limit 20

# 현재 배포된 규칙 확인
firebase firestore:rules:list
```

## 6. 에이전트 체크리스트

배포 실패 시:
- [ ] `--debug` 플래그를 붙여 CLI 출력으로 실패 지점을 직접 특정한다 — 사용자에게 에러 복사를 요청하지 않는다
- [ ] §0의 알려진 반복 이슈(무해 400·시크릿 overlap·`.env` 훼손)인지 먼저 대조한다
- [ ] 로컬 배포에는 deploy.yml의 안전망 3개가 없다는 점을 기억한다 (§0)
- [ ] 에러 메시지를 정확히 읽고 위 플로우차트에서 해당 경로를 따라간다
- [ ] 로컬에서 빌드/린트/타입체크가 통과하는지 먼저 확인한다
- [ ] Node.js 24 환경인지 확인한다 (`fnm use 24`)
- [ ] 최근 변경된 파일이 에러의 원인인지 `git diff`로 확인한다
- [ ] 해결 후 반드시 동일 배포 명령으로 재검증한다 (커밋·푸시만으로는 "수정함 ≠ 배포됨")
