---
name: handle-sentry-and-appcheck
description: Firebase App Check 500 에러 및 Facebook WebView 등에서 발생하는 노이즈 로그를 Sentry에서 필터링하는 전역 패턴 가이드
---

# Sentry 및 Firebase App Check 노이즈 필터링 스킬

최근 Sentry 대시보드에 중요하지 않은 인프라성 에러(App Check 500 토큰 발급 에러)나 특정 브라우저(Facebook WebView) 호환성 에러가 다량 발생하여 노이즈를 유발하는 문제를 해결하기 위한 패턴 가이드입니다.

## 1. Firebase App Check 방어 로직 (초기화)

App Check는 종종 로컬 환경 또는 특정 앱 환경에서 일시적인 500 에러를 발생시킬 수 있습니다. 이를 애플리케이션 크래시로 이어지지 않게 하고 Sentry 로깅도 최소화해야 합니다.

### 권장 패턴 (`src/lib/firebase.ts`)

```typescript
import { initializeAppCheck, ReCaptchaEnterpriseProvider } from 'firebase/app-check';

let appCheck: ReturnType<typeof initializeAppCheck> | null = null;

try {
  // App Check 초기화 시도
  if (import.meta.env.PROD) {
    appCheck = initializeAppCheck(app, {
      provider: new ReCaptchaEnterpriseProvider('YOUR_RECAPTCHA_SITE_KEY'),
      isTokenAutoRefreshEnabled: true
    });
  }
} catch (error) {
  // 500 에러 등 실패 시 Sentry 로깅 제외 및 우회 로직
  console.warn('[Firebase App Check] 초기화 실패. 일시적 네트워크 또는 환경 문제일 수 있습니다.', error);
  // 이 에러는 Sentry로 보내지 않습니다 (혹은 매우 낮은 빈도로 샘플링)
}
```

## 2. Sentry `beforeSend` 필터링 (노이즈 차단)

사용자가 통제할 수 없는 인앱 브라우저나 브라우저 플러그인에 의한 에러는 Sentry에서 원천 차단합니다.

### 권장 패턴 (`src/lib/sentry.ts` 또는 초기화 부분)

import * as Sentry from '@sentry/react';

Sentry.init({
  dsn: "YOUR_SENTRY_DSN",
  integrations: [...],
  
  beforeSend(event, hint) {
    const error = hint.originalException;
    const errorMessage = typeof error === 'string' ? error : (error as Error)?.message || '';

    // 1. App Check 500 에러 및 Unenforced 모드 경고 필터링
    // 현재 App Check가 모니터링(Unenforced) 모드이므로 토큰 에러가 발생해도 실제 접근은 차단되지 않음
    if (
      errorMessage.includes('AppCheck') && 
      (errorMessage.includes('500') || errorMessage.includes('403') || errorMessage.includes('permission-denied'))
    ) {
      return null; // 이벤트 드랍
    }

    // 2. Facebook WebView 등 인앱 브라우저 특유의 알 수 없는 에러 무시
    // 예: mce-autosize-textarea 등 브라우저 확장이 주입한 스크립트 충돌
    if (errorMessage.includes('mce-autosize-textarea') || errorMessage.includes('fb_xd_fragment')) {
      return null; 
    }

    // 3. 브라우저 확장 프로그램 오류 무시
    if (errorMessage.includes('chrome-extension://')) {
      return null;
    }

    return event;
  },
});
```

## 3. 체크리스트

1. [ ] Firebase App Check 초기화 구간에 `try-catch`가 안전하게 감싸져 있는가?
2. [ ] `beforeSend`에서 불필요한 노이즈 문구(에러 메시지 패턴)를 `return null` 처리했는가?
3. [ ] 중요 에러(사용자 동작 실패, DB 기록 실패)는 여전히 Sentry로 정상 수집되고 있는가?

## 4. 모니터링
위 로직을 적용한 후 Sentry 대시보드의 'Issues'에서 노이즈 비율이 현저히 떨어지는지 모니터링해야 합니다.
