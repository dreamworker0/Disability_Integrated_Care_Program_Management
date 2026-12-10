import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import AdminLayout from '../../components/admin/AdminLayout';

/**
 * 무료 기간(2027년 말까지)에는 관리자 결제 메뉴를 숨기고 결제 주소를 대시보드로 돌려보낸다.
 * 2028-01-01(한국 시간)부터는 배포 없이 메뉴가 열려야 한다 — paymentLaunch.ts.
 */

vi.mock('../../hooks/useAuth', () => ({
    useAuth: () => ({ user: { email: 'admin@example.com' }, userData: { role: 'admin' }, isSuperAdmin: false }),
}));
vi.mock('../../hooks/useTheme', () => ({
    useTheme: () => ({ isDark: false, toggleTheme: vi.fn() }),
}));
vi.mock('../../hooks/useBackButton', () => ({ default: vi.fn() }));
vi.mock('../../hooks/useEmployeeMenuPermissions', () => ({
    default: () => ({ allowedMenus: [], getPermission: () => 'write', loading: false }),
}));
vi.mock('../../lib/auth', () => ({ logout: vi.fn() }));
vi.mock('../../components/common/NotificationBell', () => ({ default: () => null }));
vi.mock('../../components/admin/AdminNotice', () => ({ default: () => null }));
vi.mock('../../lib/lazyWithRetry', () => ({ lazyWithRetry: () => () => null }));

function CurrentPath() {
    return <div data-testid="path">{useLocation().pathname}</div>;
}

function renderAt(path: string) {
    vi.stubGlobal('matchMedia', (query: string) => ({
        matches: true,
        media: query,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
    }));
    render(
        <MemoryRouter initialEntries={[path]}>
            <Routes>
                <Route path="/admin/*" element={<><AdminLayout /><CurrentPath /></>} />
            </Routes>
        </MemoryRouter>,
    );
}

afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
});

describe('관리자 결제 메뉴 — 유료화 전 숨김', () => {
    it('무료 기간에는 사이드바에 결제 메뉴가 없다', () => {
        vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-10T12:00:00+09:00') });
        renderAt('/admin/dashboard');
        expect(screen.getByRole('link', { name: /설정/ })).toBeInTheDocument();
        expect(screen.queryByRole('link', { name: /^결제$/ })).not.toBeInTheDocument();
    });

    it('무료 기간에 결제 주소로 들어오면 대시보드로 보낸다', () => {
        vi.useFakeTimers({ toFake: ['Date'], now: new Date('2027-12-31T23:59:00+09:00') });
        renderAt('/admin/payment/checkout');
        expect(screen.getByTestId('path')).toHaveTextContent('/admin/dashboard');
    });

    it('2028년 1월 1일(한국 시간)부터는 결제 메뉴가 보인다', () => {
        vi.useFakeTimers({ toFake: ['Date'], now: new Date('2028-01-01T00:00:00+09:00') });
        renderAt('/admin/payment');
        expect(screen.getByRole('link', { name: /^결제$/ })).toBeInTheDocument();
        expect(screen.getByTestId('path')).toHaveTextContent('/admin/payment');
    });
});
