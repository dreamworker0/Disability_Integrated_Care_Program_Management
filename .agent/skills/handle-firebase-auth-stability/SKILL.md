---
name: handle-firebase-auth-stability
description: Firebase 좀비 세션 방지, 403 에러 시 강제 로그아웃 금지 및 인증 상태 관리 가이드
---

# Firebase 인증 안정성 (Auth Stability) 가이드

이 가이드는 프로젝트 내에서 발생하는 Firebase 인증 관련 무한 리다이렉트(Zombie Session) 및 App Check 에러를 안정적으로 처리하기 위한 코딩 패턴을 정의합니다.

## 핵심 원칙

1. **강제 로그아웃 금지**: `permission-denied` (403) 에러가 발생했다고 해서 클라이언트 단에서 즉시 로그아웃(`signOut()`) 시키거나 로그인 페이지로 리다이렉트하지 않습니다.
2. **명시적 에러 표시**: 권한 오류 발생 시 Toast나 Alert 등 UI로 사용자에게 상황을 알리고, 사용자가 직접 새로고침이나 재로그인 액션을 취하도록 유도합니다.
3. **토큰 리프레시 재시도**: 에러 발생 시 Firebase Auth의 `getIdToken(true)`를 호출하여 강제로 토큰을 갱신하는 로직을 먼저 수행합니다.

## 구현 패턴

### 1. 전역 Auth 에러 핸들러

API 요청이나 Firestore 구독 중 발생하는 권한 에러를 처리하는 패턴입니다.

```typescript
import { auth } from '@/firebaseConfig';

export const handleAuthError = async (error: any) => {
  if (error.code === 'permission-denied' || error.message.includes('Missing or insufficient permissions')) {
    // 1. 에러를 콘솔과 Sentry에 기록
    console.error('Permission denied error detected:', error);
    
    // 2. 현재 로그인된 사용자가 있다면 토큰 강제 갱신 시도
    if (auth.currentUser) {
      try {
        await auth.currentUser.getIdToken(true);
        console.log('Successfully refreshed Auth token.');
        // UI에 잠시 후 다시 시도해달라는 메시지 표시 (Toast 활용)
        toast.warning('인증 정보가 갱신되었습니다. 다시 시도해 주세요.');
      } catch (tokenError) {
        // 토큰 갱신마저 실패한 경우, 네트워크 에러이거나 실제 세션 만료임
        console.error('Failed to refresh token:', tokenError);
        toast.error('세션이 만료되었습니다. 다시 로그인해 주세요.');
        // 여기서만 필요한 경우 명시적으로 로그아웃 처리 고려
      }
    } else {
      // 비로그인 상태에서의 에러는 정상적인 접근 차단이므로 로그인 페이지 유도
      toast.info('로그인이 필요한 서비스입니다.');
    }
  } else {
    // 그 외 일반 에러 처리
    toast.error('오류가 발생했습니다.');
  }
};
```

### 2. Firestore Hooks에서의 에러 바인딩

```typescript
// useFirestoreQuery.ts 등 데이터 패칭 훅의 예시
useEffect(() => {
  const unsubscribe = onSnapshot(query, (snapshot) => {
    // 데이터 처리 로직...
  }, (error) => {
    // 임의 리다이렉트를 지양하고 에러 핸들러에 위임
    handleAuthError(error);
  });
  
  return () => unsubscribe();
}, []);
```

## 에이전트 지침
- 데이터 패칭 코드를 작성하거나 수정할 때, **절대 에러 블록 내에서 `window.location.href = '/login'` 등 강제 이동 로직을 삽입하지 마세요.**
- 인증 및 권한 에러는 상태(state)로 관리하여 컴포넌트가 적절한 Fallback UI를 렌더링하도록 작성하세요.
