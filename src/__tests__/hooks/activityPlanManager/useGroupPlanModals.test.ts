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

const mockReplaceBatch = vi.fn();
const mockUpsertCommonBatch = vi.fn();
vi.mock('../../../lib/firestore/activityPlans', () => ({
    replaceGroupActivityPlansBatch: (...args: unknown[]) => mockReplaceBatch(...args),
    upsertCommonSlotActivityPlansBatch: (...args: unknown[]) => mockUpsertCommonBatch(...args),
}));

vi.mock('../../../lib/logger', () => ({
    logger: { error: vi.fn() },
}));

import { useGroupPlanModals } from '../../../hooks/activityPlanManager/useGroupPlanModals';
import { ActivityPlanSchema, type ActivityPlanFormData } from '../../../types/activityPlan';
import { ClassMatchingSchema } from '../../../types/classMatching';
import { BeneficiaryMonthlyActivitySchema } from '../../../types/beneficiaryMonthlyActivity';
import type { DailyPlanTemplate } from '../../../types/dailyPlanTemplate';
import type { ProgramCategory } from '../../../lib/activityPlanProgramCategory';

// ── 픽스처: 해바라기반 2명(계획틀 T1), 민들레반 1명(계획틀 T2) ──
const template: DailyPlanTemplate = {
    id: 'T1', orgId: 'org1', label: '기본형',
    slots: [
        { id: 'sl1', name: '오전', startTime: '09:00', endTime: '12:00' },
        { id: 'sl2', name: '오후', startTime: '13:00', endTime: '16:00' },
    ],
    createdAt: '', updatedAt: '',
};
const classMatchings = [
    ClassMatchingSchema.parse({ id: 'm1', group: '해바라기', beneficiaryId: 'b1' }),
    ClassMatchingSchema.parse({ id: 'm2', group: '해바라기', beneficiaryId: 'b2' }),
    ClassMatchingSchema.parse({ id: 'm3', group: '민들레', beneficiaryId: 'b3' }),
];
const beneficiaryActivities = [
    BeneficiaryMonthlyActivitySchema.parse({ id: 'a1', beneficiaryId: 'b1', dailyPlanTemplateId: 'T1' }),
    BeneficiaryMonthlyActivitySchema.parse({ id: 'a2', beneficiaryId: 'b2', dailyPlanTemplateId: 'T1' }),
    BeneficiaryMonthlyActivitySchema.parse({ id: 'a3', beneficiaryId: 'b3', dailyPlanTemplateId: 'T2' }),
];
// 기존 저장 계획: 계획틀 슬롯(오전) 1건 + 계획틀 밖 슬롯(저녁) 1건
const plans = [
    ActivityPlanSchema.parse({
        id: 'p1', date: '2026-08-03', group: '해바라기', beneficiaryId: 'b1',
        timeSlot: '오전', program: '미술',
    }),
    ActivityPlanSchema.parse({
        id: 'p2', date: '2026-08-03', group: '해바라기', beneficiaryId: 'b1',
        timeSlot: '저녁', program: '요리', startTime: '17:00', endTime: '18:00',
    }),
];
const programCategoryMap = new Map<string, ProgramCategory>([['미술', { main: '내부', mid: '창작' }]]);

const mouseEvent = () => ({ stopPropagation: vi.fn() } as unknown as React.MouseEvent);
const formEvent = () => ({ preventDefault: vi.fn() } as unknown as React.FormEvent);
const targetDate = new Date('2026-08-03T00:00:00');

const refetchDates = vi.fn().mockResolvedValue(undefined);
const checkAndSubmit = vi.fn((_plans: ActivityPlanFormData[], exec: () => Promise<void>) => { exec(); });

const renderModals = () =>
    renderHook(() => useGroupPlanModals({
        plans, classMatchings, beneficiaryActivities,
        dailyPlanTemplatesData: [template],
        programCategoryMap, refetchDates, checkAndSubmit,
    }));

describe('useGroupPlanModals', () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it('반 클릭 시 계획틀 슬롯을 기존 계획으로 채우고, 계획틀 밖 슬롯은 임의 슬롯으로 시드한다', () => {
        const { result } = renderModals();

        act(() => {
            result.current.handleGroupClick(mouseEvent(), targetDate, '해바라기');
        });

        expect(result.current.isGroupModalOpen).toBe(true);
        expect(result.current.selectedGroupModal).toMatchObject({ group: '해바라기' });
        expect(result.current.groupFormData).toEqual({ T1: { '오전': '미술', '오후': '' } });
        // 저녁 슬롯은 계획틀에 없으므로 임의 슬롯으로 시드 — 시드하지 않으면 저장 시 유실된다
        expect(result.current.groupCustomSlots['T1']).toHaveLength(1);
        expect(result.current.groupCustomSlots['T1'][0]).toMatchObject({
            name: '저녁', program: '요리', startTime: '17:00', endTime: '18:00',
        });
    });

    it('반 저장 시 계획틀 슬롯·임의 슬롯을 반 전체 인원으로 확장하고 분류를 채워 교체 저장한다', async () => {
        mockReplaceBatch.mockResolvedValue(undefined);
        const { result } = renderModals();

        act(() => {
            result.current.handleGroupClick(mouseEvent(), targetDate, '해바라기');
        });
        await act(async () => {
            await result.current.handleGroupSubmit(formEvent());
        });

        expect(checkAndSubmit).toHaveBeenCalledTimes(1);
        expect(mockReplaceBatch).toHaveBeenCalledTimes(1);
        const [orgId, dateStr, group, saved, userId] =
            mockReplaceBatch.mock.calls[0] as [string, string, string, ActivityPlanFormData[], string];
        expect([orgId, dateStr, group, userId]).toEqual(['org1', '2026-08-03', '해바라기', 'admin1']);
        // T1 인원 2명 × (오전 '미술' + 임의 슬롯 '저녁') = 4건 (빈 '오후' 슬롯은 제외)
        expect(saved).toHaveLength(4);
        expect(saved.filter(p => p.timeSlot === '오전' && p.program === '미술')).toHaveLength(2);
        // 임의 슬롯은 자체 시작·종료 시간을 유지한다
        expect(saved.filter(p => p.timeSlot === '저녁')).toMatchObject([
            { program: '요리', startTime: '17:00', endTime: '18:00', beneficiaryId: 'b1' },
            { program: '요리', startTime: '17:00', endTime: '18:00', beneficiaryId: 'b2' },
        ]);
        // 저장 직전 분류 denormalize ('요리'는 분류표에 없어 그대로)
        expect(saved.find(p => p.program === '미술')).toMatchObject({
            programMainCategory: '내부', programMidCategory: '창작',
        });
        expect(saved.find(p => p.program === '요리')).not.toHaveProperty('programMainCategory');
        expect(refetchDates).toHaveBeenCalledWith(['2026-08-03']);
    });

    it('일정 초기화는 confirm 후 빈 배열로 교체하고 폼 상태를 비운다', async () => {
        mockConfirm.mockResolvedValue(true);
        mockReplaceBatch.mockResolvedValue(undefined);
        const { result } = renderModals();

        act(() => {
            result.current.handleGroupClick(mouseEvent(), targetDate, '해바라기');
        });
        await act(async () => {
            await result.current.handleGroupClear();
        });

        expect(mockReplaceBatch).toHaveBeenCalledWith('org1', '2026-08-03', '해바라기', [], 'admin1');
        expect(result.current.groupFormData).toEqual({});
        expect(result.current.groupCustomSlots).toEqual({});
        expect(mockToastSuccess).toHaveBeenCalledWith('일정이 초기화되었습니다.');
        expect(refetchDates).toHaveBeenCalledWith(['2026-08-03']);
    });

    it('공통 일정: 선택한 계획틀 적용 당사자가 없으면 저장하지 않는다', async () => {
        const { result } = renderModals();

        await act(async () => {
            await result.current.handleCommonInputSubmit(targetDate, 'T9', ['오전'], '미술');
        });

        expect(mockToastError).toHaveBeenCalledWith('선택한 하루 계획틀이 적용된 당사자가 없습니다.');
        expect(mockUpsertCommonBatch).not.toHaveBeenCalled();
    });

    it('공통 일정: 계획틀 적용 당사자 전체에 분류와 함께 upsert 한다', async () => {
        mockUpsertCommonBatch.mockResolvedValue(undefined);
        const { result } = renderModals();

        await act(async () => {
            await result.current.handleCommonInputSubmit(targetDate, 'T1', ['오전', '오후'], '미술');
        });

        expect(checkAndSubmit).toHaveBeenCalledTimes(1);
        expect(mockUpsertCommonBatch).toHaveBeenCalledWith(
            'org1',
            '2026-08-03',
            ['오전', '오후'],
            '미술',
            'admin1',
            [
                { group: '해바라기', beneficiaryId: 'b1' },
                { group: '해바라기', beneficiaryId: 'b2' },
            ],
            { programMainCategory: '내부', programMidCategory: '창작' },
        );
        expect(result.current.isCommonModalOpen).toBe(false);
        expect(refetchDates).toHaveBeenCalledWith(['2026-08-03']);
    });
});
