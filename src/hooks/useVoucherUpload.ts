import { useState, useEffect, useMemo, useCallback } from 'react';
import { db } from '../lib/firebase';
import { collection, writeBatch, doc, query, where, getDocs, getCountFromServer } from 'firebase/firestore';
import * as XLSX from 'xlsx';
import { toast } from 'react-hot-toast';
import { useAuth } from './useAuth';
import { logger } from '../lib/logger';

export interface VoucherRow {
    seq: number;
    approvedAt: string;
    paymentType?: string;
    businessType?: string;
    serviceType: string;
    beneficiaryName: string;
    targetPersonnel?: string;
    providerName?: string;
    amount: number;
    usedHours: number;
    startTime?: string;
    endTime?: string;
    paymentMethod?: string;
    retroactiveReason?: string;
}

export interface SavedVoucher extends VoucherRow {
    id: string;
    yearMonth: string;
}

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

export function parseAmount(val: unknown): number {
    if (typeof val === 'number') return val;
    const str = String(val || '0').replace(/[^0-9.-]+/g, '');
    return Number(str) || 0;
}

/** 430 -> 4시간 30분(4.5), 600 -> 6시간(6.0), 30 -> 30분(0.5) */
export function parseUsedHours(val: unknown): number {
    const raw = Number(val || 0);
    if (isNaN(raw) || raw === 0) return 0;
    
    const hours = Math.floor(raw / 100);
    const minutes = raw % 100;
    return hours + (minutes / 60);
}

export function parseDateString(val: unknown): string {
    if (!val) return '';
    if (typeof val === 'number' && val > 20000) {
        const excelEpoch = new Date(Date.UTC(1899, 11, 30));
        const dt = new Date(excelEpoch.getTime() + val * 86400000);
        return dt.toISOString().split('T')[0];
    }
    let str = String(val).trim();
    str = str.replace(/\.\s*/g, '-').replace(/-+$/, '');
    return str;
}

/** 엑셀 데이터에서 yyyy-MM 감지 */
export function detectYearMonth(rows: VoucherRow[]): string {
    const today = new Date();
    const fallback = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}`;
    const first = rows.find(r => r.approvedAt && r.approvedAt.length >= 7);
    if (!first) return fallback;
    return first.approvedAt.substring(0, 7);
}

export function getRowYearMonth(row: VoucherRow, fallback: string): string {
    let dateStr = '';
    // startTime에서 yyyy-MM 추출 시도
    if (row.startTime) {
        const stStr = String(row.startTime).trim();
        const numVal = Number(stStr);
        if (!isNaN(numVal) && numVal > 20000) {
            const excelEpoch = new Date(Date.UTC(1899, 11, 30));
            const dt = new Date(excelEpoch.getTime() + numVal * 86400000);
            dateStr = dt.toISOString().split('T')[0];
        } else {
            dateStr = stStr.substring(0, 10).replace(/[\\/.]/g, '-');
        }
    }
    
    if (/^\d{4}-\d{2}/.test(dateStr)) {
        return dateStr.substring(0, 7);
    }
    
    // approvedAt에서 추출 시도
    if (row.approvedAt && /^\d{4}-\d{2}/.test(row.approvedAt)) {
        return row.approvedAt.substring(0, 7);
    }
    
    return fallback;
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
            const s = await getDocs(query(
                collection(db, 'voucherPayments'),
                where('orgId', '==', orgId),
                where('yearMonth', '==', ym)
            ));
            
            const rawList = s.docs.map(d => ({ id: d.id, ...d.data() } as SavedVoucher));
            rawList.sort((a, b) => a.seq - b.seq);
            
            setSavedList(rawList);
        } catch (err) {
            logger.error('[VoucherUpload] 조회 실패:', err);
        toast.error('[VoucherUpload] 조회 실패:');} finally {
            setLoadingSaved(false);
        }
    }, [orgId]);

    useEffect(() => {
        if (orgId) fetchSaved(selectedMonth);
    }, [orgId, selectedMonth, fetchSaved]);

    // 전체 누적 통계 데이터 가져오기
    useEffect(() => {
        if (!orgId) return;
        const fetchAllTimeStats = async () => {
            setAllTimeStats(prev => ({ ...prev, loading: true }));
            try {
                const s = await getDocs(query(collection(db, 'voucherPayments'), where('orgId', '==', orgId)));
                const docs = s.docs.map(d => d.data() as { approvedAt?: string, beneficiaryName: string });
                
                if (docs.length === 0) {
                    setAllTimeStats({ startDate: '-', endDate: '-', totalCount: 0, uniqueBeneficiaries: 0, loading: false });
                    return;
                }

                const dates = docs.map(d => d.approvedAt).filter((d): d is string => Boolean(d)).sort();
                const uniqueNames = new Set(docs.map(d => d.beneficiaryName).filter(Boolean));

                setAllTimeStats({
                    startDate: dates.length > 0 ? dates[0] : '-',
                    endDate: dates.length > 0 ? dates[dates.length - 1] : '-',
                    totalCount: docs.length,
                    uniqueBeneficiaries: uniqueNames.size,
                    loading: false
                });
            } catch (err) {
                logger.error('[VoucherUpload] 전체 통계 조회 실패:', err);
        toast.error('[VoucherUpload] 전체 통계 조회 실패:');setAllTimeStats(prev => ({ ...prev, loading: false }));
            }
        };
        fetchAllTimeStats();
    }, [orgId, savedList]); // savedList 갱신 시 함께 갱신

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
            const BATCH_SIZE = 250;
            const totalChunks = Math.ceil(savedList.length / BATCH_SIZE);
            for (let i = 0; i < savedList.length; i += BATCH_SIZE) {
                const chunk = savedList.slice(i, i + BATCH_SIZE);
                const batch = writeBatch(db);
                chunk.forEach(row => {
                    const ref = doc(db, 'voucherPayments', row.id);
                    batch.delete(ref);
                });
                logger.info(`[Batch] Committing delete chunk ${Math.floor(i / BATCH_SIZE) + 1}/${totalChunks}...`);
                await batch.commit();
            }
            toast.success('삭제 완료되었습니다. 이제 수정된 방식으로 다시 업로드해주세요.');
            fetchSaved(selectedMonth);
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
        fetchSaved
    };
}
