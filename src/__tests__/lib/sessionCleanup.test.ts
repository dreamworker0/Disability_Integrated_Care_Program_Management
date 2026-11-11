import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const mockClearSnapshots = vi.fn();
const mockClearPrefetch = vi.fn();

vi.mock('../../lib/firestore/monthlyOrgData', () => ({
  clearMonthlyOrgDataSnapshots: () => mockClearSnapshots(),
}));
vi.mock('../../lib/prefetchMonthlyData', () => ({
  clearPrefetchAttempts: () => mockClearPrefetch(),
}));

import { clearSessionCaches, USER_DATA_SW_CACHES } from '../../lib/sessionCleanup';
import { localCache } from '../../lib/localCache';
import {
  setMonth,
  SCHEMA_VERSION,
  __setMonthCacheBackendForTests,
  type MonthCacheBackend,
} from '../../lib/monthCache';

function createMemoryBackend(): MonthCacheBackend & { store: Map<string, unknown> } {
  const store = new Map<string, unknown>();
  return {
    store,
    get: async (key) => store.get(key),
    set: async (key, value) => { store.set(key, value); },
    delete: async (key) => { store.delete(key); },
    keys: async () => [...store.keys()],
  };
}

describe('clearSessionCaches', () => {
  let backend: ReturnType<typeof createMemoryBackend>;
  const cachesDelete = vi.fn().mockResolvedValue(true);

  beforeEach(() => {
    vi.clearAllMocks();
    backend = createMemoryBackend();
    __setMonthCacheBackendForTests(backend);
    vi.stubGlobal('caches', { delete: cachesDelete });
  });

  afterEach(() => {
    __setMonthCacheBackendForTests(null);
    vi.unstubAllGlobals();
  });

  it('메모리 캐시·월 스냅샷·프리페치 기록·월 델타 캐시·SW 사용자 데이터 캐시를 모두 비운다', async () => {
    const fetcher = vi.fn().mockResolvedValue(['이용자']);
    await localCache.getOrFetch('beneficiaries_org-1', fetcher);
    await setMonth('activityRecords', 'org-1', '2026-10', {
      docs: [{ id: 'r1' }], watermark: 1, lastFullSyncAt: 1, schemaVersion: SCHEMA_VERSION,
    });

    await clearSessionCaches();

    await localCache.getOrFetch('beneficiaries_org-1', fetcher);
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(backend.store.size).toBe(0);
    expect(mockClearSnapshots).toHaveBeenCalledTimes(1);
    expect(mockClearPrefetch).toHaveBeenCalledTimes(1);
    expect(USER_DATA_SW_CACHES).toContain('firebase-storage');
    for (const name of USER_DATA_SW_CACHES) expect(cachesDelete).toHaveBeenCalledWith(name);
  });

  it('구독 화면에 무효화를 알리지 않는다(로그아웃 뒤 refetch 방지)', async () => {
    const cb = vi.fn();
    const unsub = localCache.subscribe('beneficiaries_', cb);
    await clearSessionCaches();
    expect(cb).not.toHaveBeenCalled();
    unsub();
  });

  it('한 단계가 실패해도 throw 하지 않고 나머지를 계속 비운다', async () => {
    cachesDelete.mockRejectedValueOnce(new Error('SecurityError'));
    await setMonth('activityPlans', 'org-1', '2026-10', {
      docs: [], watermark: 1, lastFullSyncAt: 1, schemaVersion: SCHEMA_VERSION,
    });

    await expect(clearSessionCaches()).resolves.toBeUndefined();
    expect(backend.store.size).toBe(0);
    expect(mockClearSnapshots).toHaveBeenCalled();
  });

  it('Cache Storage 가 없는 환경에서도 동작한다', async () => {
    vi.unstubAllGlobals();
    vi.stubGlobal('caches', undefined);
    await expect(clearSessionCaches()).resolves.toBeUndefined();
  });
});
