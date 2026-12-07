/**
 * chunkReload — 배포 뒤 옛 청크(JS 조각 파일) 로드 실패를 새로고침으로 복구한다.
 *
 * 배포하면 해시가 붙은 청크 이름이 바뀌고 옛 파일은 사라진다. 배포 전에 열어 둔 탭이 아직
 * 받지 않은 화면(차트, 모달 등)을 열면 옛 이름으로 파일을 요청하는데, Hosting 의 SPA rewrite 가
 * 없는 /assets/*.js 에 index.html(text/html)을 돌려주므로 "Failed to fetch dynamically imported
 * module" 로 실패한다. 새로고침하면 새 index.html 이 새 청크 이름을 가리키므로 복구된다.
 *
 * 복구 경로는 두 갈래이고 같은 가드를 쓴다.
 * - lazyWithRetry: React.lazy 로 불러오는 화면
 * - installChunkErrorRecovery: Vite 가 감싼 모든 동적 import(`vite:preloadError`) — 엔트리
 *   분기(main.tsx)·라이브러리 지연 로드 등 lazy 밖의 경로
 *
 * 가드: 예전에는 sessionStorage 플래그를 한 번 세우고 지우지 않아, 같은 탭에서 다음 배포 때는
 * 복구가 일어나지 않았다. 이제는 마지막 새로고침 시각을 적어 두고 RELOAD_GUARD_MS 안에 또 실패할
 * 때만 멈춘다(진짜 파일 누락·네트워크 장애에서 무한 새로고침 방지).
 *
 * 새로고침 전에 서비스워커 갱신을 시도한다: 옛 SW 가 precache 한 옛 index.html 을 다시 내주면
 * 새로고침해도 옛 청크를 가리키기 때문이다. 대기 중인 새 SW 가 있으면 SKIP_WAITING 으로 바로
 * 활성화한 뒤 새로고침한다. SW 단계는 SW_DEADLINE_MS 안에 끝나지 않으면 건너뛴다.
 */

export const CHUNK_RELOAD_STORAGE_KEY = 'chunk-reload-at';
/** 이전 버전이 남긴 영구 플래그 — 더 이상 쓰지 않으므로 지운다 */
const LEGACY_STORAGE_KEY = 'chunk-reload-retried';
export const RELOAD_GUARD_MS = 30_000;
export const SW_DEADLINE_MS = 5_000;

export interface ChunkReloadDeps {
    now: () => number;
    storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null;
    reload: () => void | Promise<void>;
}

function defaultStorage(): ChunkReloadDeps['storage'] {
    try {
        return window.sessionStorage;
    } catch {
        return null; // 저장소 차단(일부 사생활 보호 모드)
    }
}

let reloadPending = false;
let installed = false;

/** 이 페이지에서 새로고침을 이미 시작했는가 — 시작했으면 실패한 import 는 오류를 드러내지 말고 기다린다 */
export function isChunkReloadPending(): boolean {
    return reloadPending;
}

/** 테스트 전용: 모듈 상태 초기화 */
export function resetChunkReloadStateForTest(): void {
    reloadPending = false;
    installed = false;
}

const defaultDeps = (): ChunkReloadDeps => ({
    now: () => Date.now(),
    storage: defaultStorage(),
    reload: reloadWithFreshAssets,
});

/**
 * 가드를 통과하면 새로고침을 시작하고 true 를 돌려준다.
 * 직전 RELOAD_GUARD_MS 안에 이미 새로고침했으면 false — 호출자는 원래 오류를 그대로 드러낸다.
 */
export function reloadOnceForStaleChunk(deps: ChunkReloadDeps = defaultDeps()): boolean {
    if (reloadPending) return true;
    const { now, storage, reload } = deps;
    const current = now();
    let last = 0;
    try {
        storage?.removeItem(LEGACY_STORAGE_KEY);
        last = Number(storage?.getItem(CHUNK_RELOAD_STORAGE_KEY)) || 0;
    } catch {
        // 저장소 접근 실패는 "기록 없음"으로 본다
    }
    if (last > 0 && current >= last && current - last < RELOAD_GUARD_MS) return false;
    if (!storage) {
        // 시각을 남길 수 없으면 새로고침 루프를 막을 방법이 없으므로 시도하지 않는다
        return false;
    }
    try {
        storage.setItem(CHUNK_RELOAD_STORAGE_KEY, String(current));
    } catch {
        return false;
    }
    reloadPending = true;
    void reload();
    return true;
}

function delay(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

function waitForInstalled(worker: ServiceWorker): Promise<void> {
    if (worker.state !== 'installing') return Promise.resolve();
    return new Promise((resolve) => {
        const onChange = () => {
            if (worker.state !== 'installing') {
                worker.removeEventListener('statechange', onChange);
                resolve();
            }
        };
        worker.addEventListener('statechange', onChange);
    });
}

/** 새 SW 가 있으면 받아서 활성화한다. 실패는 흡수한다 — 새로고침이 본 목적이다. */
export async function activateLatestServiceWorker(sw: ServiceWorkerContainer): Promise<void> {
    const reg = await sw.getRegistration();
    if (!reg) return;
    await reg.update();
    const worker = reg.waiting ?? reg.installing;
    if (!worker) return;
    await waitForInstalled(worker);
    if (worker.state !== 'installed') return;
    const controllerChanged = new Promise<void>((resolve) => {
        sw.addEventListener('controllerchange', () => resolve(), { once: true });
    });
    worker.postMessage({ type: 'SKIP_WAITING' });
    await controllerChanged;
}

/** SW 갱신을 (기한 안에서) 시도한 뒤 페이지를 새로고침한다. */
export async function reloadWithFreshAssets(): Promise<void> {
    if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
        await Promise.race([
            activateLatestServiceWorker(navigator.serviceWorker).catch(() => undefined),
            delay(SW_DEADLINE_MS),
        ]);
    }
    window.location.reload();
}

/**
 * Vite 동적 import 실패(`vite:preloadError`)를 앱 전체에서 받아 새로고침을 시작한다.
 *
 * preventDefault 는 부르지 않는다 — 부르면 Vite 가 import 결과를 undefined 로 돌려줘 호출자가
 * (`const { x } = await import(...)` 등) 엉뚱한 TypeError 로 깨진다. 원래 오류는 그대로 흘려보내고,
 * lazyWithRetry 는 isChunkReloadPending() 을 보고 오류 대신 새로고침을 기다린다.
 */
export function installChunkErrorRecovery(
    target: Pick<Window, 'addEventListener'> = window,
    getDeps: () => ChunkReloadDeps = defaultDeps,
): void {
    if (target === window) {
        if (installed) return;
        installed = true;
    }
    target.addEventListener('vite:preloadError', () => {
        reloadOnceForStaleChunk(getDeps());
    });
}
