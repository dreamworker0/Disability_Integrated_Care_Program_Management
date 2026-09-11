---
name: handle-sentry-and-appcheck
description: Sentry 3파일 지연 로딩 구조(sentry.ts·sentryApi.ts·sentryLazy.ts)와 App Check 프로바이더 구성 설명. 에러 리포팅 추가, 노이즈 필터(ignoreErrors/beforeSend) 수정, App Check 관련 작업 시 참고
---

# Sentry & Firebase App Check 구현 가이드

Sentry 에러 리포팅과 Firebase App Check는 **이미 구현되어 있다**. 이 스킬은 그 구현이 어디에 어떻게 있는지, 그리고 무엇을 어디서 고쳐야 하는지를 설명한다. 새로 구현하거나 예시 코드를 복붙해 평행 구현을 만들지 말 것.

---

## 1. Sentry — 3파일 지연 로딩 구조 (2026-07-02, 트리셰이킹 유지)

`@sentry/react`를 정적 import하면 경량 진입점(lightEntry)까지 ~47KB(gzip) SDK 청크가 끌려 들어가고, `import('@sentry/react')`를 직접 쓰면 네임스페이스 전체가 포함되어 트리셰이킹이 사라진다(청크 47KB→150KB gz). 그래서 세 파일로 분리되어 있다:

| 파일 | 역할 |
|------|------|
| `src/lib/sentryLazy.ts` | `withSentry(fn)` 파사드. `sentryApi`를 **동적 import**해 콜백에 넘긴다. SDK 로드 실패 시 리포팅만 조용히 생략. |
| `src/lib/sentryApi.ts` | **`@sentry/react`를 import하는 유일한 파일.** 앱이 실제 쓰는 심볼만 재수출(`init`, `captureException`, `captureMessage`, `setUser`, `setTag`, `setMeasurement`, `browserTracingIntegration`). |
| `src/lib/sentry.ts` | `initSentry()`(DSN·`ignoreErrors`·`denyUrls`·`beforeSend`·Web Vitals), `setSentryUser()`, `captureError()`. 앱 경로는 `src/appEntry.tsx`가 부팅 직후 `initSentry`를 호출. |

### 절대 규칙

- **`@sentry/react`를 `sentryApi.ts` 밖에서 import(정적/동적 모두)하지 않는다.**
- 새 Sentry 심볼이 필요하면 → `sentryApi.ts`의 재수출 목록에 추가한 뒤 `withSentry(Sentry => Sentry.심볼(...))`로 사용한다.
- 스킬/문서의 `Sentry.init({...})` 정적 예시를 그대로 넣으면 이 구조가 깨진다. init 설정 변경은 `sentry.ts`의 기존 `initSentry` 내부를 수정한다.

### 앱 코드에서 에러를 보고하는 방법 (우선순위 순)

1. **`logger.error(msg, err)`** (`src/lib/logger.ts`) — 표준 경로. 콘솔 출력 + `withSentry`로 `captureException`(Error 객체가 있으면) 또는 `captureMessage`. `logger.warn`은 warning 레벨 메시지, `logger.info`는 콘솔만.
2. **`captureError(error, context)`** (`src/lib/sentry.ts`) — 콘솔 + 컨텍스트 포함 단일 보고 + 사용자 토스트까지 한 번에. ⚠️ `logger.error`와 함께 쓰면 같은 에러가 **2건 중복 보고**된다 — 하나만 쓴다.
3. **`withSentry(Sentry => ...)`** (`src/lib/sentryLazy.ts`) — 태그·측정치 등 저수준 접근이 필요할 때만.

---

## 2. 노이즈 필터링 — 어디를 고치나

노이즈(인앱 브라우저·브라우저 확장·인프라성 에러) 필터는 이미 광범위하게 구현되어 있다. 새 노이즈 패턴을 억제하려면:

1. **`src/lib/sentry.ts`의 `ignoreErrors` 배열** — 1차 수단. 에러 메시지 문자열/정규식 매칭. 이미 App Check·reCAPTCHA, Facebook WebView, iOS IndexedDB, SW 업데이트 경합, ChunkLoadError 등 수십 개 패턴이 각각 사유 주석과 함께 등록되어 있다. **새 항목도 반드시 "왜 앱 버그가 아닌지" 주석을 단다.**
2. **`sentry.ts`의 `beforeSend`** — 메시지 매칭으로 부족할 때. 현재: DEV 환경 전량 차단, **Firestore 전송 계층 에러를 `code`로 드랍(§2.1)**, 스택프레임이 `firebase-*` 번들/`recaptcha`에서 발생한 에러 드랍, DOM `removeChild`류 NotFoundError 드랍.
3. **`sentry.ts`의 `denyUrls`** — 브라우저 확장(`chrome-extension://` 등) 출처 차단.
4. **`src/lib/firebase.ts`의 전역 `error`/`unhandledrejection` 핸들러** — Sentry 도달 전 억제 계층. Firestore persistence/IndexedDB 노이즈 억제(+ 캐시 손상 자동 복구), `permission-denied` 중복 보고 억제, reCAPTCHA 타임아웃 억제.

주의: 중요 에러(사용자 동작 실패, DB 기록 실패)까지 삼키는 과잉 패턴을 넣지 않는다. 패턴은 가능한 한 좁게.

### 2.1 ⚠️ FirebaseError 는 메시지·스택으로 못 거른다 — `code` 로만 판별한다

`ignoreErrors`(문자열 매칭)와 `beforeSend`의 스택프레임 필터는 **FirebaseError 에 대해 둘 다 동작하지 않는다.**
2026-09-11 프로덕션 이슈(`FirebaseError: Connection failed.` @ `/admin/activity-records`)로 확인된 사실:

1. **message 에 code 가 들어가지 않는다.** Firestore 전송 실패는
   `FirestoreError(code='unavailable', message='Connection failed.')` 이다.
   `ignoreErrors` 는 `message` 와 `` `${type}: ${message}` `` 만 보므로,
   한때 등록돼 있던 `/FirebaseError.*unavailable/` 는 **단 한 번도 매칭된 적이 없었다.**
2. **stack 프레임이 0개다.** `FirebaseError` 생성자가
   `Error.captureStackTrace(this, ErrorFactory.prototype.create)` 를 호출하는데 `create` 가
   실제 호출 스택에 없어 V8 이 **모든 프레임을 제거**한다. stack 은 헤더 한 줄뿐이라
   `beforeSend` 의 `filename.includes('/firebase-')` 필터에도 절대 걸리지 않는다.
   (그 필터가 잡는 건 SDK 안에서 터진 *일반* 예외 — TypeError 등 — 이다.)

→ 그래서 판별은 **원본 예외의 `code`** 로 한다. `beforeSend(event, hint)` 의
`hint.originalException` 이 `captureException` 에 넘긴 에러 객체다
(`@sentry/core` 의 `Scope.captureException` 이 항상 채운다).

```ts
// src/lib/sentry.ts — beforeSend
if (isFirebaseTransportError(hint?.originalException)) return null;
```

판별 함수와 근거는 **`src/lib/transientError.ts`** 한 곳에 모여 있다.
`isFirebaseTransportError` 가 억제하는 코드는 전송 계층 3종뿐이다 —
`unavailable`·`deadline-exceeded`·`cancelled`. `resource-exhausted`(할당량 초과)와
`aborted`(트랜잭션 경합)는 **일부러 제외**했다: 재시도 대상이긴 해도 진짜 신호라 Sentry 에서 보여야 한다.

이 전제는 `src/__tests__/lib/transientError.test.ts` 의 "FirebaseError 의 실제 모양" describe 가
회귀로 고정한다. 거기가 깨지면 필터 설계를 다시 검토해야 한다.

**재도입 금지**: `ignoreErrors` 에 `/FirebaseError.*unavailable/` 류의 code 기반 정규식을 다시 넣지 말 것.
동작하지 않으면서 "이미 걸러진다"는 착각만 만든다.

---

## 3. Firebase App Check — 실제 구성 (`src/lib/firebase.ts`)

문서·예시에 흔한 `ReCaptchaEnterpriseProvider`가 **아니다**. 실제 구성:

- **PROD**: `ReCaptchaV3Provider(VITE_RECAPTCHA_V3_SITE_KEY)`. 키 미설정 시 경고만 남기고 App Check 비활성.
- **DEV**: 항상 reject하는 `CustomProvider` — 디버그 토큰 모드에서는 SDK가 provider 대신 디버그 토큰을 교환하는데, `ReCaptchaV3Provider`는 그래도 invisible reCAPTCHA 위젯을 로드해 'reCAPTCHA Timeout' 콘솔 에러를 계속 뱉기 때문.
- **디버그 토큰**: `initializeApp` **이전에** `self.FIREBASE_APPCHECK_DEBUG_TOKEN` 설정 (`VITE_APPCHECK_DEBUG_TOKEN` 있으면 그 UUID, 없으면 `true`로 SDK 자동 생성).
- **에뮬레이터 모드**(`VITE_USE_EMULATORS === 'true'`): App Check 초기화 자체를 건너뛴다.
- **동기 초기화 필수**: App Check를 지연 로딩하면 Firestore WebChannel이 프로바이더를 영원히 기다려 무한 로딩이 발생한다. 초기화 위치를 옮기지 말 것.
- 초기화는 `try-catch`로 감싸져 있어 실패해도 앱은 뜬다 (`console.warn`만).

### 3.1 서버 쪽 — 모든 callable 은 `enforceAppCheck: true` 다 (불변식)

앱 등록(reCAPTCHA v3)과 **함수별 강제는 별개**다. 등록만 해두면 토큰은 발급되지만
`enforceAppCheck` 를 켜지 않은 함수는 토큰 없는 호출도 받는다. 2026-08-02 기준
**callable 19개 전부 `enforceAppCheck: true`** 이며, 이것을 불변식으로 유지한다.

검증은 `api/` 만 보면 안 된다 — callable 은 `caching/`·`utils/` 에도 있다:

```bash
grep -rn "onCall(" functions/src --include=*.ts | grep -v __tests__ | wc -l   # 19
grep -rn "enforceAppCheck: true" functions/src --include=*.ts | wc -l         # 19 여야 한다
```

- `onCall` 옵션에서 **생략하면 기본값이 `false`** 다. 새 callable 을 추가할 때 반드시 명시한다.
  이 실수가 실제로 4건 있었다 — `sendRejectionAlimtalk`(2026-08-02 수정), 그리고
  `api/` 밖에 있어 처음 점검에서 누락됐던 `refreshDashboardStats`·`sendApprovalEmail`·
  `sendManualApprovalAlimtalk`(같은 날 수정). **세 함수 모두 브라우저에서 `httpsCallable` 로만
  호출되고 서버 간 호출은 없어** 강제해도 깨지는 경로가 없음을 확인한 뒤 켰다.
- 결제 두 함수(`createOrder`·`confirmPayment`)는 `false` 를 **명시적으로** 적고 있었다.
  이력을 확인한 결과 사유가 없었다: 최초 구현 커밋(`5f1384f`)에 주석 없이 들어왔고,
  "DEV 가 CustomProvider" 라는 제약은 이미 강제 중인 나머지 함수에도 동일하게 적용되므로
  결제만 끈 이유가 될 수 없었다. 운영 `orders`·`payments` 도 0건이었다 → 2026-08-02 에 켰다.
- **강제를 켜고 나면 실제 브라우저·실제 토큰으로만 검증된다.** Admin SDK 로 토큰을 만들어
  확인하려 들지 말 것(서비스 계정 권한 문제로 막히고, 프로덕션 IAM 을 건드리게 된다).
  Cloud Logging 의 호출 로그에서 `"verifications":{"auth":"VALID","app":"VALID"}` 를 본다.
- 운영에서 실제로 쓰이는 기능인지 먼저 볼 때는 `npm run db-count` (집계 쿼리 — 본문 미조회).

---

## 4. 체크리스트 (수정 작업 시)

1. [ ] `@sentry/react` import가 `sentryApi.ts` 이외 파일에 추가되지 않았는가? (`grep -rn "@sentry/react" src/`로 확인)
2. [ ] 새 노이즈 필터에 "왜 앱 버그가 아닌지" 주석을 달았는가?
2-1. [ ] Firebase 에러를 거르려 한다면 message/스택이 아니라 `code` 로 판별했는가? (§2.1)
3. [ ] `logger.error`와 `captureError`를 같은 에러에 중복 사용하지 않았는가?
4. [ ] App Check 초기화 코드(위치·프로바이더 분기)를 건드렸다면 Firestore 무한 로딩 회귀를 실기기/에뮬레이터로 확인했는가?
4-1. [ ] 새 callable 에 `enforceAppCheck: true` 를 **명시**했는가? (생략하면 기본값 `false` — §3.1)
5. [ ] 필터 적용 후 Sentry Issues에서 노이즈 감소를 확인하되, 실제 버그 리포트가 사라지지 않았는지도 확인했는가?
