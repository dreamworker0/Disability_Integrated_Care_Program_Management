import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act, waitFor } from '@testing-library/react';
import type { Beneficiary } from '../../types/beneficiary';

// 외부 의존성 Mock 설정
const mockGetBeneficiaries = vi.fn();
const mockAddBeneficiary = vi.fn();
const mockUpdateBeneficiary = vi.fn();
const mockDeleteBeneficiary = vi.fn();

vi.mock('../../lib/firestore/beneficiaries', () => ({
    getBeneficiaries: (...args: unknown[]) => mockGetBeneficiaries(...args),
    addBeneficiary: (...args: unknown[]) => mockAddBeneficiary(...args),
    updateBeneficiary: (...args: unknown[]) => mockUpdateBeneficiary(...args),
    deleteBeneficiary: (...args: unknown[]) => mockDeleteBeneficiary(...args),
}));

vi.mock('../../lib/firestore', () => ({
    getOrganization: vi.fn(async () => null),
}));

vi.mock('../../lib/firestore/cityHoursSettings', () => ({
    getCityHoursSettings: vi.fn(async () => []),
}));

vi.mock('../../lib/firestore/cityGroupTypeSettings', () => ({
    getCityGroupTypeSettings: vi.fn(async () => []),
}));

// userData 는 렌더마다 같은 참조여야 한다 (fetchData 의 useCallback 의존성 → 무한 리렌더 방지)
vi.mock('../../hooks/useAuth', () => {
    const authValue = { userData: { organizationId: 'org1', name: 'Admin', email: 'admin@test.com' } };
    return { useAuth: () => authValue };
});

const mockToastError = vi.fn();
const mockToastSuccess = vi.fn();
vi.mock('react-hot-toast', () => ({
    default: {
        error: (...args: unknown[]) => mockToastError(...args),
        success: (...args: unknown[]) => mockToastSuccess(...args),
    },
}));

vi.mock('../../lib/logger', () => ({
    logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() },
}));

vi.mock('../../store/useConfirmStore', () => ({
    useConfirmStore: (selector: (s: { confirm: () => Promise<boolean> }) => unknown) =>
        selector({ confirm: async () => true }),
}));

import { useBeneficiaryManager } from '../../hooks/useBeneficiaryManager';

const 종결된당사자: Beneficiary = {
    id: 'b1',
    orgId: 'org1',
    name: '김종결',
    birthDate: '2000-01-01',
    gender: '남',
    allottedHours: 132,
    disabilityType: '지적',
    registrationDate: '2026-01-01',
    endDate: '2026-07-31',
    isActive: false,
    history: [],
    createdAt: '2026-01-01',
    updatedAt: '2026-07-31',
};

const formEvent = { preventDefault: vi.fn() } as unknown as React.FormEvent;
const mouseEvent = { stopPropagation: vi.fn() } as unknown as React.MouseEvent;

/** 로딩이 끝난 훅 인스턴스 반환 */
const renderReadyHook = async () => {
    const view = renderHook(() => useBeneficiaryManager());
    await waitFor(() => expect(view.result.current.loading).toBe(false));
    return view;
};

// 종결일자 판정은 '오늘' 기준이므로 시계를 고정한다 (실제 날짜가 흘러도 결과가 바뀌지 않도록).
const TODAY = '2026-08-13';

describe('useBeneficiaryManager — 종결일자', () => {
    beforeEach(() => {
        vi.useFakeTimers({ shouldAdvanceTime: true });
        vi.setSystemTime(new Date(`${TODAY}T09:00:00`));
        vi.clearAllMocks();
        mockGetBeneficiaries.mockResolvedValue([종결된당사자]);
        mockAddBeneficiary.mockResolvedValue('new-id');
        mockUpdateBeneficiary.mockResolvedValue(undefined);
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    it('지난 종결일자를 넣고 저장하면 활성 체크와 무관하게 비활성으로 저장된다', async () => {
        const { result } = await renderReadyHook();

        act(() => result.current.handleAddNew());
        act(() => {
            result.current.setFormData(prev => ({
                ...prev,
                name: '홍길동',
                birthDate: '2000-01-01',
                registrationDate: '2026-01-01',
                endDate: '2026-07-31',
                isActive: true, // 폼에서 체크가 남아 있어도 훅이 강제로 내린다
            }));
        });
        await act(async () => { await result.current.handleSave(formEvent); });

        expect(mockAddBeneficiary).toHaveBeenCalledWith('org1', expect.objectContaining({
            endDate: '2026-07-31',
            isActive: false,
            history: [expect.objectContaining({ isActive: false })],
        }));
    });

    it('아직 오지 않은 종결일자(종결 예정)는 활성 상태를 유지한다 — 그날까지 기록 입력 가능', async () => {
        const { result } = await renderReadyHook();

        act(() => result.current.handleAddNew());
        act(() => {
            result.current.setFormData(prev => ({
                ...prev,
                name: '박예정',
                birthDate: '2000-01-01',
                registrationDate: '2026-01-01',
                endDate: '2026-08-31', // 오늘(2026-08-13) 이후
                isActive: true,
            }));
        });
        await act(async () => { await result.current.handleSave(formEvent); });

        expect(mockAddBeneficiary).toHaveBeenCalledWith('org1', expect.objectContaining({
            endDate: '2026-08-31',
            isActive: true,
        }));
    });

    it('종결일자가 비어 있으면 활성 상태가 그대로 저장된다', async () => {
        const { result } = await renderReadyHook();

        act(() => result.current.handleAddNew());
        act(() => {
            result.current.setFormData(prev => ({
                ...prev,
                name: '이활성',
                birthDate: '2000-01-01',
                registrationDate: '2026-01-01',
                endDate: '',
                isActive: true,
            }));
        });
        await act(async () => { await result.current.handleSave(formEvent); });

        expect(mockAddBeneficiary).toHaveBeenCalledWith('org1', expect.objectContaining({
            isActive: true,
        }));
    });

    it('종결일자가 등록일자보다 빠르면 저장하지 않는다', async () => {
        const { result } = await renderReadyHook();

        act(() => result.current.handleAddNew());
        act(() => {
            result.current.setFormData(prev => ({
                ...prev,
                name: '홍길동',
                birthDate: '2000-01-01',
                registrationDate: '2026-03-01',
                endDate: '2026-01-01',
            }));
        });
        await act(async () => { await result.current.handleSave(formEvent); });

        expect(mockAddBeneficiary).not.toHaveBeenCalled();
        expect(mockToastError).toHaveBeenCalledWith('종결일자는 등록일자보다 빠를 수 없습니다.');
    });

    it('종결된 당사자는 목록 토글로 다시 활성화할 수 없다', async () => {
        const { result } = await renderReadyHook();

        await act(async () => { await result.current.handleToggleActive(종결된당사자, mouseEvent); });

        expect(mockUpdateBeneficiary).not.toHaveBeenCalled();
        expect(mockToastError).toHaveBeenCalled();
    });

    it('추가정보 수정에서 지난 종결일자를 넣으면 비활성으로 저장되고 이력에도 비활성으로 남는다', async () => {
        const 활성당사자: Beneficiary = { ...종결된당사자, id: 'b2', endDate: '', isActive: true };
        mockGetBeneficiaries.mockResolvedValue([활성당사자]);
        const { result } = await renderReadyHook();

        act(() => result.current.handleEditAdditional(활성당사자));
        act(() => {
            result.current.setAdditionalFormData(prev => ({ ...prev, endDate: '2026-08-01', isActive: true }));
        });
        await act(async () => { await result.current.handleSaveAdditional(formEvent); });

        expect(mockUpdateBeneficiary).toHaveBeenCalledWith('b2', expect.objectContaining({
            endDate: '2026-08-01',
            isActive: false,
            history: [expect.objectContaining({ isActive: false })],
        }));
    });

    it('종결 예정(미래 종결일자)인 당사자는 목록 토글로 계속 상태를 바꿀 수 있다', async () => {
        const 종결예정: Beneficiary = { ...종결된당사자, id: 'b3', endDate: '2026-08-31', isActive: true };
        mockGetBeneficiaries.mockResolvedValue([종결예정]);
        const { result } = await renderReadyHook();

        await act(async () => { await result.current.handleToggleActive(종결예정, mouseEvent); });

        expect(mockUpdateBeneficiary).toHaveBeenCalledWith('b3', expect.objectContaining({ isActive: false }));
    });
});
