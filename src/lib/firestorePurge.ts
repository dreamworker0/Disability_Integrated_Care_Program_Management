/**
 * 로그아웃 때 Firestore SDK 자체의 오프라인 캐시(IndexedDB)를 비우고 페이지를 새로 연다.
 *
 * 앱의 다른 캐시(메모리 캐시·월 델타 캐시·SW 캐시)는 sessionCleanup 이 비우지만, 이용자 기록을 가장 많이
 * 담는 Firestore 영속 캐시(persistentLocalCache, 최대 25MB)는 남아 있었다 — 기관 공용 PC·태블릿에서
 * 다음 사용자가 브라우저 저장소로 이전 사용자의 이용자 정보를 볼 수 있었다(2026-11 P1 후속, 사용자 결정).
 *
 * Firestore 는 인스턴스가 **완전히 종료된 뒤에만** 영속 캐시를 지울 수 있다(`terminate` → `clearIndexedDbPersistence`).
 * 종료된 인스턴스는 이 페이지에서 다시 쓸 수 없으므로 항상 새로고침으로 끝낸다.
 *
 * 한계: 같은 브라우저의 **다른 탭**이 앱을 열어 두고 있으면 그 탭의 인스턴스가 캐시를 쥐고 있어 지우기가
 * 실패한다(failed-precondition). 그때도 로그아웃·새로고침은 계속하고 경고만 남긴다.
 */
import { terminate, clearIndexedDbPersistence } from 'firebase/firestore';
import { db } from './firebase';
import { logger } from './logger';

/** 로그아웃 뒤 다시 열 경로 — 미인증 사용자를 보내는 곳(AuthGuard)과 같다. */
export const AFTER_LOGOUT_PATH = '/login';

/**
 * Firestore 를 종료하고 영속 캐시를 지운다. 지웠으면 true.
 * 어떤 단계가 실패해도 던지지 않는다(로그아웃 흐름을 막지 않는다).
 */
export async function purgeFirestoreOfflineCache(): Promise<boolean> {
    try {
        await terminate(db);
    } catch (err) {
        logger.warn('[Firestore] 종료 실패 — 오프라인 캐시를 지우지 못했다:', err);
        return false;
    }
    try {
        await clearIndexedDbPersistence(db);
        return true;
    } catch (err) {
        // 다른 탭이 열려 있으면 failed-precondition — 그 탭을 닫으면 다음 로그아웃에서 지워진다
        logger.warn('[Firestore] 오프라인 캐시 삭제 실패(다른 탭이 열려 있을 수 있음):', err);
        return false;
    }
}

/**
 * 캐시를 지우고 로그인 화면으로 새로 연다. `navigate` 는 테스트용 주입점.
 */
export async function purgeFirestoreAndReload(
    navigate: (url: string) => void = (url) => window.location.replace(url),
): Promise<void> {
    await purgeFirestoreOfflineCache();
    navigate(AFTER_LOGOUT_PATH);
}
