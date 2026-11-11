import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, waitFor, act } from '@testing-library/react';

/**
 * 응답 순서 경합 — 직원 대시보드에서 날짜를 빠르게 넘기면 이전 날짜 요청이 나중에 끝나
 * 새 날짜의 계획·기록을 덮어썼다. 최신 요청의 결과만 남아야 한다.
 */

const mockUserData = { id: 'u1', uid: 'u1', role: 'employee', organizationId: 'org1' };
vi.mock('../../hooks/useAuth', () => ({
    useAuth: () => ({ userData: mockUserData }),
}));

const mockFetchMonthlyOrgData = vi.fn();
vi.mock('../../lib/firestore/monthlyOrgData', () => ({
    fetchMonthlyOrgData: (...args: unknown[]) => mockFetchMonthlyOrgData(...args),
}));
const mockGetRecords = vi.fn();
vi.mock('../../lib/firestore/activityRecords', () => ({
    getActivityRecordsByBeneficiariesAndDate: (...args: unknown[]) => mockGetRecords(...args),
}));
vi.mock('../../lib/firestore/users', () => ({ getOrganizationMembers: vi.fn(async () => []) }));
const mockToastError = vi.fn();
vi.mock('../../lib/toast', () => ({ toast: { error: (...a: unknown[]) => mockToastError(...a) } }));
vi.mock('../../lib/logger', () => ({ logger: { error: vi.fn() } }));

import { useTodayDashboard } from '../../hooks/useTodayDashboard';

const matchings = [{ id: 'm1', beneficiaryId: 'b1', group: 'A', staffIds: ['u1'] }];
const monthData = (plans: unknown[]) => ({
    plans, beneficiaries: [{ id: 'b1', name: '홍길동' }], classMatchings: matchings,
    holidays: {}, templates: [], monthlyActivities: [],
});
const plan = (date: string) => ({ id: `p-${date}`, date, group: 'A', clientId: 'b1', timeSlot: '오전프', startTime: '10:00' });

describe('useTodayDashboard — 늦게 온 이전 응답 무시', () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it('이전 날짜의 기록 조회가 늦게 끝나도 새 날짜의 계획·기록이 남는다', async () => {
        // 두 날짜 모두 같은 달 — 월 묶음은 즉시, 그날 기록 조회만 날짜별로 지연시킨다
        mockFetchMonthlyOrgData.mockResolvedValue(monthData([plan('2026-07-01'), plan('2026-07-02')]));
        let resolveOld!: (v: unknown) => void;
        mockGetRecords.mockImplementation((_org: string, _ids: string[], date: string) => {
            if (date === '2026-07-01') return new Promise(r => { resolveOld = r; });
            return Promise.resolve([{ id: 'r-new', date }]);
        });

        const { result, rerender } = renderHook(({ d }) => useTodayDashboard(d), {
            initialProps: { d: new Date(2026, 6, 1) },
        });
        // 이전 요청이 기록 조회(두 번째 await)에 들어간 뒤에 날짜를 바꾼다
        await waitFor(() => expect(mockGetRecords).toHaveBeenCalledTimes(1));
        rerender({ d: new Date(2026, 6, 2) });

        await waitFor(() => expect(result.current.isLoading).toBe(false));
        expect(result.current.plans.map(p => p.id)).toEqual(['p-2026-07-02']);
        expect(result.current.todayRecords.map(r => r.id)).toEqual(['r-new']);

        await act(async () => { resolveOld([{ id: 'r-old', date: '2026-07-01' }]); });
        expect(result.current.plans.map(p => p.id)).toEqual(['p-2026-07-02']);
        expect(result.current.todayRecords.map(r => r.id)).toEqual(['r-new']);
        expect(result.current.isLoading).toBe(false);
    });

    it('이전 달 묶음 조회가 늦게 끝나도 새 달 계획을 덮어쓰지 않는다', async () => {
        let resolveOld!: (v: unknown) => void;
        mockFetchMonthlyOrgData.mockImplementation((_org: string, ym: string) => {
            if (ym === '2026-06') return new Promise(r => { resolveOld = r; });
            return Promise.resolve(monthData([plan('2026-07-01')]));
        });
        mockGetRecords.mockResolvedValue([]);

        const { result, rerender } = renderHook(({ d }) => useTodayDashboard(d), {
            initialProps: { d: new Date(2026, 5, 30) },
        });
        rerender({ d: new Date(2026, 6, 1) });
        await waitFor(() => expect(result.current.isLoading).toBe(false));
        expect(result.current.plans.map(p => p.id)).toEqual(['p-2026-07-01']);

        await act(async () => { resolveOld(monthData([plan('2026-06-30')])); });
        expect(result.current.plans.map(p => p.id)).toEqual(['p-2026-07-01']);
        // 뒤처진 요청은 기록 조회까지 가지 않는다
        expect(mockGetRecords).toHaveBeenCalledTimes(1);
    });

    it('뒤처진 요청의 실패는 오류 토스트를 띄우지 않는다', async () => {
        let rejectOld!: (e: unknown) => void;
        mockFetchMonthlyOrgData.mockImplementation((_org: string, ym: string) => {
            if (ym === '2026-06') return new Promise((_, rej) => { rejectOld = rej; });
            return Promise.resolve(monthData([plan('2026-07-01')]));
        });
        mockGetRecords.mockResolvedValue([]);

        const { result, rerender } = renderHook(({ d }) => useTodayDashboard(d), {
            initialProps: { d: new Date(2026, 5, 30) },
        });
        rerender({ d: new Date(2026, 6, 1) });
        await waitFor(() => expect(result.current.isLoading).toBe(false));

        await act(async () => { rejectOld(new Error('unavailable')); });
        expect(mockToastError).not.toHaveBeenCalled();
        expect(result.current.plans.map(p => p.id)).toEqual(['p-2026-07-01']);
    });
});
