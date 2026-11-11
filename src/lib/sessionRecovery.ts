/**
 * 세션 복구 — 사용자가 SessionRecoveryDialog 에서 [다시 로그인]을 눌렀을 때만 실행한다.
 *
 * 권한 오류가 토큰 갱신으로도 풀리지 않을 때 흔한 원인은 Firestore 오프라인 캐시(IndexedDB)가 꼬인
 * 경우라, 캐시를 비우고 로그아웃해 깨끗한 세션으로 다시 들어오게 한다. 예전에는 useUserSync 가 이것을
 * 자동으로 했다(→ useSessionRecoveryStore 머리 주석).
 */
import { clearIndexedDbPersistence } from 'firebase/firestore';
import { db } from './firebase';
import { logout } from './auth';
import { logger } from './logger';

export async function recoverSessionByRelogin(): Promise<void> {
    try {
        await clearIndexedDbPersistence(db);
        logger.info('[Auth] Firestore 로컬 캐시(IndexedDB) 비우기 완료');
    } catch (err) {
        // 활성 인스턴스에서는 실패할 수 있다 — 로그아웃 자체는 계속한다(예전 자동 복구와 같은 처리)
        logger.warn('[Auth] Firestore 캐시 비우기 실패:', err);
    }
    await logout();
}
