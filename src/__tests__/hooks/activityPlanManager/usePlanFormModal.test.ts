import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';

vi.mock('../../../hooks/useAuth', () => ({
    useAuth: () => ({ userData: { organizationId: 'org1', id: 'admin1' } }),
}));

const mockConfirm = vi.fn();
vi.mock('../../../store/useConfirmStore', () => ({
    useConfirmStore: (selector: (s: { confirm: typeof mockConfirm }) => unknown) =>
        selector({ confirm: mockConfirm }),
}));

const mockToastSuccess = vi.fn();
const mockToastError = vi.fn();
vi.mock('../../../lib/toast', () => ({
    default: {
        success: (...args: unknown[]) => mockToastSuccess(...args),
        error: (...args: unknown[]) => mockToastError(...args),
    },
}));

const mockAddActivityPlan = vi.fn();
const mockUpdateActivityPlan = vi.fn();
const mockDeleteActivityPlan = vi.fn();
vi.mock('../../../lib/firestore/activityPlans', () => ({
    addActivityPlan: (...args: unknown[]) => mockAddActivityPlan(...args),
    updateActivityPlan: (...args: unknown[]) => mockUpdateActivityPlan(...args),
    deleteActivityPlan: (...args: unknown[]) => mockDeleteActivityPlan(...args),
}));

vi.mock('../../../lib/logger', () => ({
    logger: { error: vi.fn() },
}));

import { usePlanFormModal } from '../../../hooks/activityPlanManager/usePlanFormModal';
import { ActivityPlanSchema } from '../../../types/activityPlan';
import type { ProgramCategory } from '../../../lib/activityPlanProgramCategory';

const groupPlan = ActivityPlanSchema.parse({
    id: 'p1', date: '2026-08-03', group: '해바라기', program: '미술',
    timeSlot: '오전', beneficiaryId: 'b1', staffUid: 's1',
});
const plans = [groupPlan];
const programCategoryMap = new Map<string, ProgramCategory>([['미술', { main: '내부', mid: '창작' }]]);

const mouseEvent = () => ({ stopPropagation: vi.fn() } as unknown as React.MouseEvent);
const formEvent = () => ({ preventDefault: vi.fn() } as unknown as React.FormEvent);

const refetchDates = vi.fn().mockResolvedValue(undefined);
// 기본은 게이트 통과(즉시 실행) — 게이트 위임 여부 자체를 검증할 때만 별도 mock 사용
const checkAndSubmit = vi.fn((_plans: unknown, exec: () => Promise<void>) => { exec(); });

const renderModal = () =>
    renderHook(() => usePlanFormModal({ plans, programCategoryMap, refetchDates, checkAndSubmit }));

describe('usePlanFormModal', () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it('종결일자 이후 날짜에는 개인 계획을 저장하지 않는다', async () => {
        const 종결당사자 = { id: 'b1', name: '김종결', endDate: '2026-08-15', isActive: false } as never;
        const { result } = renderHook(() => usePlanFormModal({
            plans, beneficiaries: [종결당사자], programCategoryMap, refetchDates, checkAndSubmit,
        }));

        act(() => {
            result.current.setFormData({
                ...result.current.formData,
                date: '2026-08-16', // 종결 다음 날
                beneficiaryId: 'b1', staffUid: 's1',
            });
        });
        await act(async () => {
            await result.current.handleSubmit(formEvent());
        });

        expect(mockAddActivityPlan).not.toHaveBeenCalled();
        expect(mockToastError).toHaveBeenCalledWith(
            '김종결 이용자는 2026-08-15에 종결되어 이후 날짜에는 계획을 등록할 수 없습니다.'
        );
    });

    it('종결일자 당일까지는 개인 계획을 저장할 수 있다', async () => {
        mockAddActivityPlan.mockResolvedValue('new-id');
        const 종결당사자 = { id: 'b1', name: '김종결', endDate: '2026-08-15', isActive: false } as never;
        const { result } = renderHook(() => usePlanFormModal({
            plans, beneficiaries: [종결당사자], programCategoryMap, refetchDates, checkAndSubmit,
        }));

        act(() => {
            result.current.setFormData({
                ...result.current.formData,
                date: '2026-08-15',
                beneficiaryId: 'b1', staffUid: 's1',
            });
        });
        await act(async () => {
            await result.current.handleSubmit(formEvent());
        });

        expect(mockAddActivityPlan).toHaveBeenCalledTimes(1);
    });

    it('당사자 미선택이면 저장하지 않고 에러 토스트를 띄운다', async () => {
        const { result } = renderModal();

        await act(async () => {
            await result.current.handleSubmit(formEvent());
        });

        expect(mockToastError).toHaveBeenCalledWith('당사자를 선택해주세요.');
        expect(mockAddActivityPlan).not.toHaveBeenCalled();
    });

    it('1:1 등록 시 그룹 전용 필드를 제거하고 저장한다 — 신규 프로그램 게이트를 거치지 않는다', async () => {
        mockAddActivityPlan.mockResolvedValue('new-id');
        const { result } = renderModal();

        act(() => {
            result.current.setFormData({
                ...result.current.formData,
                beneficiaryId: 'b1', staffUid: 's1',
                group: '해바라기', program: '미술', timeSlot: '오전',
            });
        });
        await act(async () => {
            await result.current.handleSubmit(formEvent());
        });

        expect(checkAndSubmit).not.toHaveBeenCalled();
        expect(mockAddActivityPlan).toHaveBeenCalledTimes(1);
        const [orgId, userId, saved] = mockAddActivityPlan.mock.calls[0];
        expect(orgId).toBe('org1');
        expect(userId).toBe('admin1');
        expect(saved).not.toHaveProperty('group');
        expect(saved).not.toHaveProperty('program');
        expect(saved).not.toHaveProperty('timeSlot');
        expect(saved).toMatchObject({ beneficiaryId: 'b1', staffUid: 's1', startTime: '09:00', endTime: '12:00' });
        expect(result.current.isModalOpen).toBe(false);
        expect(mockToastSuccess).toHaveBeenCalledWith('일정이 등록되었습니다.');
        expect(refetchDates).toHaveBeenCalledWith([saved.date, undefined]);
    });

    it('그룹 계획 수정: 편집 진입 → 게이트를 거쳐 1:1 전용 필드 없이 분류가 채워진 채 저장한다', async () => {
        mockUpdateActivityPlan.mockResolvedValue(undefined);
        const { result } = renderModal();

        act(() => {
            result.current.handleEditPlan(mouseEvent(), groupPlan);
        });
        expect(result.current.isModalOpen).toBe(true);
        expect(result.current.editingId).toBe('p1');
        expect(result.current.planType).toBe('group');

        await act(async () => {
            await result.current.handleSubmit(formEvent());
        });

        expect(checkAndSubmit).toHaveBeenCalledTimes(1);
        expect(mockUpdateActivityPlan).toHaveBeenCalledTimes(1);
        const [editId, saved] = mockUpdateActivityPlan.mock.calls[0];
        expect(editId).toBe('p1');
        expect(saved).not.toHaveProperty('startTime');
        expect(saved).not.toHaveProperty('endTime');
        expect(saved).not.toHaveProperty('activityType');
        // 저장 직전 분류 denormalize
        expect(saved).toMatchObject({ program: '미술', programMainCategory: '내부', programMidCategory: '창작' });
        expect(mockToastSuccess).toHaveBeenCalledWith('일정이 수정되었습니다.');
        // 날짜를 바꾸지 않은 수정 — 새 날짜와 원래 날짜 모두 전달된다
        expect(refetchDates).toHaveBeenCalledWith(['2026-08-03', '2026-08-03']);
    });

    it('삭제는 confirm 을 거치고, 취소하면 삭제하지 않는다', async () => {
        mockConfirm.mockResolvedValue(false);
        const { result } = renderModal();

        await act(async () => {
            await result.current.handleDeletePlan(mouseEvent(), 'p1');
        });

        expect(mockDeleteActivityPlan).not.toHaveBeenCalled();
    });

    it('삭제 확인 시 삭제 후 해당 날짜만 부분 재조회한다', async () => {
        mockConfirm.mockResolvedValue(true);
        mockDeleteActivityPlan.mockResolvedValue(undefined);
        const { result } = renderModal();

        await act(async () => {
            await result.current.handleDeletePlan(mouseEvent(), 'p1');
        });

        expect(mockDeleteActivityPlan).toHaveBeenCalledWith('p1');
        expect(mockToastSuccess).toHaveBeenCalledWith('일정이 삭제되었습니다.');
        expect(refetchDates).toHaveBeenCalledWith(['2026-08-03']);
    });
});
