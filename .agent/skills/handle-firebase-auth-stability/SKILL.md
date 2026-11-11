---
name: handle-firebase-auth-stability
description: Firebase 좀비 세션 방지, 403 에러 시 강제 로그아웃 금지 및 인증 상태 관리 가이드 — 토큰 갱신은 src/lib/tokenRefresh.ts 유틸을 경유한다
---

# Firebase 인증 안정성 (Auth Stability) 가이드

이 가이드는 프로젝트 내에서 발생하는 Firebase 인증 관련 무한 리다이렉트(Zombie Session) 및 권한 에러를 안정적으로 처리하기 위한 코딩 패턴을 정의합니다. [AI_RULES.md](../../../AI_RULES.md) Rule 2(안전한 인증 에러 처리)의 실행 가이드입니다.

## 핵심 원칙

1. **강제 로그아웃 금지**: `permission-denied` (403) 에러가 발생했다고 해서 클라이언트 단에서 즉시 로그아웃(`signOut()`) 시키거나 로그인 페이지로 리다이렉트하지 않습니다.
2. **명시적 에러 표시**: 권한 오류 발생 시 Toast 등 UI로 사용자에게 상황을 알리고, 사용자가 직접 새로고침이나 재로그인 액션을 취하도록 유도합니다.
3. **토큰 리프레시 재시도**: 에러 발생 시 강제 토큰 갱신을 먼저 수행합니다. 단, **`getIdToken(true)`를 직접 호출하지 말고** 아래 표준 유틸을 사용합니다.
4. **재시도를 다 써도 자동 로그아웃하지 않습니다**: `useUserSync` 의 사용자·기관 감시는 토큰 갱신 후 2회 재시도하고, 그래도 `permission-denied` 면 `useSessionRecoveryStore.request()` 로 **복구 안내(`SessionRecoveryDialog`)** 를 띄웁니다. 사용자가 **[다시 시도]**(로그아웃 없이 감시 재개, 로딩 화면으로 덮지 않음) 또는 **[다시 로그인]**(`recoverSessionByRelogin` — Firestore IndexedDB 캐시 비우기 후 로그아웃)을 고릅니다. 2026-11 이전에는 이 시점에 자동으로 캐시를 비우고 로그아웃해 작성 중 내용이 예고 없이 사라졌습니다 — 되돌리지 마세요(테스트: `useUserSync.test.ts` "재시도 소진 시 자동 로그아웃 대신 복구 안내").

## 표준 진입점: `src/lib/tokenRefresh.ts`

토큰 강제 갱신의 **유일한 공식 경로**입니다. `src/` 전체에서 `getIdToken(true)` 호출 지점은 이 파일뿐이며, 새 코드도 이 유틸을 import해야 합니다 (직접 호출하면 네트워크 오류 재시도·중복 호출 방지를 우회하게 됨).

```typescript
import { refreshToken, refreshTokenSilently } from '../lib/tokenRefresh';
```

| 함수 | 시그니처 | 동작 |
|------|---------|------|
| `refreshToken` | `(user: User, maxRetries = 3) => Promise<void>` | 강제 갱신. 네트워크 에러(`auth/network-request-failed` 등)만 지수 백오프로 재시도(1s → 2s → 4s, 최대 5s). 비네트워크 에러(`auth/user-disabled` 등)는 즉시 전파. 진행 중인 갱신이 있으면 그 Promise를 재사용(중복 호출 방지). |
| `refreshTokenSilently` | `(user: User) => Promise<void>` | `refreshToken`을 감싸되 실패를 `console.warn`으로만 남기고 삼킴. 초기 로드·Claims 변경 감지 후 "최선 노력" 갱신 등 fire-and-forget 용도. |

실제 사용처 (패턴 참고용):

- `src/hooks/auth/useUserSync.ts` — 인증 상태 동기화 중 permission 에러 시 갱신 후 재시도
- `src/hooks/auth/useVisibilityTokenRefresh.ts` — 탭 재활성화 시 조용한 갱신
- `src/hooks/useAdminDashboardData.ts` — 데이터 로드 실패 시 갱신 후 재시도
- `src/components/auth/InviteCodePage.tsx` — 초대코드 처리 후 Claims 반영 갱신

### 기본 사용 패턴

```typescript
import { auth } from '../lib/firebase';
import { refreshToken } from '../lib/tokenRefresh';

// 갱신 실패 여부에 따라 분기해야 할 때
if (auth.currentUser) {
    try {
        await refreshToken(auth.currentUser);
        // 갱신 성공 → 실패했던 요청을 다시 시도
    } catch {
        // 갱신마저 실패 → 사용자에게 재로그인 액션 안내 (자동 signOut 금지)
    }
}
```

## 에러 핸들러 훅을 새로 만들 때의 패턴 (예시)

> ⚠️ 아래 `useHandleAuthError`는 **현재 코드베이스에 존재하지 않는 예시 코드**입니다.
> 권한 에러를 공통 처리하는 훅이 필요해지면 이렇게 `tokenRefresh` 유틸을 **감싸서** 만듭니다 —
> `getIdToken(true)`를 다시 구현하는 평행 경로를 만들지 마세요.

```typescript
import { auth } from '../lib/firebase';
import { refreshToken } from '../lib/tokenRefresh';
import { useToast } from './useToast';

export const useHandleAuthError = () => {
  const { showToast } = useToast();

  return async (error: unknown) => {
    const err = error as { code?: string; message?: string };
    const isPermissionDenied =
      err?.code === 'permission-denied' ||
      err?.message?.includes('Missing or insufficient permissions');

    if (!isPermissionDenied) {
      showToast('오류가 발생했습니다.', 'error');
      return;
    }

    console.error('Permission denied error detected:', error);

    if (auth.currentUser) {
      try {
        await refreshToken(auth.currentUser); // 표준 유틸 — 재시도·중복 방지 내장
        showToast('인증 정보가 갱신되었습니다. 다시 시도해 주세요.', 'info');
      } catch (tokenError) {
        console.error('토큰 갱신 실패:', tokenError);
        showToast('세션이 만료되었습니다. 다시 로그인해 주세요.', 'error');
      }
    } else {
      showToast('로그인이 필요한 서비스입니다.', 'info');
    }
  };
};
```

### onSnapshot 에러 콜백에 연결하기

```typescript
// ⛔ 잘못된 패턴 — useEffect 내부에서 훅 직접 호출 (React Hook 규칙 위반)
// useEffect(() => {
//   const handleError = useHandleAuthError();  // ❌ 훅 안에서 훅 호출 불가
// }, []);

// ✅ 올바른 패턴 — 컴포넌트 레벨에서 훅을 먼저 생성한 후 useEffect 안에서 사용
function ActivityList({ orgId }: { orgId: string }) {
  const handleError = useHandleAuthError(); // 컴포넌트 레벨에서 호출

  useEffect(() => {
    const q = query(/* ... */);
    const unsubscribe = onSnapshot(q,
      (snapshot) => {
        // 데이터 처리 로직...
      },
      (error) => {
        // 임의 리다이렉트를 지양하고 에러 핸들러에 위임
        handleError(error);
      }
    );
    return () => unsubscribe();
  }, [orgId, handleError]); // handleError를 의존성 배열에 포함
}
```

### 재시도 타이머는 cleanup 이후에 등록될 수 있다

권한 에러 재시도는 보통 `refreshToken()` 을 먼저 기다린 뒤 타이머를 잡는다. 그 대기 중에 언마운트/로그아웃이
끼면 **cleanup 이 먼저 끝난 다음에** 타이머가 등록돼, 정리 대상 목록(`clearTimeout` 대상)에서 빠진다.
그 좀비 타이머는 만료되며 옛 사용자로 재구독해 권한 에러를 무한 반복시킨다 — `useUserSync` 가 이 실패를
겪었고 방어를 갖고 있다.

```typescript
let cancelled = false;
const retryTimers = new Set<ReturnType<typeof setTimeout>>();

const scheduleRetry = (fn: () => void, ms: number) => {
    // ① 등록 시점에도 확인한다 — .then() 안에서 호출되므로 cleanup 이 이미 끝났을 수 있다
    if (cancelled) return;
    const timer = setTimeout(() => {
        retryTimers.delete(timer);
        if (!cancelled) fn();   // ② 만료 시점에도 확인한다
    }, ms);
    retryTimers.add(timer);
};

return () => {
    cancelled = true;
    retryTimers.forEach(clearTimeout);
    retryTimers.clear();
    // unsubscribe...
};
```

**두 지점을 모두 확인해야 한다.** ②만 있으면 타이머가 no-op 으로 끝나긴 하지만 컴포넌트보다 오래 살아남고,
정리됐다고 집계되지도 않는다. 검증은 `setTimeout` 을 spy 해 재시도 지연(예: 1000ms)으로 식별한다
(`src/__tests__/hooks/useUserSync.test.ts` — "언마운트가 토큰 갱신 도중에 끼어도…").

## 에이전트 지침

- 데이터 패칭 코드를 작성하거나 수정할 때, **절대 에러 블록 내에서 `window.location.href = '/login'` 등 강제 이동 로직을 삽입하지 마세요.**
- 인증 및 권한 에러는 상태(state)로 관리하여 컴포넌트가 적절한 Fallback UI를 렌더링하도록 작성하세요.
- 토큰 갱신 코드를 새로 작성해야 한다면 먼저 `src/lib/tokenRefresh.ts`를 읽고 그 유틸을 사용하세요. `getIdToken(true)` 직접 호출을 추가하는 diff는 잘못된 것입니다.
