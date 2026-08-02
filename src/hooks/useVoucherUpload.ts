import { useState, useEffect, useMemo, useCallback } from 'react';
import { db } from '../lib/firebase';
import { collection, query, where, getCountFromServer } from 'firebase/firestore';
import {
    getVoucherPaymentsByYearMonth,
    getVoucherPaymentStats,
    deleteVoucherPaymentsByIds,
} from '../lib/firestore/voucherPayments';
import type { VoucherPayment } from '../types/voucherPayment';
import { toast } from 'react-hot-toast';
import { useAuth } from './useAuth';
import { logger } from '../lib/logger';
import { localCache } from '../lib/localCache';

/**
 * 업로드 화면이 다루는 저장된 바우처 1건.
 *
 * ADR-0003 에 따라 정본 타입(`VoucherPayment`, Zod 검증)을 그대로 쓴다.
 * 이전에는 파서 중간 구조(`VoucherRow`)를 `as` 캐스트로 재사용해 검증을 건너뛰었다.
 */
export type SavedVoucher = VoucherPayment;

export interface AllTimeStats {
    startDate: string;
    endDate: string;
    totalCount: number;
    uniqueBeneficiaries: number;
    loading: boolean;
}

/** 지난 24개월 목록 (yyyy-MM 형식) */
export function getMonthOptions(): string[] {
    const opts: string[] = [];
    const now = new Date();
    for (let i = 0; i < 24; i++) {
        const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
        opts.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
    }
    return opts;
}

export function formatYearMonth(ym: string) {
    if (!ym) return '';
    const [y, m] = ym.split('-');
    return `${y}년 ${m}월`;
}


export function useVoucherUpload() {
    const { userData } = useAuth();
    const orgId = userData?.organizationId || '';

    const monthOptions = useMemo(() => getMonthOptions(), []);
    const [selectedMonth, setSelectedMonth] = useState(monthOptions[0]);
    
    const [savedList, setSavedList] = useState<SavedVoucher[]>([]);
    const [loadingSaved, setLoadingSaved] = useState(false);
    const [totalBeneficiariesCount, setTotalBeneficiariesCount] = useState(0);

    const [allTimeStats, setAllTimeStats] = useState<AllTimeStats>({
        startDate: '-', endDate: '-', totalCount: 0, uniqueBeneficiaries: 0, loading: false
    });
    // 전체 누적 통계 갱신 트리거 — 업로드/삭제 시에만 증가시켜 재조회한다.
    // (월 변경 시에는 savedList 가 바뀌어도 전체 통계는 그대로이므로 재스캔하지 않는다)
    const [allTimeStatsVersion, setAllTimeStatsVersion] = useState(0);
    const refreshAllTimeStats = useCallback(() => {
        if (orgId) localCache.invalidate(`voucherAllTimeStats_${orgId}`);
        setAllTimeStatsVersion(v => v + 1);
    }, [orgId]);

    const [uploading, setUploading] = useState(false);
    const [deleting, setDeleting] = useState(false);

    // 검색 필터 상태
    const [searchName, setSearchName] = useState('');
    const [currentPage, setCurrentPage] = useState(1);

    // 필터 조건 변경 시 1페이지로 리셋
    useEffect(() => {
        setCurrentPage(1);
    }, [searchName, selectedMonth]);

    // 대상자 총 수 가져오기
    useEffect(() => {
        if (!orgId) return;
        const fetchBeneficiariesCount = async () => {
            try {
                const coll = collection(db, 'beneficiaries');
                const q = query(coll, where('orgId', '==', orgId), where('isActive', '==', true));
                const snapshot = await getCountFromServer(q);
                setTotalBeneficiariesCount(snapshot.data().count);
            } catch (err) {
                logger.error('[VoucherUpload] 대상자 수 조회 실패', err);
        toast.error('[VoucherUpload] 대상자 수 조회 실패');}
        };
        fetchBeneficiariesCount();
    }, [orgId]);

    // 저장된 바우처 조회
    const fetchSaved = useCallback(async (ym: string) => {
        if (!orgId) return;
        setLoadingSaved(true);
        setSavedList([]);
        try {
            // 공식 경로(Zod 검증) 사용 — 직접 쿼리 + as 캐스트를 제거했다 (ADR-0003)
            const rows = await getVoucherPaymentsByYearMonth(orgId, ym);
            setSavedList([...rows].sort((a, b) => a.seq - b.seq));
        } catch (err) {
            logger.error('[VoucherUpload] 조회 실패:', err);
        } finally {
            setLoadingSaved(false);
        }
    }, [orgId]);

    useEffect(() => {
        if (orgId) fetchSaved(selectedMonth);
    }, [orgId, selectedMonth, fetchSaved]);

    // 전체 누적 통계 데이터 가져오기
    // 기관의 voucherPayments 전체(수천 건)를 스캔하므로 localCache 로 세션 내 재스캔을 막는다.
    // 업로드/삭제 시 refreshAllTimeStats 가 캐시를 무효화하고 재조회한다.
    useEffect(() => {
        if (!orgId) return;
        const fetchAllTimeStats = async () => {
            setAllTimeStats(prev => ({ ...prev, loading: true }));
            try {
                // 집계는 도메인 계층으로 이동 — 훅에서 직접 쿼리하지 않는다 (ADR-0003)
                const stats = await localCache.getOrFetch(
                    `voucherAllTimeStats_${orgId}`,
                    () => getVoucherPaymentStats(orgId),
                    6 * 60 * 60 * 1000
                );
                setAllTimeStats({ ...stats, loading: false });
            } catch (err) {
                logger.error('[VoucherUpload] 전체 통계 조회 실패:', err);
        setAllTimeStats(prev => ({ ...prev, loading: false }));
            }
        };
        fetchAllTimeStats();
    }, [orgId, allTimeStatsVersion]); // 최초 1회 + 업로드/삭제(refreshAllTimeStats)시에만 재조회

    // 고유 대상자명 (자동완성용)
    const uniqueBeneficiaryNames = useMemo(() => {
        const names = Array.from(new Set(savedList.map(v => v.beneficiaryName)));
        return names.sort((a, b) => a.localeCompare(b));
    }, [savedList]);

    // 필터링된 목록
    const filteredList = useMemo(() => {
        if (!searchName.trim()) return savedList;
        return savedList.filter(v =>
            v.beneficiaryName.includes(searchName.trim())
        );
    }, [savedList, searchName]);

    // 해당 월 일괄 삭제
    const executeDeleteMonth = async () => {
        if (!orgId || savedList.length === 0) return;
        setDeleting(true);
        try {
            // 배치 삭제도 도메인 계층으로 이동 — 훅에서 writeBatch 를 직접 만들지 않는다 (ADR-0003)
            await deleteVoucherPaymentsByIds(savedList.map(row => row.id));
            toast.success('삭제 완료되었습니다. 이제 수정된 방식으로 다시 업로드해주세요.');
            fetchSaved(selectedMonth);
            refreshAllTimeStats();
        } catch (err) {
            logger.error('[VoucherUpload] 전체 삭제 실패:', err);
        toast.error('삭제 중 오류가 발생했습니다.');
        } finally {
            setDeleting(false);
        }
    };

    return {
        orgId,
        userData,
        monthOptions,
        selectedMonth,
        setSelectedMonth,
        searchName,
        setSearchName,
        currentPage,
        setCurrentPage,
        savedList,
        filteredList,
        loadingSaved,
        allTimeStats,
        totalBeneficiariesCount,
        uniqueBeneficiaryNames,
        uploading,
        setUploading,
        deleting,
        executeDeleteMonth,
        fetchSaved,
        refreshAllTimeStats
    };
}
