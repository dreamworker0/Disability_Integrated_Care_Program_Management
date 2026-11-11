/**
 * useDepartmentManager — 부서명 수정이 소속 직원 갱신을 users.ts 경유(updateUsersDepartment)로 해서
 * 직원 목록 캐시 무효화를 거친 뒤 목록을 다시 읽는지 고정한다. 예전에는 훅이 writeBatch 를 직접 써
 * organizationMembers_ 캐시가 그대로 남아, 직후 fetchData 가 옛 부서명을 다시 그렸다.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import type { User } from '../../types/user';
import type { Organization } from '../../types/organization';

const mockUpdateUsersDepartment = vi.fn();
const mockUpdateOrganization = vi.fn();
vi.mock('../../lib/firestore', () => ({
    updateUsersDepartment: (...args: unknown[]) => mockUpdateUsersDepartment(...args),
    updateOrganization: (...args: unknown[]) => mockUpdateOrganization(...args),
}));

import { useDepartmentManager } from '../../hooks/employeeManager/useDepartmentManager';

const emp = (id: string, department: string) => ({ id, name: id, department } as User);

function setup(overrides: { employees?: User[]; disabledEmployees?: User[] } = {}) {
    const fetchData = vi.fn().mockResolvedValue(undefined);
    const setOrganization = vi.fn();
    const showToast = vi.fn();
    const { result } = renderHook(() => useDepartmentManager({
        orgId: 'org1',
        organization: { id: 'org1', departments: ['총무', '사업'] } as Organization,
        setOrganization,
        employees: overrides.employees ?? [],
        disabledEmployees: overrides.disabledEmployees ?? [],
        runWithRetry: (async (_key: string, fn: () => Promise<unknown>) => fn()) as never,
        showToast,
        confirm: (async () => true) as never,
        fetchData,
    }));
    return { result, fetchData, setOrganization, showToast };
}

describe('useDepartmentManager.handleEditDepartment', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mockUpdateUsersDepartment.mockResolvedValue(undefined);
        mockUpdateOrganization.mockResolvedValue(undefined);
    });

    it('재직·비활성 직원 중 옛 부서 소속만 users.ts 경유로 바꾼 뒤 목록을 다시 읽는다', async () => {
        const { result, fetchData } = setup({
            employees: [emp('u1', '총무'), emp('u2', '사업')],
            disabledEmployees: [emp('u3', '총무')],
        });

        await act(async () => { await result.current.handleEditDepartment('총무', '행정'); });

        expect(mockUpdateUsersDepartment).toHaveBeenCalledWith(['u1', 'u3'], '행정');
        expect(mockUpdateOrganization).toHaveBeenCalledWith('org1', { departments: ['행정', '사업'] });
        expect(fetchData).toHaveBeenCalledTimes(1);
        expect(mockUpdateUsersDepartment.mock.invocationCallOrder[0]).toBeLessThan(fetchData.mock.invocationCallOrder[0]);
    });

    it('소속 직원이 없어도 부서명 수정은 진행된다', async () => {
        const { result } = setup();
        await act(async () => { await result.current.handleEditDepartment('사업', '돌봄'); });

        expect(mockUpdateUsersDepartment).toHaveBeenCalledWith([], '돌봄');
        expect(mockUpdateOrganization).toHaveBeenCalledWith('org1', { departments: ['총무', '돌봄'] });
    });
});
