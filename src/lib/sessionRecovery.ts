/**
 * 세션 복구 — 사용자가 SessionRecoveryDialog 에서 [다시 로그인]을 눌렀을 때만 실행한다.
 *
 * 권한 오류가 토큰 갱신으로도 풀리지 않을 때 흔한 원인은 Firestore 오프라인 캐시(IndexedDB)가 꼬인
 * 경우다. logout() 이 로그아웃 뒤 Firestore 를 종료하고 그 캐시까지 지운 다음 로그인 화면으로 새로 열므로
 * (→ firestorePurge), 여기서는 그것만 부르면 된다. 예전에는 종료하지 않은 인스턴스에
 * clearIndexedDbPersistence 를 불러 늘 실패하고 캐시가 그대로 남았다.
 */
import { logout } from './auth';

export async function recoverSessionByRelogin(): Promise<void> {
    await logout();
}
