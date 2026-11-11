/**
 * AuthProvider — onAuthStateChanged 구독 수명.
 *
 * 구독은 authReady(persistence 설정) 이후에 만들어진다. 예전 코드는 then 콜백 안에서
 * `return unsubscribeAuth` 를 해 effect cleanup 이 구독을 해제하지 못했다(리스너 누적).
 * cleanup 이 구독을 해제하는지, cleanup 이 authReady 보다 먼저 돌면 구독을 아예 만들지 않는지 고정한다.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, act } from '@testing-library/react';

const mockUnsubscribe = vi.fn();
const mockOnAuthStateChanged = vi.fn((..._args: unknown[]) => mockUnsubscribe);
vi.mock('firebase/auth', () => ({
    onAuthStateChanged: (...args: unknown[]) => mockOnAuthStateChanged(...args),
}));

let resolveAuthReady: () => void = () => {};
let authReadyPromise: Promise<void> = Promise.resolve();
vi.mock('../../lib/firebase', () => ({
    auth: {},
    get authReady() { return authReadyPromise; },
}));

vi.mock('../../lib/auth', () => ({
    handleRedirectResult: vi.fn().mockResolvedValue(null),
}));
vi.mock('../../hooks/auth/useUserSync', () => ({
    useUserSync: () => ({ userData: null, orgDeleted: false, loading: false }),
}));
vi.mock('../../hooks/auth/useVisibilityTokenRefresh', () => ({
    useVisibilityTokenRefresh: vi.fn(),
}));

import { AuthProvider } from '../../hooks/useAuth';

describe('AuthProvider onAuthStateChanged 구독', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        authReadyPromise = new Promise<void>((resolve) => { resolveAuthReady = resolve; });
    });

    it('언마운트하면 구독을 해제한다', async () => {
        const { unmount } = render(<AuthProvider><div /></AuthProvider>);
        await act(async () => { resolveAuthReady(); await authReadyPromise; });
        expect(mockOnAuthStateChanged).toHaveBeenCalledTimes(1);

        unmount();
        expect(mockUnsubscribe).toHaveBeenCalledTimes(1);
    });

    it('authReady 전에 언마운트되면 구독을 만들지 않는다', async () => {
        const { unmount } = render(<AuthProvider><div /></AuthProvider>);
        unmount();
        await act(async () => { resolveAuthReady(); await authReadyPromise; });

        expect(mockOnAuthStateChanged).not.toHaveBeenCalled();
        expect(mockUnsubscribe).not.toHaveBeenCalled();
    });
});
