---
name: handle-sentry-and-appcheck
description: Firebase App Check 500 에러 및 Facebook WebView 등에서 발생하는 노이즈 로그를 Sentry에서 필터링하는 전역 패턴 가이드
---

# Sentry 및 Firebase App Check 노이즈 필터링 스킬

프로덕션 환경에서 발생하는 인프라성 에러(App Check 토큰, 인앱 브라우저 호환성, 브라우저 확장 충돌 등)가 Sentry 이슈를 오염시키는 것을 방지하기 위한 3중 필터 패턴 가이드.

## 1. Firebase App Check 방어 로직

### 프로덕션 (reCAPTCHA v3)

```typescript
import { initializeAppCheck, ReCaptchaV3Provider } from 'firebase/app-check';

if (import.meta.env.PROD) {
    initializeAppCheck(app, {
        provider: new ReCaptchaV3Provider(import.meta.env.VITE_RECAPTCHA_SITE_KEY),
        isTokenAutoRefreshEnabled: true
    });
}
```

### 개발 환경 (빈 CustomProvider 우회)

DEV 모드에서는 reCAPTCHA 위젯 생성 오류를 방지하기 위해 빈 `CustomProvider`로 우회한다:

```typescript
import { initializeAppCheck, CustomProvider } from 'firebase/app-check';

if (import.meta.env.DEV) {
    initializeAppCheck(app, {
        provider: new CustomProvider({
            getToken: async () => ({ token: 'dev-token', expireTimeMillis: Date.now() + 3600000 })
        })
    });
}
```

## 2. Sentry 3중 필터 아키텍처

현재 `src/lib/sentry.ts`에서 **50+ 패턴**을 필터링한다. 구조:

```
Sentry.init({
    ignoreErrors: [...],     // ① 메시지 매칭으로 즉시 드랍
    denyUrls: [...],         // ② 외부 스크립트 URL 차단
    beforeSend(event, hint) { // ③ 세밀한 조건부 필터
        ...
        return event;  // 또는 null (드랍)
    }
})
```

### ① ignoreErrors (메시지 패턴)

```typescript
ignoreErrors: [
    // Firebase / App Check
    /AppCheck/i,
    /FirebaseError/i,
    /Missing or insufficient permissions/,
    /permission-denied/,
    // 네트워크
    /Failed to fetch/i,
    /Load failed/,
    /NetworkError/,
    /AbortError/,
    /net::ERR_/,
    // 브라우저 확장/인앱 브라우저
    /chrome-extension/,
    /moz-extension/,
    /fb_xd_fragment/,
    /ResizeObserver loop/,
    // 서비스워커
    /workbox/i,
    /service.worker/i,
    // Zod (jitless 모드 관련)
    /Content Security Policy/,
    // ... 기타 50+ 패턴
]
```

### ② denyUrls (외부 스크립트)

```typescript
denyUrls: [
    /extensions\//i,
    /^chrome:\/\//i,
    /^chrome-extension:\/\//i,
    /^moz-extension:\/\//i,
]
```

### ③ beforeSend (조건부 필터)

```typescript
beforeSend(event, hint) {
    const error = hint.originalException;
    const msg = typeof error === 'string' ? error : (error as Error)?.message || '';

    // App Check 토큰 에러 (500/403)
    if (msg.includes('AppCheck') && /500|403|permission/.test(msg)) return null;

    // 인앱 브라우저 호환성
    if (/mce-autosize|fb_xd_fragment/.test(msg)) return null;

    // Firestore 일시적 연결 에러 (오프라인 → 온라인 복구 시)
    if (msg.includes('Failed to get document because the client is offline')) return null;

    return event;
}
```

## 3. 새 필터 추가 시 체크리스트

1. Sentry 대시보드에서 반복되는 노이즈 이슈의 **에러 메시지 패턴**을 확인
2. `src/lib/sentry.ts`의 적절한 레이어에 추가:
   - 메시지만으로 판단 가능 → `ignoreErrors`
   - 외부 URL 출처 → `denyUrls`
   - 조건 분기 필요 → `beforeSend`
3. **중요 에러가 실수로 필터링되지 않는지** 확인 (사용자 동작 실패, DB 기록 실패 등)
4. 적용 후 1~2일간 Sentry Issues 탭에서 노이즈 감소 모니터링

## 4. 주의사항

- `ignoreErrors`에 너무 넓은 정규식을 넣으면 중요 에러까지 누락될 수 있음
- 새 Firebase SDK 업데이트 시 에러 메시지 포맷이 바뀔 수 있으므로 정기 점검 필요
- Sentry 트레이싱(`browserTracingIntegration`) + Web Vitals(CLS/FCP/LCP/TTFB/INP) 수집은 필터링 대상이 아님
