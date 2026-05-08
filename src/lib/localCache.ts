type CacheItem<T> = {
  data: T;
  timestamp: number;
};

class LocalMemoryCache {
  private cache: Map<string, CacheItem<unknown>> = new Map();

  /**
   * 캐시된 데이터를 가져오거나 갱신합니다.
   * @param key 고유 캐시 키 (예: `beneficiaries_${orgId}`)
   * @param fetcher 실제 데이터를 가져오는 비동기 함수
   * @param ttlMs 캐시 유지 시간 (밀리초). 기본값 1분(60000ms)
   */
  async getOrFetch<T>(key: string, fetcher: () => Promise<T>, ttlMs: number = 60000): Promise<T> {
    const now = Date.now();
    const cached = this.cache.get(key);

    if (cached && now - cached.timestamp < ttlMs) {
      return cached.data as T;
    }

    const data = await fetcher();
    this.cache.set(key, { data, timestamp: now });
    return data;
  }

  /**
   * 특정 캐시를 강제로 삭제합니다. (생성/수정/삭제 액션 후 호출)
   */
  invalidate(key: string) {
    this.cache.delete(key);
  }

  /**
   * 접두사로 시작하는 모든 캐시를 삭제합니다. (예: `beneficiaries_`)
   */
  invalidatePrefix(prefix: string) {
    for (const key of this.cache.keys()) {
      if (key.startsWith(prefix)) {
        this.cache.delete(key);
      }
    }
  }

  /**
   * 모든 캐시를 비웁니다.
   */
  clear() {
    this.cache.clear();
  }
}

export const localCache = new LocalMemoryCache();
