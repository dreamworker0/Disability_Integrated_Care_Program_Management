/**
 * chunkReload — 배포 뒤 옛 청크 로드 실패를 새로고침으로 복구하는 가드.
 *
 * 예전 lazyWithRetry 는 sessionStorage 플래그를 한 번 세우고 지우지 않아, 같은 탭에서 두 번째
 * 배포를 맞으면 복구하지 못했다. plain React.lazy·엔트리 분기 import 는 복구 경로가 아예 없어
 * 배포 직후 차트 화면이 "Failed to fetch dynamically imported module" 로 깨졌다(2026-12-08).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
    CHUNK_RELOAD_STORAGE_KEY,
    RELOAD_GUARD_MS,
    activateLatestServiceWorker,
    installChunkErrorRecovery,
    isChunkReloadPending,
    reloadOnceForStaleChunk,
    resetChunkReloadStateForTest,
    type ChunkReloadDeps,
} from '../../lib/chunkReload';

function memoryStorage(initial: Record<string, string> = {}) {
    const map = new Map(Object.entries(initial));
    return {
        getItem: vi.fn((k: string) => map.get(k) ?? null),
        setItem: vi.fn((k: string, v: string) => void map.set(k, v)),
        removeItem: vi.fn((k: string) => void map.delete(k)),
        map,
    };
}

function deps(over: Partial<ChunkReloadDeps> & { storage?: ChunkReloadDeps['storage'] } = {}) {
    const reload = vi.fn();
    return { now: () => 1_000_000, storage: memoryStorage(), reload, ...over } as ChunkReloadDeps & {
        reload: ReturnType<typeof vi.fn>;
    };
}

beforeEach(() => resetChunkReloadStateForTest());

describe('reloadOnceForStaleChunk', () => {
    it('기록이 없으면 새로고침하고 시각을 남긴다', () => {
        const storage = memoryStorage();
        const d = deps({ storage });
        expect(reloadOnceForStaleChunk(d)).toBe(true);
        expect(d.reload).toHaveBeenCalledTimes(1);
        expect(storage.map.get(CHUNK_RELOAD_STORAGE_KEY)).toBe('1000000');
        expect(isChunkReloadPending()).toBe(true);
    });

    it('직전 새로고침 뒤 가드 시간 안에 또 실패하면 새로고침하지 않는다(무한 루프 방지)', () => {
        const storage = memoryStorage({ [CHUNK_RELOAD_STORAGE_KEY]: String(1_000_000 - RELOAD_GUARD_MS + 1) });
        const d = deps({ storage });
        expect(reloadOnceForStaleChunk(d)).toBe(false);
        expect(d.reload).not.toHaveBeenCalled();
        expect(isChunkReloadPending()).toBe(false);
    });

    it('가드 시간이 지나면 같은 탭에서도 다시 복구한다(다음 배포)', () => {
        const storage = memoryStorage({ [CHUNK_RELOAD_STORAGE_KEY]: String(1_000_000 - RELOAD_GUARD_MS) });
        const d = deps({ storage });
        expect(reloadOnceForStaleChunk(d)).toBe(true);
        expect(d.reload).toHaveBeenCalledTimes(1);
    });

    it('예전 영구 플래그(chunk-reload-retried)는 지우고 복구를 막지 않는다', () => {
        const storage = memoryStorage({ 'chunk-reload-retried': '1' });
        const d = deps({ storage });
        expect(reloadOnceForStaleChunk(d)).toBe(true);
        expect(storage.map.has('chunk-reload-retried')).toBe(false);
    });

    it('기록된 시각이 미래(시계 변경)면 기록을 무시하고 복구한다', () => {
        const storage = memoryStorage({ [CHUNK_RELOAD_STORAGE_KEY]: String(1_000_000 + 5_000) });
        expect(reloadOnceForStaleChunk(deps({ storage }))).toBe(true);
    });

    it('저장소를 쓸 수 없으면 루프를 막을 수 없으므로 새로고침하지 않는다', () => {
        const d1 = deps({ storage: null });
        expect(reloadOnceForStaleChunk(d1)).toBe(false);
        expect(d1.reload).not.toHaveBeenCalled();

        const broken = memoryStorage();
        broken.setItem.mockImplementation(() => {
            throw new Error('QuotaExceededError');
        });
        const d2 = deps({ storage: broken });
        expect(reloadOnceForStaleChunk(d2)).toBe(false);
        expect(d2.reload).not.toHaveBeenCalled();
    });

    it('이미 새로고침을 시작했으면 다시 시작하지 않고 true(기다리라)를 돌려준다', () => {
        const d = deps();
        reloadOnceForStaleChunk(d);
        // 같은 페이지에서 두 번째 청크도 실패 — 저장된 시각 때문에 가드에 걸리면 안 된다
        expect(reloadOnceForStaleChunk(d)).toBe(true);
        expect(d.reload).toHaveBeenCalledTimes(1);
    });
});

describe('installChunkErrorRecovery', () => {
    it('vite:preloadError 를 받으면 새로고침을 시작하되 preventDefault 하지 않는다', () => {
        const target = new EventTarget();
        const d = deps();
        installChunkErrorRecovery(target as unknown as Window, () => d);
        const event = new Event('vite:preloadError', { cancelable: true });
        target.dispatchEvent(event);
        expect(d.reload).toHaveBeenCalledTimes(1);
        // preventDefault 하면 Vite 가 import 결과를 undefined 로 돌려줘 호출자가 깨진다
        expect(event.defaultPrevented).toBe(false);
    });
});

describe('activateLatestServiceWorker', () => {
    function fakeContainer(reg: unknown) {
        const listeners: Array<() => void> = [];
        return {
            getRegistration: vi.fn(async () => reg),
            addEventListener: vi.fn((_type: string, cb: () => void) => listeners.push(cb)),
            fireControllerChange: () => listeners.forEach((cb) => cb()),
        };
    }

    afterEach(() => vi.restoreAllMocks());

    it('등록이 없으면 아무것도 하지 않는다', async () => {
        const sw = fakeContainer(undefined);
        await expect(activateLatestServiceWorker(sw as unknown as ServiceWorkerContainer)).resolves.toBeUndefined();
    });

    it('새 SW 가 없으면 update 만 하고 끝난다', async () => {
        const reg = { update: vi.fn(async () => undefined), waiting: null, installing: null };
        const sw = fakeContainer(reg);
        await activateLatestServiceWorker(sw as unknown as ServiceWorkerContainer);
        expect(reg.update).toHaveBeenCalledTimes(1);
        expect(sw.addEventListener).not.toHaveBeenCalled();
    });

    it('대기 중인 새 SW 에 SKIP_WAITING 을 보내고 controllerchange 까지 기다린다', async () => {
        const waiting = { state: 'installed', postMessage: vi.fn(), addEventListener: vi.fn(), removeEventListener: vi.fn() };
        const reg = { update: vi.fn(async () => undefined), waiting, installing: null };
        const sw = fakeContainer(reg);
        let done = false;
        const p = activateLatestServiceWorker(sw as unknown as ServiceWorkerContainer).then(() => {
            done = true;
        });
        await vi.waitFor(() => expect(waiting.postMessage).toHaveBeenCalledWith({ type: 'SKIP_WAITING' }));
        expect(done).toBe(false);
        sw.fireControllerChange();
        await p;
        expect(done).toBe(true);
    });

    it('설치 중인 SW 는 installed 가 된 뒤에 SKIP_WAITING 을 보낸다', async () => {
        let onState: (() => void) | undefined;
        const installing = {
            state: 'installing',
            postMessage: vi.fn(),
            addEventListener: vi.fn((_t: string, cb: () => void) => {
                onState = cb;
            }),
            removeEventListener: vi.fn(),
        };
        const reg = { update: vi.fn(async () => undefined), waiting: null, installing };
        const sw = fakeContainer(reg);
        const p = activateLatestServiceWorker(sw as unknown as ServiceWorkerContainer);
        await vi.waitFor(() => expect(onState).toBeDefined());
        expect(installing.postMessage).not.toHaveBeenCalled();
        installing.state = 'installed';
        onState?.();
        await vi.waitFor(() => expect(installing.postMessage).toHaveBeenCalledWith({ type: 'SKIP_WAITING' }));
        sw.fireControllerChange();
        await p;
    });

    it('설치가 실패(redundant)하면 SKIP_WAITING 없이 끝난다', async () => {
        let onState: (() => void) | undefined;
        const installing = {
            state: 'installing',
            postMessage: vi.fn(),
            addEventListener: vi.fn((_t: string, cb: () => void) => {
                onState = cb;
            }),
            removeEventListener: vi.fn(),
        };
        const reg = { update: vi.fn(async () => undefined), waiting: null, installing };
        const p = activateLatestServiceWorker(fakeContainer(reg) as unknown as ServiceWorkerContainer);
        await vi.waitFor(() => expect(onState).toBeDefined());
        installing.state = 'redundant';
        onState?.();
        await p;
        expect(installing.postMessage).not.toHaveBeenCalled();
    });
});
