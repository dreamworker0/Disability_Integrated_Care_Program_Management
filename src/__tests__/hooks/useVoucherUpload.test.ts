/**
 * useVoucherUpload — 전자바우처 업로드 화면의 상태 훅 계약 테스트
 *
 * 이 훅은 엑셀 파싱·중복 확인(ADR-0009)을 하지 않는다 — 그건 VoucherUploadModal(별도 테스트)과
 * saveVoucherRows 의 몫이다. 여기서는 화면이 기대는 상태 계약만 고정한다:
 *  - 대상자 수 집계는 **자기 기관(orgId) + 활성 대상자**만 센다 (멀티테넌트 격리)
 *  - 저장된 바우처 조회는 도메인 계층(getVoucherPaymentsByYearMonth, ADR-0003)을 거치고 seq 순으로 정렬된다
 *  - 전체 누적 통계는 localCache 로 세션 내 재스캔을 막고, 업로드/삭제 시에만 무효화·재조회한다
 *  - 월 일괄 삭제는 해당 월에 보이는 문서 id 만 지우고, 실패는 토스트로 알리며 화면을 깨지 않는다
 *  - orgId 가 없으면(로그인 정보 로딩 전 등) 어떤 조회·삭제도 하지 않는다
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act, waitFor } from '@testing-library/react';
import type { VoucherPayment } from '../../types/voucherPayment';

const mockAuth: { userData: { organizationId?: string } | null } = { userData: null };
vi.mock('../../hooks/useAuth', () => ({ useAuth: () => mockAuth }));

vi.mock('../../lib/firebase', () => ({ db: { __db: true } }));

const mockGetCountFromServer = vi.fn();
vi.mock('firebase/firestore', () => ({
    collection: (_db: unknown, path: string) => ({ path }),
    where: (field: string, op: string, value: unknown) => ({ field, op, value }),
    query: (coll: unknown, ...constraints: unknown[]) => ({ coll, constraints }),
    getCountFromServer: (q: unknown) => mockGetCountFromServer(q),
}));

const mockGetByYearMonth = vi.fn();
const mockGetStats = vi.fn();
const mockDeleteByIds = vi.fn();
vi.mock('../../lib/firestore/voucherPayments', () => ({
    getVoucherPaymentsByYearMonth: (...args: unknown[]) => mockGetByYearMonth(...args),
    getVoucherPaymentStats: (...args: unknown[]) => mockGetStats(...args),
    deleteVoucherPaymentsByIds: (...args: unknown[]) => mockDeleteByIds(...args),
}));

const mockToastSuccess = vi.fn();
const mockToastError = vi.fn();
vi.mock('react-hot-toast', () => ({
    toast: {
        success: (...args: unknown[]) => mockToastSuccess(...args),
        error: (...args: unknown[]) => mockToastError(...args),
    },
}));

const mockLoggerError = vi.fn();
vi.mock('../../lib/logger', () => ({
    logger: { info: vi.fn(), warn: vi.fn(), error: (...args: unknown[]) => mockLoggerError(...args) },
}));

import { useVoucherUpload, getMonthOptions, formatYearMonth } from '../../hooks/useVoucherUpload';
import { localCache } from '../../lib/localCache';

const ORG = 'org-A';

function makeVoucher(over: Partial<VoucherPayment>): VoucherPayment {
    return {
        id: 'v-0',
        orgId: ORG,
        seq: 0,
        approvedAt: '2026-02-03 10:00:00',
        paymentType: '정상결제',
        serviceType: '통합돌봄',
        beneficiaryName: '홍길동',
        headcount: '1인',
        staffName: '김지원',
        amount: 10000,
        totalMinutes: 60,
        startTime: '10:00',
        endTime: '11:00',
        paymentMethod: '전용단말기',
        uploadedBy: 'uid-1',
        uploadedAt: '',
        yearMonth: '2026-02',
        ...over,
    };
}

const STATS = { startDate: '2025-01-02', endDate: '2026-02-03', totalCount: 120, uniqueBeneficiaries: 7 };

/** 해제 시점을 테스트가 정하는 프로미스 — 중간 상태(loading/deleting)를 타이밍에 기대지 않고 관찰한다. */
function deferred<T>() {
    let resolve!: (v: T) => void;
    let reject!: (e: unknown) => void;
    const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
    return { promise, resolve, reject };
}

/** 마운트 직후의 3개 비동기 조회(대상자 수·월 목록·전체 통계)가 모두 끝날 때까지 기다린다. */
async function renderSettled() {
    const hook = renderHook(() => useVoucherUpload());
    await waitFor(() => {
        expect(hook.result.current.loadingSaved).toBe(false);
        expect(hook.result.current.allTimeStats.loading).toBe(false);
    });
    return hook;
}

describe('getMonthOptions / formatYearMonth', () => {
    beforeEach(() => {
        vi.useFakeTimers({ toFake: ['Date'] });
        vi.setSystemTime(new Date(2026, 1, 15)); // 2026-02-15 (로컬)
    });
    afterEach(() => { vi.useRealTimers(); });

    it('이번 달부터 거꾸로 24개월을 yyyy-MM 으로 돌려주고 연도 경계를 넘긴다', () => {
        const opts = getMonthOptions();
        expect(opts).toHaveLength(24);
        expect(opts.slice(0, 4)).toEqual(['2026-02', '2026-01', '2025-12', '2025-11']);
        expect(opts[23]).toBe('2024-03');
    });

    it('formatYearMonth 는 빈 값이면 빈 문자열, 아니면 "yyyy년 MM월"', () => {
        expect(formatYearMonth('')).toBe('');
        expect(formatYearMonth('2026-03')).toBe('2026년 03월');
    });
});

describe('useVoucherUpload', () => {
    beforeEach(() => {
        vi.useFakeTimers({ toFake: ['Date'] });
        vi.setSystemTime(new Date(2026, 1, 15));
        localCache.clear();
        mockAuth.userData = { organizationId: ORG };
        mockGetCountFromServer.mockReset().mockResolvedValue({ data: () => ({ count: 42 }) });
        mockGetByYearMonth.mockReset().mockResolvedValue([]);
        mockGetStats.mockReset().mockResolvedValue(STATS);
        mockDeleteByIds.mockReset().mockResolvedValue(undefined);
        mockToastSuccess.mockReset();
        mockToastError.mockReset();
        mockLoggerError.mockReset();
    });
    afterEach(() => { vi.useRealTimers(); });

    describe('orgId 가 없을 때', () => {
        it('대상자 수·월 목록·전체 통계 어느 것도 조회하지 않는다', async () => {
            mockAuth.userData = null;
            const { result } = renderHook(() => useVoucherUpload());

            expect(result.current.orgId).toBe('');
            // 비동기 조회가 시작됐다면 이 시점까지 호출됐을 것 — 마이크로태스크를 한 번 흘려 확인한다
            await act(async () => {});
            expect(mockGetCountFromServer).not.toHaveBeenCalled();
            expect(mockGetByYearMonth).not.toHaveBeenCalled();
            expect(mockGetStats).not.toHaveBeenCalled();
            expect(result.current.loadingSaved).toBe(false);
            expect(result.current.allTimeStats).toEqual({
                startDate: '-', endDate: '-', totalCount: 0, uniqueBeneficiaries: 0, loading: false,
            });
        });

        it('fetchSaved 를 직접 불러도, 월 삭제를 실행해도 아무 일도 하지 않는다', async () => {
            mockAuth.userData = { organizationId: '' };
            const { result } = renderHook(() => useVoucherUpload());

            await act(async () => {
                await result.current.fetchSaved('2026-01');
                await result.current.executeDeleteMonth();
            });
            expect(mockGetByYearMonth).not.toHaveBeenCalled();
            expect(mockDeleteByIds).not.toHaveBeenCalled();
            expect(result.current.deleting).toBe(false);
        });
    });

    describe('마운트 시 조회', () => {
        it('대상자 수는 자기 기관(orgId)의 활성 대상자만 센다', async () => {
            const { result } = await renderSettled();

            expect(mockGetCountFromServer).toHaveBeenCalledTimes(1);
            expect(mockGetCountFromServer.mock.calls[0][0]).toEqual({
                coll: { path: 'beneficiaries' },
                constraints: [
                    { field: 'orgId', op: '==', value: ORG },
                    { field: 'isActive', op: '==', value: true },
                ],
            });
            await waitFor(() => expect(result.current.totalBeneficiariesCount).toBe(42));
        });

        it('기본 선택 월은 이번 달이고, 그 달의 바우처를 도메인 함수로 불러 seq 오름차순으로 정렬한다', async () => {
            mockGetByYearMonth.mockResolvedValue([
                makeVoucher({ id: 'c', seq: 3 }),
                makeVoucher({ id: 'a', seq: 1 }),
                makeVoucher({ id: 'b', seq: 2 }),
            ]);
            const { result } = await renderSettled();

            expect(result.current.selectedMonth).toBe('2026-02');
            expect(result.current.monthOptions[0]).toBe('2026-02');
            expect(mockGetByYearMonth).toHaveBeenCalledWith(ORG, '2026-02');
            expect(result.current.savedList.map(v => v.id)).toEqual(['a', 'b', 'c']);
        });

        it('월 목록 조회 중에는 loadingSaved=true, 끝나면 false 로 돌아온다', async () => {
            const d = deferred<VoucherPayment[]>();
            mockGetByYearMonth.mockReturnValue(d.promise);
            const { result } = renderHook(() => useVoucherUpload());

            await waitFor(() => expect(result.current.loadingSaved).toBe(true));
            expect(result.current.savedList).toEqual([]);

            await act(async () => { d.resolve([makeVoucher({ id: 'x', seq: 1 })]); });
            expect(result.current.loadingSaved).toBe(false);
            expect(result.current.savedList.map(v => v.id)).toEqual(['x']);
        });

        it('전체 누적 통계를 기관 단위로 불러 loading=false 로 채운다', async () => {
            const { result } = await renderSettled();

            expect(mockGetStats).toHaveBeenCalledWith(ORG);
            expect(result.current.allTimeStats).toEqual({ ...STATS, loading: false });
        });
    });

    describe('조회 실패는 화면을 깨지 않는다', () => {
        it('대상자 수 조회 실패 → 로그 + 오류 토스트, 수는 0 유지', async () => {
            mockGetCountFromServer.mockRejectedValue(new Error('permission-denied'));
            const { result } = await renderSettled();

            await waitFor(() => expect(mockToastError).toHaveBeenCalledTimes(1));
            expect(mockLoggerError).toHaveBeenCalledWith('[VoucherUpload] 대상자 수 조회 실패', expect.any(Error));
            expect(result.current.totalBeneficiariesCount).toBe(0);
        });

        it('월 목록 조회 실패 → 로그만 남기고 빈 목록, loadingSaved=false', async () => {
            mockGetByYearMonth.mockRejectedValue(new Error('unavailable'));
            const { result } = await renderSettled();

            expect(result.current.savedList).toEqual([]);
            expect(mockLoggerError).toHaveBeenCalledWith('[VoucherUpload] 조회 실패:', expect.any(Error));
        });

        it('전체 통계 조회 실패 → 기본값을 유지한 채 loading 만 false 로 푼다', async () => {
            mockGetStats.mockRejectedValue(new Error('deadline-exceeded'));
            const { result } = await renderSettled();

            expect(result.current.allTimeStats).toEqual({
                startDate: '-', endDate: '-', totalCount: 0, uniqueBeneficiaries: 0, loading: false,
            });
            expect(mockLoggerError).toHaveBeenCalledWith('[VoucherUpload] 전체 통계 조회 실패:', expect.any(Error));
        });
    });

    describe('전체 누적 통계 캐시', () => {
        it('같은 세션에서 다시 마운트해도 기관 전체를 재스캔하지 않는다', async () => {
            const first = await renderSettled();
            first.unmount();
            const second = await renderSettled();

            expect(mockGetStats).toHaveBeenCalledTimes(1);
            expect(second.result.current.allTimeStats).toEqual({ ...STATS, loading: false });
        });

        it('refreshAllTimeStats 는 캐시를 무효화하고 재조회한다', async () => {
            const { result } = await renderSettled();
            const next = { ...STATS, totalCount: 150 };
            mockGetStats.mockResolvedValue(next);

            act(() => { result.current.refreshAllTimeStats(); });
            await waitFor(() => expect(result.current.allTimeStats).toEqual({ ...next, loading: false }));
            expect(mockGetStats).toHaveBeenCalledTimes(2);
        });

        it('월을 바꿔도 전체 통계는 다시 불러오지 않는다', async () => {
            const { result } = await renderSettled();

            act(() => { result.current.setSelectedMonth('2026-01'); });
            await waitFor(() => expect(mockGetByYearMonth).toHaveBeenLastCalledWith(ORG, '2026-01'));
            expect(mockGetStats).toHaveBeenCalledTimes(1);
        });
    });

    describe('월 선택·검색·페이지', () => {
        it('월을 바꾸면 그 달을 다시 조회하고 페이지를 1로 되돌린다', async () => {
            const { result } = await renderSettled();
            act(() => { result.current.setCurrentPage(3); });
            expect(result.current.currentPage).toBe(3);

            mockGetByYearMonth.mockResolvedValue([makeVoucher({ id: 'jan', seq: 1, yearMonth: '2026-01' })]);
            act(() => { result.current.setSelectedMonth('2026-01'); });

            expect(result.current.currentPage).toBe(1);
            await waitFor(() => expect(result.current.savedList.map(v => v.id)).toEqual(['jan']));
            expect(mockGetByYearMonth).toHaveBeenLastCalledWith(ORG, '2026-01');
        });

        it('검색어를 바꾸면 페이지를 1로 되돌린다', async () => {
            const { result } = await renderSettled();
            act(() => { result.current.setCurrentPage(4); });
            act(() => { result.current.setSearchName('홍'); });
            expect(result.current.currentPage).toBe(1);
        });

        it('검색어(앞뒤 공백 무시)가 포함된 대상자만 걸러내고, 공백만 있으면 전체를 보여준다', async () => {
            mockGetByYearMonth.mockResolvedValue([
                makeVoucher({ id: '1', seq: 1, beneficiaryName: '홍길동' }),
                makeVoucher({ id: '2', seq: 2, beneficiaryName: '김철수' }),
                makeVoucher({ id: '3', seq: 3, beneficiaryName: '홍길순' }),
            ]);
            const { result } = await renderSettled();

            act(() => { result.current.setSearchName('  홍길 '); });
            expect(result.current.filteredList.map(v => v.id)).toEqual(['1', '3']);

            act(() => { result.current.setSearchName('   '); });
            expect(result.current.filteredList).toBe(result.current.savedList);
        });

        it('자동완성용 대상자명은 중복 없이 가나다순', async () => {
            mockGetByYearMonth.mockResolvedValue([
                makeVoucher({ id: '1', seq: 1, beneficiaryName: '홍길동' }),
                makeVoucher({ id: '2', seq: 2, beneficiaryName: '김철수' }),
                makeVoucher({ id: '3', seq: 3, beneficiaryName: '홍길동' }),
                makeVoucher({ id: '4', seq: 4, beneficiaryName: '박영희' }),
            ]);
            const { result } = await renderSettled();

            expect(result.current.uniqueBeneficiaryNames).toEqual(['김철수', '박영희', '홍길동']);
        });
    });

    describe('월 일괄 삭제 (executeDeleteMonth)', () => {
        const rows = [makeVoucher({ id: 'v1', seq: 1 }), makeVoucher({ id: 'v2', seq: 2 })];

        it('보이는 달의 문서 id 만 지우고, 성공 토스트 후 목록과 전체 통계를 다시 불러온다', async () => {
            mockGetByYearMonth.mockResolvedValue(rows);
            const { result } = await renderSettled();
            expect(mockGetByYearMonth).toHaveBeenCalledTimes(1);

            mockGetByYearMonth.mockResolvedValue([]);
            await act(async () => { await result.current.executeDeleteMonth(); });

            expect(mockDeleteByIds).toHaveBeenCalledWith(['v1', 'v2']);
            expect(mockToastSuccess).toHaveBeenCalledTimes(1);
            await waitFor(() => expect(result.current.savedList).toEqual([]));
            expect(mockGetByYearMonth).toHaveBeenCalledTimes(2);
            expect(mockGetByYearMonth).toHaveBeenLastCalledWith(ORG, '2026-02');
            await waitFor(() => expect(mockGetStats).toHaveBeenCalledTimes(2));
            expect(result.current.deleting).toBe(false);
        });

        it('삭제가 진행되는 동안 deleting=true, 끝나면 false', async () => {
            mockGetByYearMonth.mockResolvedValue(rows);
            const { result } = await renderSettled();
            const d = deferred<void>();
            mockDeleteByIds.mockReturnValue(d.promise);

            let pending!: Promise<void>;
            act(() => { pending = result.current.executeDeleteMonth(); });
            expect(result.current.deleting).toBe(true);

            await act(async () => { d.resolve(); await pending; });
            expect(result.current.deleting).toBe(false);
        });

        it('지울 문서가 없으면 삭제를 호출하지 않는다', async () => {
            const { result } = await renderSettled();

            await act(async () => { await result.current.executeDeleteMonth(); });
            expect(mockDeleteByIds).not.toHaveBeenCalled();
            expect(mockToastSuccess).not.toHaveBeenCalled();
        });

        it('삭제 실패 → 오류 토스트, 목록·통계는 재조회하지 않고 deleting 을 푼다', async () => {
            mockGetByYearMonth.mockResolvedValue(rows);
            const { result } = await renderSettled();
            mockDeleteByIds.mockRejectedValue(new Error('batch failed'));

            await act(async () => { await result.current.executeDeleteMonth(); });

            expect(mockToastError).toHaveBeenCalledWith('삭제 중 오류가 발생했습니다.');
            expect(mockToastSuccess).not.toHaveBeenCalled();
            expect(mockLoggerError).toHaveBeenCalledWith('[VoucherUpload] 전체 삭제 실패:', expect.any(Error));
            expect(mockGetByYearMonth).toHaveBeenCalledTimes(1);
            expect(mockGetStats).toHaveBeenCalledTimes(1);
            expect(result.current.deleting).toBe(false);
            expect(result.current.savedList.map(v => v.id)).toEqual(['v1', 'v2']);
        });
    });

    it('uploading 상태는 모달이 setUploading 으로 직접 토글한다', async () => {
        const { result } = await renderSettled();
        expect(result.current.uploading).toBe(false);
        act(() => { result.current.setUploading(true); });
        expect(result.current.uploading).toBe(true);
    });
});
