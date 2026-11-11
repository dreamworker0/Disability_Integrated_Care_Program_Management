import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';

let mockOrgId: string | undefined = 'org1';
const mockSignOut = vi.fn();
vi.mock('../../../hooks/useAuth', () => ({
    useAuth: () => ({
        userData: mockOrgId ? { organizationId: mockOrgId, id: 'admin1' } : null,
        signOut: mockSignOut,
    }),
}));

const mockToastSuccess = vi.fn();
const mockToastError = vi.fn();
vi.mock('../../../lib/toast', () => ({
    default: {
        success: (...args: unknown[]) => mockToastSuccess(...args),
        error: (...args: unknown[]) => mockToastError(...args),
    },
}));

const mockLoggerError = vi.fn();
vi.mock('../../../lib/logger', () => ({
    logger: { error: (...args: unknown[]) => mockLoggerError(...args) },
}));

// fetchMonthlyOrgData 는 옵션에 따라 static / monthly(서버) / monthly(로컬 캐시) 세 갈래로 나눠 검증한다
const mockFetchStatic = vi.fn();
const mockFetchMonthlyServer = vi.fn();
const mockFetchMonthlyCache = vi.fn();
const mockPeek = vi.fn();
const mockInvalidateSnapshot = vi.fn();
vi.mock('../../../lib/firestore/monthlyOrgData', () => ({
    fetchMonthlyOrgData: (
        orgId: string,
        yearMonth: string,
        opts: { beneficiaries?: boolean },
        fetchOpts?: { source?: 'server' | 'cache' },
    ) => {
        if (opts.beneficiaries) return mockFetchStatic(orgId, yearMonth, opts);
        if (fetchOpts?.source === 'cache') return mockFetchMonthlyCache(orgId, yearMonth, opts);
        return mockFetchMonthlyServer(orgId, yearMonth, opts);
    },
    peekMonthlyOrgData: (...args: unknown[]) => mockPeek(...args),
    invalidateMonthlyOrgDataSnapshot: (...args: unknown[]) => mockInvalidateSnapshot(...args),
}));

const mockGetActivityPlansByDate = vi.fn();
vi.mock('../../../lib/firestore/activityPlans', () => ({
    getActivityPlansByDate: (...args: unknown[]) => mockGetActivityPlansByDate(...args),
}));

const mockGetDailyPlanTemplates = vi.fn();
vi.mock('../../../lib/firestore/dailyPlanTemplates', () => ({
    getDailyPlanTemplates: (...args: unknown[]) => mockGetDailyPlanTemplates(...args),
}));

// useScheduleExclusion(실제 훅)이 읽는 설정 이력 — 기본은 이력 없음(기관 레거시 필드 폴백)
const mockGetScheduleSettings = vi.fn();
vi.mock('../../../lib/firestore/scheduleSettings', () => ({
    getScheduleSettings: (...args: unknown[]) => mockGetScheduleSettings(...args),
}));

import { useActivityPlanData } from '../../../hooks/activityPlanManager/useActivityPlanData';
import { localCache } from '../../../lib/localCache';
import { ActivityPlanSchema } from '../../../types/activityPlan';
import { ProgramSchema } from '../../../types/program';
import { ClassMatchingSchema } from '../../../types/classMatching';
import { userSchema } from '../../../schemas/user';
import { organizationSchema } from '../../../schemas/organization';
import type { Beneficiary } from '../../../types/beneficiary';
import type { DailyPlanTemplate } from '../../../types/dailyPlanTemplate';
import type { MonthlyOrgData } from '../../../lib/firestore/monthlyOrgData';

// ── 픽스처 ──────────────────────────────────────────────────────────

// Beneficiary 스키마는 누락 필드에 경고 로그(withCatchLog)를 남기므로 완전한 객체로 만든다
const makeBeneficiary = (overrides: Partial<Beneficiary>): Beneficiary => ({
    id: 'b0', orgId: 'org1', name: '이용자', birthDate: '1990-01-01', gender: '남',
    allottedHours: 132, disabilityType: '지적', isActive: true,
    createdAt: '2026-01-01', updatedAt: '2026-01-01',
    ...overrides,
});

const beneficiaries: Beneficiary[] = [
    makeBeneficiary({ id: 'b1', name: '김활동' }),
    // 종결 월(8월)까지는 계획 입력 대상으로 남는다
    makeBeneficiary({ id: 'b2', name: '이종결', endDate: '2026-08-20', isActive: false }),
    // 지난 달 종결 — 제외
    makeBeneficiary({ id: 'b3', name: '박지난', endDate: '2026-07-31', isActive: false }),
    // 종결일 없이 비활성 — 제외
    makeBeneficiary({ id: 'b4', name: '최비활성', isActive: false }),
];

const organization = organizationSchema.parse({
    id: 'org1', name: '테스트기관',
    beneficiaryGroups: ['레거시반'],
    groupHistory: [
        { yearMonth: '2026-01', groups: ['해바라기', '민들레'] },
        { yearMonth: '2026-12', groups: ['미래반'] }, // 미래 이력은 무시
    ],
    excludeWeekends: false,
    excludeHolidays: true,
    dailyPlanTemplate: [
        { id: 't1', name: '오전', startTime: '09:00', endTime: '12:00' },
        { id: 't2', name: '오후', startTime: '13:00', endTime: '17:00' },
    ],
});

const members = [
    userSchema.parse({ id: 's1', name: '홍직원', email: 's1@x.kr', organizationId: 'org1' }),
    // id 가 비어 있는 레거시 문서 — uid 로 매칭
    userSchema.parse({ id: '', uid: 's2', name: 'uid직원', email: 's2@x.kr', organizationId: 'org1' }),
    userSchema.parse({ id: 's3', name: '퇴사자', email: 's3@x.kr', organizationId: 'org1', disabledAt: new Date('2026-07-01') }),
];

const programs = [
    ProgramSchema.parse({ id: 'pg1', subCategory: '미술', midCategory: '창작', mainCategory: '내부', isActive: true }),
    ProgramSchema.parse({ id: 'pg2', subCategory: '미술', midCategory: '창작', mainCategory: '내부', isActive: true }), // 중복 이름
    ProgramSchema.parse({ id: 'pg3', subCategory: '승마', midCategory: '체험', mainCategory: '외부', isActive: false }),
    ProgramSchema.parse({ id: 'pg4', subCategory: '', mainCategory: '기타', isActive: true }),
];

const templates: DailyPlanTemplate[] = [
    { id: 'dt1', orgId: 'org1', label: '기본형', slots: [], createdAt: '', updatedAt: '' },
];

const staticData: MonthlyOrgData = { beneficiaries, organization, members, programs, templates };

// ADR-0002: 활동계획은 이용자별(per-beneficiary) 문서 — 같은 날 여러 이용자의 계획이 공존한다
const plan = (id: string, date: string, beneficiaryId = 'b1') =>
    ActivityPlanSchema.parse({ id, orgId: 'org1', date, beneficiaryId, program: '미술', timeSlot: '오전' });

const monthlyData: MonthlyOrgData = {
    plans: [plan('p1', '2026-08-03', 'b1'), plan('p2', '2026-08-03', 'b2'), plan('p3', '2026-08-04', 'b1')],
    classMatchings: [
        ClassMatchingSchema.parse({ id: 'm1', yearMonth: '2026-08', group: '해바라기', beneficiaryId: 'b1', staffId: 's1' }),
        ClassMatchingSchema.parse({ id: 'm2', yearMonth: '2026-08', group: '민들레', beneficiaryId: 'b2', staffId: 's1' }),
        ClassMatchingSchema.parse({ id: 'm3', yearMonth: '2026-08', group: '해바라기', beneficiaryId: 'b3', staffId: 's1' }),
        ClassMatchingSchema.parse({ id: 'm4', yearMonth: '2026-08', group: '', beneficiaryId: 'b4', staffId: 's1' }),
    ],
    monthlyActivities: [],
    holidays: { '2026-08-15': '광복절' },
};

// ── 헬퍼 ────────────────────────────────────────────────────────────

/** 대기 중인 마이크로태스크(모킹된 Promise 체인)를 act 안에서 모두 흘려보낸다 */
const flush = async () => {
    await act(async () => {
        for (let i = 0; i < 20; i++) await Promise.resolve();
    });
};

const deferred = <T,>() => {
    let resolve!: (v: T) => void;
    let reject!: (e: unknown) => void;
    const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
    return { promise, resolve, reject };
};

const renderData = async () => {
    const hook = renderHook(() => useActivityPlanData());
    await flush();
    return hook;
};

describe('useActivityPlanData', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        vi.useFakeTimers();
        vi.setSystemTime(new Date(2026, 7, 10, 9, 0, 0)); // 2026-08-10
        mockOrgId = 'org1';
        mockFetchStatic.mockResolvedValue(staticData);
        mockFetchMonthlyServer.mockResolvedValue(monthlyData);
        mockFetchMonthlyCache.mockResolvedValue({ plans: [] });
        mockPeek.mockReturnValue(null);
        mockGetScheduleSettings.mockResolvedValue([]);
        mockGetDailyPlanTemplates.mockResolvedValue([]);
        mockGetActivityPlansByDate.mockResolvedValue([]);
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    describe('최초 로드', () => {
        it('orgId 가 없으면 아무것도 조회·구독하지 않는다', async () => {
            mockOrgId = undefined;
            const subscribeSpy = vi.spyOn(localCache, 'subscribe');
            const { result } = await renderData();

            expect(mockFetchStatic).not.toHaveBeenCalled();
            expect(mockFetchMonthlyServer).not.toHaveBeenCalled();
            expect(subscribeSpy).not.toHaveBeenCalled();
            expect(result.current.loading).toBe(false);
            expect(result.current.plans).toEqual([]);

            // orgId 없이 호출된 refetchDates 도 조용히 무시한다
            await act(async () => { await result.current.refetchDates(['2026-08-03']); });
            expect(mockGetActivityPlansByDate).not.toHaveBeenCalled();
            await act(async () => { await result.current.fetchData(); });
            expect(mockFetchMonthlyServer).not.toHaveBeenCalled();
            subscribeSpy.mockRestore();
        });

        it('static(월 무관) → monthly(월 종속) 순서로 (orgId, 현재 월)을 조회한다', async () => {
            await renderData();

            expect(mockFetchStatic).toHaveBeenCalledTimes(1);
            expect(mockFetchStatic).toHaveBeenCalledWith('org1', '2026-08', {
                beneficiaries: true, organization: true, templates: true, members: true, programs: true,
            });
            const monthlyOpts = { plans: true, classMatchings: true, monthlyActivities: true, customHolidays: true };
            expect(mockPeek).toHaveBeenCalledWith('org1', '2026-08', monthlyOpts);
            expect(mockFetchMonthlyCache).toHaveBeenCalledWith('org1', '2026-08', monthlyOpts);
            expect(mockFetchMonthlyServer).toHaveBeenCalledTimes(1);
            expect(mockFetchMonthlyServer).toHaveBeenCalledWith('org1', '2026-08', monthlyOpts);
            // static 이 끝난 뒤에야 monthly 가 시작된다
            expect(mockFetchStatic.mock.invocationCallOrder[0])
                .toBeLessThan(mockFetchMonthlyServer.mock.invocationCallOrder[0]);
        });

        it('static 이 끝나기 전에는 monthly 를 시작하지 않는다', async () => {
            const d = deferred<MonthlyOrgData>();
            mockFetchStatic.mockReturnValue(d.promise);
            renderHook(() => useActivityPlanData());
            await flush();

            expect(mockFetchMonthlyServer).not.toHaveBeenCalled();

            d.resolve(staticData);
            await flush();
            expect(mockFetchMonthlyServer).toHaveBeenCalledTimes(1);
        });

        it('static 데이터를 화면용으로 가공한다 (종결·비활성 이용자, 비활성 직원, 활성 프로그램 필터)', async () => {
            mockFetchMonthlyServer.mockResolvedValue({}); // 그룹 재계산 영향 없이 static 만 본다
            const { result } = await renderData();
            const r = result.current;

            // 종결 월까지만 남고, 종결일 없는 비활성은 제외
            expect(r.beneficiaries.map(b => b.id)).toEqual(['b1', 'b2']);
            // 비활성화(disabledAt) 직원 제외
            expect(r.employees.map(e => e.name)).toEqual(['홍직원', 'uid직원']);
            // 드롭다운용 프로그램은 활성만, 이름 중복 제거
            expect(r.programObjects.map(p => p.id)).toEqual(['pg1', 'pg2', 'pg4']);
            expect(r.programs).toEqual(['미술', '']);
            // 분류 맵·신규 판별 집합은 비활성 포함 전체 기준 (빈 이름 제외)
            expect(r.programCategoryMap.get('승마')).toEqual({ main: '외부', mid: '체험' });
            expect(r.programCategoryMap.get('미술')).toEqual({ main: '내부', mid: '창작' });
            expect(r.knownProgramNames).toEqual(new Set(['미술', '승마']));
            expect(r.dailyPlanTemplatesData).toEqual(templates);
            // 반 목록은 현재 월 이하의 가장 최근 groupHistory (미래 이력 무시)
            expect(r.allGroups).toEqual(['해바라기', '민들레']);
            // 기관 계획틀 → 필수 슬롯 이름
            expect(r.REQUIRED_SLOTS).toEqual(['오전', '오후']);
            expect(r.orgSettings.dailyPlanTemplate).toEqual(organization.dailyPlanTemplate);
        });

        it('설정 이력이 없으면 기관 문서의 레거시 주말·공휴일 값으로 orgSettings 를 만든다', async () => {
            const { result } = await renderData();

            expect(result.current.orgSettings.excludeWeekends).toBe(false);
            expect(result.current.orgSettings.excludeHolidays).toBe(true);
            // 주말 포함(false) → 월 뷰 달력에 토·일이 들어간다
            const days = result.current.displayDays.map(d => d.getDay());
            expect(days).toContain(0);
            expect(days).toContain(6);
        });

        it('monthly 데이터를 적용하고 반 목록을 classMatchings 기준으로 재계산한다 (중복·빈값 제거, 정렬)', async () => {
            const { result } = await renderData();

            expect(result.current.plans.map(p => p.id)).toEqual(['p1', 'p2', 'p3']);
            expect(result.current.classMatchings).toHaveLength(4);
            expect(result.current.beneficiaryActivities).toEqual([]);
            expect(result.current.holidays).toEqual({ '2026-08-15': '광복절' });
            expect(result.current.allGroups).toEqual(['민들레', '해바라기']);
            expect(result.current.loading).toBe(false);
        });

        it('classMatchings 가 비어 있으면 기관 문서에서 구한 반 목록을 유지한다', async () => {
            mockFetchMonthlyServer.mockResolvedValue({ ...monthlyData, classMatchings: [] });
            const { result } = await renderData();

            expect(result.current.allGroups).toEqual(['해바라기', '민들레']);
        });

        it('필드가 비었거나 기관 문서가 null 인 응답도 빈 값으로 안전하게 처리한다', async () => {
            mockFetchStatic.mockResolvedValue({ organization: null });
            mockFetchMonthlyServer.mockResolvedValue({});
            const { result } = await renderData();
            const r = result.current;

            expect(r.beneficiaries).toEqual([]);
            expect(r.employees).toEqual([]);
            expect(r.programs).toEqual([]);
            expect(r.dailyPlanTemplatesData).toEqual([]);
            expect(r.allGroups).toEqual([]);
            expect(r.REQUIRED_SLOTS).toEqual([]);
            expect(r.plans).toEqual([]);
            expect(r.classMatchings).toEqual([]);
            expect(r.holidays).toEqual({});
            // 기관 레거시 값도 없으면 기본값(모두 제외)
            expect(r.orgSettings.excludeWeekends).toBe(true);
            expect(r.orgSettings.excludeHolidays).toBe(true);
            expect(mockToastError).not.toHaveBeenCalled();
        });
    });

    describe('stale-while-revalidate', () => {
        it('메모리 스냅샷이 있으면 스피너 없이 즉시 그리고 로컬 캐시 조회는 건너뛴다', async () => {
            mockPeek.mockReturnValue({ plans: [plan('snap', '2026-08-05')], classMatchings: [], holidays: {} });
            const server = deferred<MonthlyOrgData>();
            mockFetchMonthlyServer.mockReturnValue(server.promise);
            const { result } = await renderData();

            expect(result.current.plans.map(p => p.id)).toEqual(['snap']);
            expect(result.current.loading).toBe(false);
            expect(mockFetchMonthlyCache).not.toHaveBeenCalled();

            // 서버 응답이 오면 최신 데이터로 교체
            server.resolve(monthlyData);
            await flush();
            expect(result.current.plans.map(p => p.id)).toEqual(['p1', 'p2', 'p3']);
        });

        it('콜드 로딩: 로컬(IndexedDB) 캐시에 계획이 있으면 서버 응답 전에 먼저 그린다', async () => {
            const server = deferred<MonthlyOrgData>();
            mockFetchMonthlyServer.mockReturnValue(server.promise);
            mockFetchMonthlyCache.mockResolvedValue({ plans: [plan('cached', '2026-08-06')] });
            const { result } = await renderData();

            expect(result.current.plans.map(p => p.id)).toEqual(['cached']);
            expect(result.current.loading).toBe(false);

            server.resolve(monthlyData);
            await flush();
            expect(result.current.plans.map(p => p.id)).toEqual(['p1', 'p2', 'p3']);
        });

        it('로컬 캐시가 비어 있으면 무시하고 서버 응답까지 로딩 상태를 유지한다', async () => {
            const server = deferred<MonthlyOrgData>();
            mockFetchMonthlyServer.mockReturnValue(server.promise);
            mockFetchMonthlyCache.mockResolvedValue({});
            const { result } = await renderData();

            expect(result.current.loading).toBe(true);
            expect(result.current.plans).toEqual([]);

            server.resolve(monthlyData);
            await flush();
            expect(result.current.loading).toBe(false);
            expect(result.current.plans).toHaveLength(3);
        });

        it('서버 응답보다 늦게 도착한 로컬 캐시는 최신 데이터를 덮지 않는다', async () => {
            const cache = deferred<MonthlyOrgData>();
            mockFetchMonthlyCache.mockReturnValue(cache.promise);
            const { result } = await renderData();
            expect(result.current.plans).toHaveLength(3);

            cache.resolve({ plans: [plan('stale', '2026-08-01')] });
            await flush();
            expect(result.current.plans.map(p => p.id)).toEqual(['p1', 'p2', 'p3']);
        });

        it('로컬 캐시 조회 실패는 조용히 무시한다', async () => {
            mockFetchMonthlyCache.mockRejectedValue(new Error('IndexedDB unavailable'));
            const { result } = await renderData();

            expect(result.current.plans).toHaveLength(3);
            expect(mockToastError).not.toHaveBeenCalled();
            expect(mockLoggerError).not.toHaveBeenCalled();
        });
    });

    describe('오류 처리', () => {
        it('static 조회 실패 시 로그·토스트만 남기고 크래시·로그아웃 없이 monthly 는 계속 로드한다', async () => {
            mockFetchStatic.mockRejectedValue(Object.assign(new Error('denied'), { code: 'permission-denied' }));
            const { result } = await renderData();

            expect(mockLoggerError).toHaveBeenCalledWith('Error fetching static data:', expect.any(Error));
            expect(mockToastError).toHaveBeenCalledWith('기본 데이터를 불러오지 못했습니다.');
            expect(mockSignOut).not.toHaveBeenCalled();
            expect(result.current.beneficiaries).toEqual([]);
            expect(result.current.plans).toHaveLength(3);
        });

        it('monthly 조회 실패 시 로그·토스트를 남기고 로딩을 해제한다 (로그아웃·리다이렉트 없음)', async () => {
            mockFetchMonthlyServer.mockRejectedValue(Object.assign(new Error('denied'), { code: 'permission-denied' }));
            const { result } = await renderData();

            expect(mockLoggerError).toHaveBeenCalledWith('Error fetching monthly data:', expect.any(Error));
            expect(mockToastError).toHaveBeenCalledWith('월별 데이터를 불러오지 못했습니다.');
            expect(mockSignOut).not.toHaveBeenCalled();
            expect(result.current.loading).toBe(false);
            expect(result.current.plans).toEqual([]);
        });
    });

    describe('월 이동', () => {
        it('월을 연속으로 바꾸면 디바운스(300ms) 후 마지막 월만 조회한다', async () => {
            const { result } = await renderData();
            mockFetchMonthlyServer.mockClear();
            mockFetchStatic.mockClear();

            act(() => { result.current.setCurrentMonth(new Date(2026, 8, 1)); });
            act(() => { result.current.setCurrentMonth(new Date(2026, 9, 1)); });
            await act(async () => { await vi.advanceTimersByTimeAsync(299); });
            expect(mockFetchMonthlyServer).not.toHaveBeenCalled();

            await act(async () => { await vi.advanceTimersByTimeAsync(1); });
            await flush();
            expect(mockFetchMonthlyServer).toHaveBeenCalledTimes(1);
            expect(mockFetchMonthlyServer).toHaveBeenCalledWith('org1', '2026-10', expect.any(Object));
            // 월 무관 데이터는 다시 가져오지 않는다
            expect(mockFetchStatic).not.toHaveBeenCalled();
        });

        it('static 로드 전에는 월 이동이 monthly 조회를 일으키지 않는다', async () => {
            const d = deferred<MonthlyOrgData>();
            mockFetchStatic.mockReturnValue(d.promise);
            const { result } = renderHook(() => useActivityPlanData());
            await flush();

            act(() => { result.current.setCurrentMonth(new Date(2026, 8, 1)); });
            await act(async () => { await vi.advanceTimersByTimeAsync(300); });
            expect(mockFetchMonthlyServer).not.toHaveBeenCalled();
        });

        // 회귀: static 완료 뒤의 monthly 가 마운트 시점 클로저(옛 달)로 불렸다
        it('static 로딩 중에 월을 옮기면, static 완료 뒤 옮긴 월로 monthly 를 조회한다', async () => {
            const d = deferred<MonthlyOrgData>();
            mockFetchStatic.mockReturnValue(d.promise);
            const { result } = renderHook(() => useActivityPlanData());
            await flush();

            act(() => { result.current.setCurrentMonth(new Date(2026, 8, 1)); });
            await act(async () => { await vi.advanceTimersByTimeAsync(300); });
            d.resolve(staticData);
            await flush();

            expect(mockFetchStatic).toHaveBeenCalledTimes(1); // 로딩 중에는 다시 부르지 않고 기다린다
            expect(mockFetchMonthlyServer).toHaveBeenCalledTimes(1);
            expect(mockFetchMonthlyServer).toHaveBeenCalledWith('org1', '2026-09', expect.any(Object));
        });

        // 회귀: static 이 한 번 실패하면 staticLoadedRef 가 false 로 남아 이후 월 이동이 전부 무시됐다
        it('static 로드가 실패한 뒤 월을 옮기면 static 부터 다시 불러오고 그 월을 조회한다', async () => {
            mockFetchStatic.mockRejectedValueOnce(new Error('offline'));
            const { result } = await renderData();
            expect(mockToastError).toHaveBeenCalledTimes(1);
            mockFetchMonthlyServer.mockClear();

            act(() => { result.current.setCurrentMonth(new Date(2026, 8, 1)); });
            await act(async () => { await vi.advanceTimersByTimeAsync(300); });
            await flush();

            expect(mockFetchStatic).toHaveBeenCalledTimes(2);
            expect(mockFetchMonthlyServer).toHaveBeenCalledWith('org1', '2026-09', expect.any(Object));
            expect(result.current.beneficiaries.length).toBeGreaterThan(0); // 재시도로 기본 데이터가 채워졌다
        });

        // 회귀: 이용자 목록이 처음 진입한 달 기준으로 한 번만 걸러져, 월을 옮겨도 그대로였다
        it('이용자 목록을 보고 있는 월 기준으로 다시 거른다 (종결 월까지만 대상)', async () => {
            const { result } = await renderData();
            const ids = () => result.current.beneficiaries.map(b => b.id).sort();
            expect(ids()).toEqual(['b1', 'b2']); // 8월: 8월 종결자 b2 포함, 7월 종결자 b3 제외

            act(() => { result.current.setCurrentMonth(new Date(2026, 8, 1)); });
            expect(ids()).toEqual(['b1']); // 9월: 8월 종결자도 빠진다

            act(() => { result.current.setCurrentMonth(new Date(2026, 6, 1)); });
            expect(ids()).toEqual(['b1', 'b2', 'b3']); // 7월: 7월 종결자 b3 도 대상
        });

        // 회귀: 새 달에 반별 매칭이 없으면 이전 달의 반 목록이 그대로 남았다
        it('반별 매칭이 없는 달은 그 달 기준 기관 반 이력으로 반 목록을 만든다', async () => {
            const { result } = await renderData();
            expect(result.current.allGroups).toEqual(['민들레', '해바라기']); // 8월 매칭 기준

            mockFetchMonthlyServer.mockResolvedValueOnce({ plans: [], classMatchings: [] });
            act(() => { result.current.setCurrentMonth(new Date(2026, 11, 1)); });
            await act(async () => { await vi.advanceTimersByTimeAsync(300); });
            await flush();

            expect(result.current.allGroups).toEqual(['미래반']); // 12월 반 이력
        });

        it('늦게 도착한 이전 요청의 응답·오류는 최신 상태를 덮지 않는다', async () => {
            const { result } = await renderData();

            const slow = deferred<MonthlyOrgData>();
            mockFetchMonthlyServer.mockReturnValueOnce(slow.promise);
            act(() => { result.current.setCurrentMonth(new Date(2026, 8, 1)); });
            await act(async () => { await vi.advanceTimersByTimeAsync(300); });
            await flush();
            expect(result.current.loading).toBe(true);

            // 뒤이어 시작된 재조회가 먼저 끝난다
            mockFetchMonthlyServer.mockResolvedValueOnce({ plans: [plan('new', '2026-09-02')] });
            await act(async () => { await result.current.fetchData(); });
            expect(result.current.plans.map(p => p.id)).toEqual(['new']);
            expect(result.current.loading).toBe(false);

            // 이전 요청이 실패로 끝나도 무시 — 토스트·로딩 변화 없음
            slow.reject(new Error('late failure'));
            await flush();
            expect(result.current.plans.map(p => p.id)).toEqual(['new']);
            expect(mockToastError).not.toHaveBeenCalled();
            expect(result.current.loading).toBe(false);
        });

        it('늦게 도착한 이전 요청의 성공 응답도 무시한다', async () => {
            const { result } = await renderData();

            const slow = deferred<MonthlyOrgData>();
            mockFetchMonthlyServer.mockReturnValueOnce(slow.promise);
            act(() => { void result.current.fetchData(); });
            mockFetchMonthlyServer.mockResolvedValueOnce({ plans: [plan('new', '2026-08-07')] });
            await act(async () => { await result.current.fetchData(); });

            slow.resolve({ plans: [plan('old', '2026-08-01')] });
            await flush();
            expect(result.current.plans.map(p => p.id)).toEqual(['new']);
        });
    });

    describe('fetchData (mutation 직후 재조회)', () => {
        it('스냅샷·로컬 캐시를 건너뛰고 서버에서 월 전체를 다시 가져온다', async () => {
            const { result } = await renderData();
            mockPeek.mockClear();
            mockFetchMonthlyCache.mockClear();
            mockFetchMonthlyServer.mockClear();

            const server = deferred<MonthlyOrgData>();
            mockFetchMonthlyServer.mockReturnValueOnce(server.promise);
            act(() => { void result.current.fetchData(); });
            expect(result.current.loading).toBe(true);

            server.resolve({ ...monthlyData, plans: [plan('p9', '2026-08-09')] });
            await flush();
            expect(mockPeek).not.toHaveBeenCalled();
            expect(mockFetchMonthlyCache).not.toHaveBeenCalled();
            expect(mockFetchMonthlyServer).toHaveBeenCalledWith('org1', '2026-08', expect.any(Object));
            expect(result.current.plans.map(p => p.id)).toEqual(['p9']);
            expect(result.current.loading).toBe(false);
        });
    });

    describe('refetchDates (날짜 부분 재조회)', () => {
        it('해당 날짜의 계획만 교체·병합하고 날짜·월을 중복 없이 처리한다', async () => {
            const { result } = await renderData();
            mockFetchMonthlyServer.mockClear();
            mockGetActivityPlansByDate.mockImplementation((_orgId: string, date: string) =>
                Promise.resolve(date === '2026-08-03'
                    ? [plan('p1', '2026-08-03', 'b1'), plan('p1b', '2026-08-03', 'b3')]
                    : [plan('s1', '2026-09-01', 'b1')]));

            await act(async () => {
                await result.current.refetchDates(['2026-08-03', undefined, '2026-08-03', '2026-09-01']);
            });

            expect(mockGetActivityPlansByDate).toHaveBeenCalledTimes(2);
            expect(mockGetActivityPlansByDate).toHaveBeenCalledWith('org1', '2026-08-03');
            expect(mockGetActivityPlansByDate).toHaveBeenCalledWith('org1', '2026-09-01');
            // 8/3 의 기존 p1·p2 는 새 응답(p1, p1b)으로 교체되고, 다른 날짜(p3)는 유지된다
            expect(result.current.plans.map(p => p.id)).toEqual(['p3', 'p1', 'p1b', 's1']);
            // mutation 이전 데이터가 남은 메모리 스냅샷은 월별로 한 번씩 무효화
            expect(mockInvalidateSnapshot).toHaveBeenCalledTimes(2);
            expect(mockInvalidateSnapshot).toHaveBeenCalledWith('org1', '2026-08');
            expect(mockInvalidateSnapshot).toHaveBeenCalledWith('org1', '2026-09');
            // 월 전체 재조회는 하지 않는다
            expect(mockFetchMonthlyServer).not.toHaveBeenCalled();
        });

        it('유효한 날짜가 없으면 월 전체 재조회로 대신한다', async () => {
            const { result } = await renderData();
            mockFetchMonthlyServer.mockClear();

            await act(async () => { await result.current.refetchDates([undefined, '']); });
            await flush();

            expect(mockGetActivityPlansByDate).not.toHaveBeenCalled();
            expect(mockFetchMonthlyServer).toHaveBeenCalledTimes(1);
        });

        it('부분 재조회 실패 시 로그를 남기고 월 전체 재조회로 폴백한다', async () => {
            const { result } = await renderData();
            mockFetchMonthlyServer.mockClear();
            mockGetActivityPlansByDate.mockRejectedValue(new Error('network'));

            await act(async () => { await result.current.refetchDates(['2026-08-03']); });
            await flush();

            expect(mockLoggerError).toHaveBeenCalledWith(
                '날짜 부분 재조회 실패 — 전체 재조회로 폴백:', expect.any(Error));
            expect(mockFetchMonthlyServer).toHaveBeenCalledTimes(1);
            expect(mockInvalidateSnapshot).not.toHaveBeenCalled();
            expect(result.current.plans).toHaveLength(3);
        });
    });

    describe('계획틀 캐시 무효화 구독', () => {
        it('dailyPlanTemplates 캐시가 무효화되면 계획틀만 다시 가져온다', async () => {
            const { result } = await renderData();
            const fresh: DailyPlanTemplate[] = [
                { id: 'dt2', orgId: 'org1', label: '오전반', slots: [], createdAt: '', updatedAt: '' },
            ];
            mockGetDailyPlanTemplates.mockResolvedValue(fresh);
            mockFetchStatic.mockClear();

            act(() => { localCache.invalidate('dailyPlanTemplates_org1'); });
            await flush();

            expect(mockGetDailyPlanTemplates).toHaveBeenCalledWith('org1');
            expect(result.current.dailyPlanTemplatesData).toEqual(fresh);
            expect(mockFetchStatic).not.toHaveBeenCalled();
        });

        it('다른 기관의 무효화에는 반응하지 않는다', async () => {
            await renderData();

            act(() => { localCache.invalidate('dailyPlanTemplates_org2'); });
            await flush();

            expect(mockGetDailyPlanTemplates).not.toHaveBeenCalled();
        });

        it('무효화 후 재조회 실패는 로그만 남기고 기존 계획틀을 유지한다', async () => {
            const { result } = await renderData();
            mockGetDailyPlanTemplates.mockRejectedValue(new Error('fail'));

            act(() => { localCache.invalidate('dailyPlanTemplates_org1'); });
            await flush();

            expect(mockLoggerError).toHaveBeenCalledWith('계획틀 캐시 무효화 후 refetch 실패:', expect.any(Error));
            expect(result.current.dailyPlanTemplatesData).toEqual(templates);
        });

        it('언마운트 시 구독을 해제한다', async () => {
            const unsub = vi.fn();
            const subscribeSpy = vi.spyOn(localCache, 'subscribe').mockReturnValue(unsub);
            const { unmount } = await renderData();

            expect(subscribeSpy).toHaveBeenCalledWith('dailyPlanTemplates_org1', expect.any(Function));
            expect(unsub).not.toHaveBeenCalled();
            unmount();
            expect(unsub).toHaveBeenCalledTimes(1);
            subscribeSpy.mockRestore();
        });

        it('언마운트 이후 무효화는 재조회를 일으키지 않는다 (실제 구독 해제)', async () => {
            const { unmount } = await renderData();
            unmount();

            localCache.invalidate('dailyPlanTemplates_org1');
            await flush();
            expect(mockGetDailyPlanTemplates).not.toHaveBeenCalled();
        });

        it('기관이 바뀌면 이전 구독을 해제하고 새 기관으로 다시 구독·로드한다', async () => {
            const unsubs: Array<ReturnType<typeof vi.fn>> = [];
            const subscribeSpy = vi.spyOn(localCache, 'subscribe').mockImplementation(() => {
                const u = vi.fn();
                unsubs.push(u);
                return u;
            });
            const { rerender } = await renderData();
            mockFetchStatic.mockClear();

            mockOrgId = 'org2';
            rerender();
            await flush();

            expect(unsubs[0]).toHaveBeenCalledTimes(1);
            expect(subscribeSpy).toHaveBeenLastCalledWith('dailyPlanTemplates_org2', expect.any(Function));
            expect(mockFetchStatic).toHaveBeenCalledWith('org2', '2026-08', expect.any(Object));
            subscribeSpy.mockRestore();
        });
    });

    describe('필터·조회 헬퍼', () => {
        it('toggleFilter: 개별 필터 추가/해제, 전부 해제되면 all 로 복귀, all 선택 시 초기화', async () => {
            const { result } = await renderData();
            expect(result.current.filterTypes).toEqual(['all']);

            act(() => { result.current.toggleFilter('group'); });
            expect(result.current.filterTypes).toEqual(['group']);

            act(() => { result.current.toggleFilter('individual'); });
            expect(result.current.filterTypes).toEqual(['group', 'individual']);

            act(() => { result.current.toggleFilter('group'); });
            expect(result.current.filterTypes).toEqual(['individual']);

            act(() => { result.current.toggleFilter('individual'); });
            expect(result.current.filterTypes).toEqual(['all']);

            act(() => { result.current.toggleFilter('group'); });
            act(() => { result.current.toggleFilter('all'); });
            expect(result.current.filterTypes).toEqual(['all']);
        });

        it('getPlansForDay 는 해당 날짜의 이용자별 계획을 모두 돌려준다', async () => {
            const { result } = await renderData();

            expect(result.current.getPlansForDay(new Date(2026, 7, 3)).map(p => p.beneficiaryId)).toEqual(['b1', 'b2']);
            expect(result.current.getPlansForDay(new Date(2026, 7, 31))).toEqual([]);
        });

        it('getStaffName 은 id → uid 순으로 직원을 찾고 미지정·미등록을 구분한다', async () => {
            const { result } = await renderData();

            expect(result.current.getStaffName('s1')).toBe('홍직원');
            expect(result.current.getStaffName('s2')).toBe('uid직원');
            expect(result.current.getStaffName(undefined)).toBe('직원 미지정');
            // 비활성화된 직원은 목록에서 빠지므로 '알수없음'
            expect(result.current.getStaffName('s3')).toBe('알수없음');
        });
    });
});
