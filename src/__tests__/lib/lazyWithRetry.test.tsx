/**
 * lazyWithRetry — 청크를 못 받으면 새로고침을 기다리고(Suspense 유지), 가드에 막히면 오류를 던진다.
 * 앱의 React.lazy 가 모두 이 함수를 거치는지도 확인한다(plain lazy 는 배포 직후 복구되지 않는다).
 */
import { Component, Suspense, type ReactNode } from 'react';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const reloadOnceForStaleChunk = vi.fn<() => boolean>();
vi.mock('../../lib/chunkReload', () => ({
    reloadOnceForStaleChunk: () => reloadOnceForStaleChunk(),
}));

import { lazyWithRetry } from '../../lib/lazyWithRetry';

class Boundary extends Component<{ children: ReactNode }, { error: Error | null }> {
    state = { error: null as Error | null };
    static getDerivedStateFromError(error: Error) {
        return { error };
    }
    render() {
        return this.state.error ? <p>오류: {this.state.error.message}</p> : this.props.children;
    }
}

function renderLazy(importFn: () => Promise<{ default: (p: { name: string }) => ReactNode }>) {
    const Lazy = lazyWithRetry(importFn);
    return render(
        <Boundary>
            <Suspense fallback={<p>불러오는 중</p>}>
                <Lazy name="차트" />
            </Suspense>
        </Boundary>,
    );
}

beforeEach(() => reloadOnceForStaleChunk.mockReset());

describe('lazyWithRetry', () => {
    it('정상 로드되면 props 를 받아 그린다', async () => {
        renderLazy(async () => ({ default: ({ name }) => <p>{name} 화면</p> }));
        expect(await screen.findByText('차트 화면')).toBeInTheDocument();
        expect(reloadOnceForStaleChunk).not.toHaveBeenCalled();
    });

    it('청크 로드에 실패하고 새로고침이 시작되면 오류 대신 로딩 상태를 유지한다', async () => {
        reloadOnceForStaleChunk.mockReturnValue(true);
        renderLazy(() => Promise.reject(new TypeError('Failed to fetch dynamically imported module')));
        await vi.waitFor(() => expect(reloadOnceForStaleChunk).toHaveBeenCalledTimes(1));
        expect(screen.getByText('불러오는 중')).toBeInTheDocument();
        expect(screen.queryByText(/오류:/)).not.toBeInTheDocument();
    });

    it('가드에 막히면(직전에 새로고침했는데 또 실패) 원래 오류를 ErrorBoundary 로 던진다', async () => {
        reloadOnceForStaleChunk.mockReturnValue(false);
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        renderLazy(() => Promise.reject(new TypeError('Failed to fetch dynamically imported module')));
        expect(await screen.findByText('오류: Failed to fetch dynamically imported module')).toBeInTheDocument();
    });
});

describe('앱 코드의 React.lazy 는 모두 lazyWithRetry 를 쓴다', () => {
    function walk(dir: string, out: string[] = []): string[] {
        for (const name of readdirSync(dir)) {
            const full = join(dir, name);
            if (statSync(full).isDirectory()) {
                if (name !== '__tests__') walk(full, out);
            } else if (/\.(ts|tsx)$/.test(name)) {
                out.push(full);
            }
        }
        return out;
    }

    it('plain lazy(() => import(...)) 가 남아 있지 않다', () => {
        const root = join(process.cwd(), 'src');
        const offenders = walk(root)
            .filter((f) => !f.endsWith(join('lib', 'lazyWithRetry.ts')))
            .filter((f) => /(?<![\w.])(?:React\.)?lazy\(\s*\(\)\s*=>\s*import\(/.test(readFileSync(f, 'utf-8')));
        expect(offenders).toEqual([]);
    });
});
