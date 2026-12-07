import { lazy, type ComponentType, type LazyExoticComponent } from 'react';
import { reloadOnceForStaleChunk } from './chunkReload';

/**
 * React.lazy + 배포 뒤 옛 청크 복구.
 *
 * 청크를 못 받으면 새로고침해 새 index.html·새 청크로 다시 연다(가드·SW 갱신은 chunkReload.ts).
 * 새로고침이 이미 시작됐으면(전역 `vite:preloadError` 처리기가 먼저 시작한 경우 포함) 오류 화면을
 * 잠깐 띄우지 않도록 끝나지 않는 Promise 로 Suspense 대기 상태를 유지한다.
 * 직전에 새로고침했는데도 또 실패하면 원래 오류를 던져 ErrorBoundary 가 받게 한다.
 *
 * 앱 안의 모든 React.lazy 는 이 함수를 쓴다(plain lazy 는 배포 직후 복구되지 않는다).
 */
export function lazyWithRetry<P extends object>(
    importFn: () => Promise<{ default: ComponentType<P> }>,
): LazyExoticComponent<ComponentType<P>> {
    return lazy(() =>
        importFn().catch((err: unknown) => {
            if (reloadOnceForStaleChunk()) {
                return new Promise<never>(() => { });
            }
            throw err;
        })
    );
}
