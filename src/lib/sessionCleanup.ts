/**
 * 로그아웃(세션 해제) 시 이전 사용자의 데이터가 담긴 클라이언트 캐시를 비운다.
 *
 * 공용 기기(기관 사무실 PC 등)에서 다음 사용자에게 이전 사용자가 받아 둔 이용자 개인정보가
 * 남지 않게 하기 위함이다. 정리 대상:
 * - localCache (메모리): 도메인 목록 캐시
 * - 월간 기관 데이터 스냅샷 (메모리, monthlyOrgData)
 * - 월 데이터 프리페치 시도 기록 (메모리, prefetchMonthlyData)
 * - 월 델타 캐시 (IndexedDB 'month-delta-cache' — 새로고침 뒤에도 남는다)
 * - SW 런타임 캐시 'firebase-storage' (Cache Storage — 영수증·증빙 사진)
 *
 * Firestore SDK 자체의 IndexedDB 영속 캐시(persistentLocalCache)는 여기서 비우지 않는다 —
 * Firestore 를 terminate 한 뒤에만 지울 수 있어 페이지를 다시 열어야 한다. 그 일은 logout() 이 이 정리 뒤에
 * firestorePurge.purgeFirestoreAndReload 로 한다(다른 탭의 로그아웃처럼 logout() 을 거치지 않는 해제는 제외).
 *
 * 어떤 단계가 실패해도 throw 하지 않는다(로그아웃 흐름을 막지 않는다). 여러 번 호출해도 안전하다.
 */
import { localCache } from './localCache';
import { clearAllMonths } from './monthCache';
import { logger } from './logger';
import { clearFullAppSession } from './themeBoot';

/** 사용자 데이터가 담기는 SW 런타임 캐시 이름 — src/sw.ts 의 cacheName 과 맞춘다 */
export const USER_DATA_SW_CACHES = ['firebase-storage'] as const;

async function clearSwCaches(): Promise<void> {
  if (typeof caches === 'undefined') return;
  await Promise.all(USER_DATA_SW_CACHES.map((name) => caches.delete(name)));
}

export async function clearSessionCaches(): Promise<void> {
  // 인증이 이미 풀렸으므로 구독 화면에 refetch 를 알리지 않는다
  localCache.clear({ silent: true });
  // 다음 방문의 첫 페인트를 비로그인(라이트) 기준으로 되돌린다 — src/lib/themeBoot.ts
  clearFullAppSession();

  // 무거운 모듈은 동적 import — 로그인 화면 번들(lib/auth)에 끌려 들어가지 않게 한다.
  // 아직 로드되지 않았다면 메모리에 남은 것도 없다.
  const results = await Promise.allSettled([
    import('./firestore/monthlyOrgData').then((m) => m.clearMonthlyOrgDataSnapshots()),
    import('./prefetchMonthlyData').then((m) => m.clearPrefetchAttempts()),
    clearAllMonths(),
    clearSwCaches(),
  ]);
  for (const r of results) {
    if (r.status === 'rejected') logger.warn('[sessionCleanup] 캐시 정리 일부 실패:', r.reason);
  }
}
