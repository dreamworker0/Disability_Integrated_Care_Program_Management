/**
 * useEmployeeManager — 편집 폼의 재직 상태 전환과 Auth 회수/복구 연동
 *
 * 퇴사·비활성의 본체는 disableUser(claims 초기화 + refresh token 폐기 + Auth 계정 disable)이고,
 * 되돌리기의 본체는 reactivateUser 다. 예전 편집 폼은 disableUser 실패를 삼키고 status 만 기록했고,
 * '재직 중'으로 되돌릴 때는 reactivateUser 를 부르지 않았다 — 화면과 실제 접근 권한이 어긋난다.
 * 서버 호출이 성공한 뒤에만 상태를 기록하는지를 고정한다.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act, waitFor } from '@testing-library/react';
import type { User } from '../../types/user';

const mockCall = vi.fn();
vi.mock('firebase/functions', () => ({
    getFunctions: () => ({}),
    httpsCallable: (_fns: unknown, name: string) => (data: unknown) => mockCall(name, data),
}));

const mockGetMembers = vi.fn();
const mockUpdateUser = vi.fn();
const mockAddStatusLog = vi.fn();
const mockInvalidateMembers = vi.fn();
vi.mock('../../lib/firestore', () => ({
    invalidateOrganizationMembersCache: () => mockInvalidateMembers(),
    getOrganizationMembers: (...args: unknown[]) => mockGetMembers(...args),
    getOrganization: vi.fn(async () => null),
    getPreRegistered: vi.fn(async () => []),
    regenerateInviteCode: vi.fn(),
    updateUser: (...args: unknown[]) => mockUpdateUser(...args),
    addPreRegistered: vi.fn(),
    deletePreRegistered: vi.fn(),
    addEmployeeStatusLog: (...args: unknown[]) => mockAddStatusLog(...args),
}));

vi.mock('../../lib/firestore/classMatchings', () => ({
    getClassMatchings: vi.fn(async () => []),
    saveClassMatchings: vi.fn(),
}));

vi.mock('firebase/firestore', () => ({
    serverTimestamp: () => 'SERVER_TS',
}));

// userData 는 렌더마다 같은 참조여야 한다 (fetchData 의 useCallback 의존성 → 무한 리렌더 방지)
vi.mock('../../hooks/useAuth', () => {
    const authValue = { userData: { uid: 'admin1', organizationId: 'org1', name: 'Admin', email: 'admin@test.com' } };
    return { useAuth: () => authValue };
});

const mockShowToast = vi.fn();
vi.mock('../../hooks/useToast', () => {
    const value = { showToast: (...args: unknown[]) => mockShowToast(...args) };
    return { useToast: () => value };
});

vi.mock('../../hooks/useConfirm', () => {
    const value = { confirm: async () => true };
    return { useConfirm: () => value };
});

// 재시도 토스트 UI 는 관심사가 아니다 — 본문만 실행하고 예외는 삼킨다(실제 훅과 같은 계약).
vi.mock('../../hooks/useRetry', () => {
    const value = {
        runWithRetry: async (_key: string, fn: () => Promise<unknown>) => {
            try { return await fn(); } catch { return undefined; }
        },
    };
    return { default: () => value };
});

vi.mock('../../hooks/employeeManager/useDepartmentManager', () => ({
    useDepartmentManager: () => ({
        handleAddDepartment: vi.fn(), handleDeleteDepartment: vi.fn(), handleEditDepartment: vi.fn(),
    }),
}));

const mockCaptureError = vi.fn();
vi.mock('../../lib/sentry', () => ({
    captureError: (...args: unknown[]) => mockCaptureError(...args),
}));

vi.mock('../../lib/logger', () => ({
    logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() },
}));

vi.mock('../../lib/toast', () => ({
    toast: { error: vi.fn(), success: vi.fn() },
}));

import useEmployeeManager, { type MemberStatus } from '../../hooks/useEmployeeManager';

const member = (status: MemberStatus): User => ({
    id: 'emp1',
    name: '김직원',
    email: 'emp@test.com',
    role: 'employee',
    organizationId: 'org1',
    status,
} as User);

/** 대상 직원을 status 로 두고 편집 폼을 nextStatus 로 바꾼 뒤 저장한다. */
async function saveWithStatus(current: MemberStatus, nextStatus: MemberStatus) {
    mockGetMembers.mockResolvedValue([member(current)]);
    const { result } = renderHook(() => useEmployeeManager());
    await waitFor(() => expect(result.current.loading).toBe(false));

    act(() => { result.current.handleEditEmployee(member(current)); });
    act(() => { result.current.setEditForm(f => ({ ...f, status: nextStatus })); });
    await act(async () => { await result.current.handleSaveEdit('emp1'); });
    return result;
}

const callsTo = (name: string) => mockCall.mock.calls.filter(([n]) => n === name);

describe('useEmployeeManager — 편집 폼 재직 상태 전환', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mockCall.mockResolvedValue({ data: { success: true } });
        mockUpdateUser.mockResolvedValue(undefined);
        mockAddStatusLog.mockResolvedValue(undefined);
    });

    it('퇴사로 바꾸면 disableUser 가 성공한 뒤에 status 를 기록한다', async () => {
        await saveWithStatus('active', 'resigned');

        expect(callsTo('disableUser')).toEqual([['disableUser', { uid: 'emp1' }]]);
        expect(mockUpdateUser).toHaveBeenCalledWith('emp1', expect.objectContaining({ status: 'resigned' }));
        expect(mockCall.mock.invocationCallOrder[0]).toBeLessThan(mockUpdateUser.mock.invocationCallOrder[0]);
    });

    it('disableUser 가 실패하면 status·감사 로그를 기록하지 않고 오류를 알린다', async () => {
        mockCall.mockRejectedValue(Object.assign(new Error('internal'), { code: 'functions/internal' }));

        const result = await saveWithStatus('active', 'resigned');

        expect(mockUpdateUser).not.toHaveBeenCalled();
        expect(mockAddStatusLog).not.toHaveBeenCalled();
        expect(mockCaptureError).toHaveBeenCalledWith(expect.any(Error), expect.objectContaining({ context: 'useEmployeeManager:disableUser' }));
        expect(mockShowToast).toHaveBeenCalledWith(expect.stringContaining('계정 차단에 실패'), 'error');
        // 편집 상태를 유지해 관리자가 그대로 다시 저장할 수 있다
        expect(result.current.editingId).toBe('emp1');
    });

    it('퇴사 → 재직 중으로 되돌리면 reactivateUser 를 부른 뒤 status 를 기록한다', async () => {
        await saveWithStatus('resigned', 'active');

        expect(callsTo('reactivateUser')).toEqual([['reactivateUser', { uid: 'emp1' }]]);
        expect(callsTo('disableUser')).toHaveLength(0);
        expect(mockUpdateUser).toHaveBeenCalledWith('emp1', expect.objectContaining({ status: 'active' }));
        expect(mockCall.mock.invocationCallOrder[0]).toBeLessThan(mockUpdateUser.mock.invocationCallOrder[0]);
    });

    it('퇴사 → 휴직도 로그인이 풀려야 하므로 reactivateUser 를 부른다', async () => {
        await saveWithStatus('resigned', 'on_leave');

        expect(callsTo('reactivateUser')).toHaveLength(1);
        expect(mockUpdateUser).toHaveBeenCalledWith('emp1', expect.objectContaining({ status: 'on_leave' }));
    });

    it('reactivateUser 가 실패하면 status 를 기록하지 않는다 (화면만 재직 중이 되는 것 방지)', async () => {
        mockCall.mockRejectedValue(new Error('internal'));

        await saveWithStatus('disabled', 'active');

        expect(mockUpdateUser).not.toHaveBeenCalled();
        expect(mockAddStatusLog).not.toHaveBeenCalled();
        expect(mockCaptureError).toHaveBeenCalledWith(expect.any(Error), expect.objectContaining({ context: 'useEmployeeManager:reactivateUser' }));
        expect(mockShowToast).toHaveBeenCalledWith(expect.stringContaining('계정 차단 해제에 실패'), 'error');
    });

    it('재직 중 ↔ 휴직 전환은 Auth 계정과 무관하므로 콜러블을 부르지 않는다', async () => {
        await saveWithStatus('active', 'on_leave');

        expect(mockCall).not.toHaveBeenCalled();
        expect(mockUpdateUser).toHaveBeenCalledWith('emp1', expect.objectContaining({ status: 'on_leave' }));
    });

    it('상태가 그대로면(퇴사 → 퇴사) 콜러블을 다시 부르지 않는다', async () => {
        await saveWithStatus('resigned', 'resigned');

        expect(mockCall).not.toHaveBeenCalled();
        expect(mockUpdateUser).toHaveBeenCalledTimes(1);
    });
});

describe('useEmployeeManager — 계정 콜러블 뒤 직원 목록 캐시 무효화', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mockCall.mockResolvedValue({ data: { success: true } });
        mockAddStatusLog.mockResolvedValue(undefined);
    });

    async function renderWith(status: MemberStatus) {
        mockGetMembers.mockResolvedValue([member(status)]);
        const { result } = renderHook(() => useEmployeeManager());
        await waitFor(() => expect(result.current.loading).toBe(false));
        mockGetMembers.mockClear();
        return result;
    }

    it('비활성화(disableUser) 뒤 캐시를 비운 다음 목록을 다시 읽는다', async () => {
        const result = await renderWith('active');
        await act(async () => { await result.current.handleDeleteEmployee(member('active')); });

        expect(callsTo('disableUser')).toHaveLength(1);
        expect(mockInvalidateMembers).toHaveBeenCalledTimes(1);
        expect(mockGetMembers).toHaveBeenCalled();
        expect(mockInvalidateMembers.mock.invocationCallOrder[0]).toBeLessThan(mockGetMembers.mock.invocationCallOrder[0]);
    });

    it('재활성화(reactivateUser) 뒤에도 캐시를 비운 다음 목록을 다시 읽는다', async () => {
        const result = await renderWith('disabled');
        await act(async () => { await result.current.handleRestoreEmployee(member('disabled')); });

        expect(callsTo('reactivateUser')).toHaveLength(1);
        expect(mockInvalidateMembers).toHaveBeenCalledTimes(1);
        expect(mockInvalidateMembers.mock.invocationCallOrder[0]).toBeLessThan(mockGetMembers.mock.invocationCallOrder[0]);
    });

    it('콜러블이 실패해도 캐시는 비운다(서버 쪽 일부 반영 대비)', async () => {
        mockCall.mockRejectedValue(new Error('internal'));
        const result = await renderWith('active');
        await act(async () => { await result.current.handleDeleteEmployee(member('active')); });

        expect(mockInvalidateMembers).toHaveBeenCalledTimes(1);
    });
});
