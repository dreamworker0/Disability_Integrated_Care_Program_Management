import { signInWithPopup, signOut, getRedirectResult } from 'firebase/auth';
import type { AuthError } from 'firebase/auth';
import { auth, googleProvider } from './firebase';
import { logger } from './logger';
import { isNativeApp } from './env';

/**
 * Google 로그인.
 * 
 * - 환경에 관계없이 signInWithPopup 사용.
 * - signInWithRedirect는 브라우저 보안 정책(서드파티 쿠키 차단)으로 인해
 *   로그인 창이 뜨지 않고 튕기는 현상이 있어 팝업 방식으로 통일합니다.
 * - firebase.json 및 vite.config.ts에 COOP: same-origin-allow-popups 설정을 추가하여 팝업 차단을 해결합니다.
 */
export const signInWithGoogle = async () => {
    try {
        if (isNativeApp()) {
            console.info('[Auth] Google 로그인 - Native Capacitor 시도');
            const { FirebaseAuthentication } = await import('@capacitor-firebase/authentication');
            const result = await FirebaseAuthentication.signInWithGoogle();
            return result.user;
        } else {
            console.info('[Auth] Google 로그인 - signInWithPopup 시도');
            await signInWithPopup(auth, googleProvider);
        }
    } catch (error) {
        const authErr = error as AuthError;
        logger.error('Google 로그인 실패:', authErr?.code, authErr?.message, error);
        
        throw error;
    }
};

/**
 * Redirect 로그인 복귀 시 결과 처리.
 * onAuthStateChanged가 자동으로 user를 감지하므로,
 * 이 함수는 에러 처리 목적으로만 호출한다.
 */
export const handleRedirectResult = async () => {
    try {
        const result = await getRedirectResult(auth);
        return result?.user ?? null;
    } catch (error) {
        // redirect 인증을 사용하지 않은 환경에서 getRedirectResult 호출 시
        // Firebase 내부에서 발생하는 정상적인 assertion — 무시해도 안전
        const errMsg = (error as Error)?.message;
        if (errMsg?.includes('Pending promise was never set')) {
            return null;
        }
        const authErr = error as AuthError;
        logger.error('Redirect 로그인 결과 처리 실패:', authErr.code, authErr.message);
        throw error;
    }
};

export const logout = async () => {
    try {
        if (isNativeApp()) {
            console.info('[Auth] 로그아웃 - Native Capacitor 시도');
            const { FirebaseAuthentication } = await import('@capacitor-firebase/authentication');
            await FirebaseAuthentication.signOut();
        } else {
            await signOut(auth);
        }
    } catch (error) {
        logger.error('로그아웃 실패:', error);

        throw error;
    }
    // 로그아웃이 성공한 뒤에만 비운다(실패하면 아직 로그인 상태다). 동적 import 로 로그인 화면 번들을
    // 키우지 않는다. 세션 해제 감지(useUserSync)에서도 같은 정리를 한다 — 여러 번 불려도 안전하다.
    try {
        const { clearSessionCaches } = await import('./sessionCleanup');
        await clearSessionCaches();
    } catch (error) {
        // 청크 로드 실패 등 — 로그아웃 자체는 끝났으므로 호출부에 실패로 알리지 않는다
        logger.warn('로그아웃 후 캐시 정리 실패:', error);
    }
    // 마지막으로 Firestore 자체의 오프라인 캐시(IndexedDB — 이용자 기록이 가장 많이 남는 곳)를 지우고
    // 로그인 화면으로 새로 연다. Firestore 를 종료해야만 지울 수 있어 이 페이지는 다시 쓸 수 없다(→ firestorePurge).
    // 공용 PC 에서 다음 사용자에게 이전 사용자의 이용자 정보가 남지 않게 하기 위함이다.
    try {
        const { purgeFirestoreAndReload } = await import('./firestorePurge');
        await purgeFirestoreAndReload();
    } catch (error) {
        // 청크 로드 실패 등 — 그래도 새로 열어 종료됐을 수 있는 Firestore 를 쓰지 않게 한다
        logger.warn('로그아웃 후 Firestore 캐시 정리 실패:', error);
        window.location.replace('/login');
    }
};
