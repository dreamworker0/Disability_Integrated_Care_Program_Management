import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';

let mockOrgId: string | undefined = 'org1';
vi.mock('../../../hooks/useAuth', () => ({
    useAuth: () => ({ userData: mockOrgId ? { organizationId: mockOrgId, id: 'admin1' } : null }),
}));

import { useNewProgramGate } from '../../../hooks/activityPlanManager/useNewProgramGate';
import { ActivityPlanSchema, ActivityPlanFormDataSchema } from '../../../types/activityPlan';

// 이전에 저장됐던 계획 — '승마'는 삭제된 프로그램이지만 분류(외부/체험)를 계획에 남겼다
const plans = [
    ActivityPlanSchema.parse({
        id: 'p1', date: '2026-08-01', program: '승마',
        programMainCategory: '외부', programMidCategory: '체험',
    }),
];
const knownProgramNames = new Set(['미술']);

const renderGate = () => renderHook(() => useNewProgramGate({ plans, knownProgramNames }));

describe('useNewProgramGate', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mockOrgId = 'org1';
    });

    it('전부 등록된 프로그램이면 모달 없이 즉시 저장을 실행한다', async () => {
        const exec = vi.fn().mockResolvedValue(undefined);
        const { result } = renderGate();

        await act(async () => {
            result.current.checkAndSubmit(
                [ActivityPlanFormDataSchema.parse({ date: '2026-08-03', program: '미술' })],
                exec,
            );
        });

        expect(exec).toHaveBeenCalledTimes(1);
        expect(result.current.newProgramModalOpen).toBe(false);
        expect(result.current.submitCallback).toBeNull();
    });

    it('신규 프로그램이 있으면 저장을 보류하고 확인 모달을 연다 — 계획에 남은 분류로 복원한다', async () => {
        const exec = vi.fn().mockResolvedValue(undefined);
        const { result } = renderGate();

        await act(async () => {
            result.current.checkAndSubmit(
                [
                    ActivityPlanFormDataSchema.parse({ date: '2026-08-03', program: '승마' }),
                    ActivityPlanFormDataSchema.parse({ date: '2026-08-03', program: '미술' }),
                ],
                exec,
            );
        });

        expect(exec).not.toHaveBeenCalled();
        expect(result.current.newProgramModalOpen).toBe(true);
        // 삭제된 프로그램이 계획에 남긴 대분류/중분류(외부/체험)로 복원
        expect(result.current.pendingNewPrograms).toEqual([
            { subCategory: '승마', mainCategory: '외부', midCategory: '체험' },
        ]);
        // 보류된 저장 콜백이 원본 그대로 저장돼 있어 모달 확인 후 실행 가능하다
        expect(result.current.submitCallback).toBe(exec);
    });

    it('복원할 분류가 없는 신규 프로그램은 기타로 기본 설정한다', async () => {
        const { result } = renderGate();

        await act(async () => {
            result.current.checkAndSubmit(
                [ActivityPlanFormDataSchema.parse({ date: '2026-08-03', program: '새프로그램' })],
                vi.fn().mockResolvedValue(undefined),
            );
        });

        expect(result.current.pendingNewPrograms).toEqual([
            { subCategory: '새프로그램', mainCategory: '기타', midCategory: '' },
        ]);
    });

    it('orgId 가 없으면 아무것도 하지 않는다', async () => {
        mockOrgId = undefined;
        const exec = vi.fn().mockResolvedValue(undefined);
        const { result } = renderGate();

        await act(async () => {
            result.current.checkAndSubmit(
                [ActivityPlanFormDataSchema.parse({ date: '2026-08-03', program: '미술' })],
                exec,
            );
        });

        expect(exec).not.toHaveBeenCalled();
        expect(result.current.newProgramModalOpen).toBe(false);
    });
});
