import { render, screen, fireEvent, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import SuperAdminLayout from '../../components/superAdmin/SuperAdminLayout';
import ThemeToggleSwitch from '../../components/common/ThemeToggleSwitch';

/**
 * 모바일 사이드바 드로어 접근성 회귀 테스트.
 * 닫힌 드로어는 화면 밖(-translate-x-full)으로 밀려 있을 뿐이라, 예전에는 Tab·스크린리더가
 * 보이지 않는 메뉴를 그대로 읽었다. AdminLayout 도 같은 훅(useMobileDrawer)을 쓴다.
 */

vi.mock('../../hooks/useAuth', () => ({
    useAuth: () => ({ user: { email: 'admin@example.com' } }),
}));
vi.mock('../../hooks/useTheme', () => ({
    useTheme: () => ({ isDark: false, toggleTheme: vi.fn() }),
}));
vi.mock('../../lib/auth', () => ({ logout: vi.fn() }));
vi.mock('../../lib/firestore/organizations', () => ({
    getApprovedOrganizations: vi.fn(() => new Promise(() => {})),
    getPendingOrganizationsCount: vi.fn(() => new Promise(() => {})),
    getApprovedOrganizationsCount: vi.fn(() => new Promise(() => {})),
}));
vi.mock('../../lib/firestore/users', () => ({ getOrgMemberCounts: vi.fn(() => new Promise(() => {})) }));
vi.mock('../../lib/firestore/feedbacks', () => ({ getUnreadFeedbacksCount: vi.fn(() => new Promise(() => {})) }));
vi.mock('../../lib/firestore/superAdmin', () => ({ getSuperAdminsCount: vi.fn(() => new Promise(() => {})) }));
vi.mock('../../lib/lazyWithRetry', () => ({ lazyWithRetry: () => () => null }));

/** matchMedia 를 흉내 낸다 — desktop=true 면 lg(64rem) 이상 */
function mockViewport(desktop: boolean) {
    vi.stubGlobal('matchMedia', (query: string) => ({
        matches: desktop,
        media: query,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
    }));
}

function renderLayout() {
    render(
        <MemoryRouter initialEntries={['/dashboard']}>
            <SuperAdminLayout />
        </MemoryRouter>,
    );
    const aside = document.querySelector('aside') as HTMLElement;
    const main = document.querySelector('main') as HTMLElement;
    return { aside, main };
}

afterEach(() => {
    vi.unstubAllGlobals();
});

describe('모바일 사이드바 드로어', () => {
    it('모바일에서 닫혀 있으면 사이드바가 inert 이고 대화상자가 아니다', () => {
        mockViewport(false);
        const { aside, main } = renderLayout();
        expect(aside).toHaveAttribute('inert');
        expect(aside).not.toHaveAttribute('role', 'dialog');
        expect(main).not.toHaveAttribute('inert');
    });

    it('열면 사이드바가 모달 대화상자가 되고 본문이 inert 가 되며 포커스가 안으로 들어간다', () => {
        mockViewport(false);
        const { aside, main } = renderLayout();
        const opener = screen.getByRole('button', { name: '메뉴 열기' });
        opener.focus();
        fireEvent.click(opener);

        expect(aside).not.toHaveAttribute('inert');
        expect(aside).toHaveAttribute('role', 'dialog');
        expect(aside).toHaveAttribute('aria-modal', 'true');
        expect(main).toHaveAttribute('inert');
        expect(aside.contains(document.activeElement)).toBe(true);
    });

    it('Esc 로 닫히고 포커스가 메뉴 열기 버튼으로 돌아온다', () => {
        mockViewport(false);
        const { aside } = renderLayout();
        const opener = screen.getByRole('button', { name: '메뉴 열기' });
        opener.focus();
        fireEvent.click(opener);
        fireEvent.keyDown(document.activeElement as HTMLElement, { key: 'Escape' });

        expect(aside).toHaveAttribute('inert');
        expect(opener).toHaveAttribute('aria-expanded', 'false');
        expect(document.activeElement).toBe(opener);
    });

    it('Tab 이 드로어 밖으로 나가지 않는다(마지막 → 처음)', () => {
        mockViewport(false);
        const { aside } = renderLayout();
        fireEvent.click(screen.getByRole('button', { name: '메뉴 열기' }));
        const logoutBtn = within(aside).getByRole('button', { name: /로그아웃/ });
        logoutBtn.focus();
        fireEvent.keyDown(logoutBtn, { key: 'Tab' });
        expect(aside.contains(document.activeElement)).toBe(true);
        expect(document.activeElement).not.toBe(logoutBtn);
    });

    it('메뉴 항목을 누르면 드로어가 닫힌다', () => {
        mockViewport(false);
        const { aside } = renderLayout();
        fireEvent.click(screen.getByRole('button', { name: '메뉴 열기' }));
        fireEvent.click(within(aside).getByRole('link', { name: /기관 관리/ }));
        expect(aside).toHaveAttribute('inert');
    });

    it('데스크톱(lg 이상)에서는 사이드바에 inert·대화상자 처리를 하지 않는다', () => {
        mockViewport(true);
        const { aside, main } = renderLayout();
        expect(aside).not.toHaveAttribute('inert');
        expect(aside).not.toHaveAttribute('role', 'dialog');
        expect(main).not.toHaveAttribute('inert');
    });

    it('레이아웃 루트가 safe-area 를 직접 처리한다고 표시하고, 헤더는 safe-top 과 h-14 를 다른 상자에 둔다', () => {
        mockViewport(false);
        renderLayout();
        expect(document.querySelector('[data-safe-area-top]')).not.toBeNull();
        const header = document.querySelector('header') as HTMLElement;
        expect(header.className).toContain('safe-top');
        expect(header.className).not.toContain('h-14');
        expect(header.firstElementChild?.className).toContain('h-14');
    });
});

describe('ThemeToggleSwitch', () => {
    it('키보드 포커스 링과 48px 터치 영역 클래스를 가진다', () => {
        const onToggle = vi.fn();
        render(<ThemeToggleSwitch isDark={false} onToggle={onToggle} />);
        const btn = screen.getByRole('button', { name: '다크 모드' });
        expect(btn).toHaveAttribute('aria-pressed', 'false');
        expect(btn.className).toContain('focus-visible:ring-2');
        // h-7(28px) + 위아래 10px 씩 늘린 ::before → 48px
        expect(btn.className).toContain('before:-inset-y-2.5');
        fireEvent.click(btn);
        expect(onToggle).toHaveBeenCalledTimes(1);
    });
});
