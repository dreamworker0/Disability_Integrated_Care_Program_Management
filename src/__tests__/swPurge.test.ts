import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * public/sw-purge.js — index.html 이 모든 화면에서 부르는 일회성 정리 스크립트.
 * 브라우저 전역(location·navigator·caches·indexedDB·localStorage)을 인자로 바꿔 끼워 실행한다.
 */
const source = readFileSync(join(process.cwd(), 'public/sw-purge.js'), 'utf8');

type Env = {
  regs?: number;
  cacheNames?: string[];
  dbNames?: string[];
  storedVersion?: string | null;
};

async function runPurge(env: Env) {
  const reload = vi.fn();
  const unregister = vi.fn(async () => true);
  const deleteCache = vi.fn(async () => true);
  const deleteDatabase = vi.fn();
  const store = new Map<string, string>();
  if (env.storedVersion) store.set('sw_purge_v', env.storedVersion);

  const navigatorStub = {
    serviceWorker: {
      getRegistrations: async () => Array.from({ length: env.regs ?? 0 }, () => ({ unregister })),
    },
  };
  const cachesStub = { keys: async () => env.cacheNames ?? [], delete: deleteCache };
  const indexedDBStub = {
    databases: async () => (env.dbNames ?? []).map(name => ({ name })),
    deleteDatabase,
  };
  const localStorageStub = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => store.set(k, v),
  };

  new Function('location', 'navigator', 'caches', 'indexedDB', 'localStorage', source)(
    { reload }, navigatorStub, cachesStub, indexedDBStub, localStorageStub,
  );
  // 스크립트 안의 Promise 체인이 끝나기를 기다린다
  await new Promise(r => setTimeout(r, 0));
  await new Promise(r => setTimeout(r, 0));
  return { reload, unregister, deleteCache, deleteDatabase, store };
}

describe('public/sw-purge.js', () => {
  beforeEach(() => vi.clearAllMocks());

  it('처음 방문(지울 것이 없음)이면 표시만 남기고 새로고침하지 않는다', async () => {
    const r = await runPurge({ dbNames: ['firestore/[DEFAULT]/proj/main', 'firebase-heartbeat-database'] });

    expect(r.reload).not.toHaveBeenCalled();
    expect(r.deleteDatabase).not.toHaveBeenCalled(); // Firestore/Firebase 캐시는 보존
    expect(r.store.get('sw_purge_v')).toBe('4');
  });

  it('예전 서비스 워커가 남아 있으면 해제하고 한 번 새로고침한다', async () => {
    const r = await runPurge({ regs: 2 });

    expect(r.unregister).toHaveBeenCalledTimes(2);
    expect(r.reload).toHaveBeenCalledTimes(1);
  });

  it('예전 캐시·IndexedDB 가 남아 있어도 비우고 새로고침한다', async () => {
    const r = await runPurge({ cacheNames: ['workbox-precache-v2'], dbNames: ['old-app-db', 'firestore/x'] });

    expect(r.deleteCache).toHaveBeenCalledWith('workbox-precache-v2');
    expect(r.deleteDatabase).toHaveBeenCalledWith('old-app-db');
    expect(r.deleteDatabase).not.toHaveBeenCalledWith('firestore/x');
    expect(r.reload).toHaveBeenCalledTimes(1);
  });

  it('이미 이번 버전으로 정리했으면 아무것도 하지 않는다', async () => {
    const r = await runPurge({ storedVersion: '4', regs: 1 });

    expect(r.unregister).not.toHaveBeenCalled();
    expect(r.reload).not.toHaveBeenCalled();
  });
});
