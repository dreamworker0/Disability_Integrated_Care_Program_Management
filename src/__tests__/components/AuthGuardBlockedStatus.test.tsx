/**
 * AuthGuard 의 재직 상태 차단.
 *
 * 관리자 화면은 '퇴사 / 차단 (로그인 불가)'로 안내하는데, AuthGuard 는 'disabled' 만 막고 있어
 * 퇴사(resigned) 직원은 세션이 살아 있으면 앱을 계속 쓸 수 있었다. 휴직(on_leave)은 로그인 가능
 * 상태라 막지 않는다.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { AuthGuard } from '../../components/auth/AuthGuard';

let authState: Record<string, unknown> = {};

vi.mock('../../hooks/useAuth', () => ({
    useAuth: () => authState,
}));

vi.mock('../../lib/firestore/users', () => ({
    updateUser: vi.fn(),
}));

vi.mock('../../lib/auth', () => ({
    logout: vi.fn(),
}));

const renderGuard = (status: string | undefined) => {
    authState = {
        user: { uid: 'emp-1' },
        userData: { id: 'emp-1', role: 'employee', organizationId: 'org-1', status },
        isSuperAdmin: false,
        orgDeleted: false,
    };
    return render(
        <MemoryRouter>
            <AuthGuard requireAuth allowedRoles={['employee']}>
                <div>직원 화면</div>
            </AuthGuard>
        </MemoryRouter>,
    );
};

describe('AuthGuard — 재직 상태 차단', () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it('퇴사(resigned) 직원은 차단 화면을 본다', () => {
        renderGuard('resigned');
        expect(screen.getByText('퇴사 처리된 계정입니다')).toBeInTheDocument();
        expect(screen.queryByText('직원 화면')).not.toBeInTheDocument();
        expect(screen.getByRole('button', { name: '다른 기관으로 가입' })).toBeInTheDocument();
    });

    it('비활성(disabled) 직원은 기존처럼 차단 화면을 본다', () => {
        renderGuard('disabled');
        expect(screen.getByText('계정이 비활성화되었습니다')).toBeInTheDocument();
        expect(screen.queryByText('직원 화면')).not.toBeInTheDocument();
    });

    it.each(['on_leave', 'active', undefined])('상태 %s 는 차단하지 않는다', (status) => {
        renderGuard(status);
        expect(screen.getByText('직원 화면')).toBeInTheDocument();
    });
});
