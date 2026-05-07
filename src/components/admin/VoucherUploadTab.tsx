/**
 * VoucherUploadTab — 바우처 결제 데이터 조회 및 엑셀 업로드
 * 데이터 확인/검색을 중심으로 UI를 개편하고 업로드는 모달창에서 처리합니다.
 */
import { useState, useEffect, useRef, useMemo } from 'react';
import { useAuth } from '../../hooks/useAuth';
import { db } from '../../lib/firebase';
import { toast } from 'react-hot-toast';
import { collection, writeBatch, doc, serverTimestamp, query, where, getDocs, getCountFromServer } from 'firebase/firestore';
import * as XLSX from 'xlsx';

import { CreditCard, Upload } from 'lucide-react';
import ConfirmModal from '../common/ConfirmModal';

interface VoucherRow {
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

interface SavedVoucher extends VoucherRow {
    id: string;
    yearMonth: string;
}

/** 지난 24개월 목록 (yyyy-MM 형식) */
function getMonthOptions(): string[] {
    const opts: string[] = [];
    const now = new Date();
    for (let i = 0; i < 24; i++) {
        const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
        opts.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
    }
    return opts;
}

function formatYearMonth(ym: string) {
    const [y, m] = ym.split('-');
    return `${y}년 ${m}월`;
}

function parseAmount(val: unknown): number {
    if (typeof val === 'number') return val;
    const str = String(val || '0').replace(/[^0-9.-]+/g, '');
    return Number(str) || 0;
}

/** 430 -> 4시간 30분(4.5), 600 -> 6시간(6.0), 30 -> 30분(0.5) */
function parseUsedHours(val: unknown): number {
    const raw = Number(val || 0);
    if (isNaN(raw) || raw === 0) return 0;
    
    const hours = Math.floor(raw / 100);
    const minutes = raw % 100;
    return hours + (minutes / 60);
}

function parseDateString(val: unknown): string {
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
function detectYearMonth(rows: VoucherRow[]): string {
    const today = new Date();
    const fallback = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}`;
    const first = rows.find(r => r.approvedAt && r.approvedAt.length >= 7);
    if (!first) return fallback;
    return first.approvedAt.substring(0, 7);
}

function getRowYearMonth(row: VoucherRow, fallback: string): string {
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

export default function VoucherUploadTab() {
    const { userData } = useAuth();
    const orgId = userData?.organizationId || '';
    const fileRef = useRef<HTMLInputElement>(null);

    const monthOptions = useMemo(() => getMonthOptions(), []);

    const [isUploadModalOpen, setIsUploadModalOpen] = useState(false);
    const [preview, setPreview] = useState<VoucherRow[]>([]);
    const [detectedYearMonth, setDetectedYearMonth] = useState('');
    const [fileName, setFileName] = useState('');
    const [uploading, setUploading] = useState(false);
    const [deleting, setDeleting] = useState(false);
    const [successMsg, setSuccessMsg] = useState('');
    const [errorMsg, setErrorMsg] = useState('');
    const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false);

    // 필터 상태 추가
    const [selectedMonth, setSelectedMonth] = useState(monthOptions[0]);
    const [savedList, setSavedList] = useState<SavedVoucher[]>([]);
    const [loadingSaved, setLoadingSaved] = useState(false);
    const [totalBeneficiariesCount, setTotalBeneficiariesCount] = useState(0);

    // 전체 누적 데이터 상태
    interface AllTimeStats {
        startDate: string;
        endDate: string;
        totalCount: number;
        uniqueBeneficiaries: number;
        loading: boolean;
    }
    const [allTimeStats, setAllTimeStats] = useState<AllTimeStats>({
        startDate: '-', endDate: '-', totalCount: 0, uniqueBeneficiaries: 0, loading: false
    });

    // 검색 필터 (클라이언트 사이드) 및 자동완성
    const [searchName, setSearchName] = useState('');
    const [showAutocomplete, setShowAutocomplete] = useState(false);
    const [selectedIndex, setSelectedIndex] = useState(-1);
    const searchRef = useRef<HTMLDivElement>(null);

    // 외부 클릭 시 자동완성 닫기
    useEffect(() => {
        function handleClickOutside(event: MouseEvent) {
            if (searchRef.current && !searchRef.current.contains(event.target as Node)) {
                setShowAutocomplete(false);
            }
        }
        document.addEventListener('mousedown', handleClickOutside);
        return () => document.removeEventListener('mousedown', handleClickOutside);
    }, []);

    // 고유 대상자명 추출
    const uniqueBeneficiaryNames = useMemo(() => {
        const names = Array.from(new Set(savedList.map(v => v.beneficiaryName)));
        return names.sort((a, b) => a.localeCompare(b));
    }, [savedList]);

    // 자동완성 옵션 필터링
    const autocompleteOptions = useMemo(() => {
        if (!searchName.trim()) return uniqueBeneficiaryNames;
        return uniqueBeneficiaryNames.filter(name => name.includes(searchName.trim()));
    }, [searchName, uniqueBeneficiaryNames]);

    useEffect(() => {
        setSelectedIndex(-1);
    }, [autocompleteOptions]);

    const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
        if (!showAutocomplete && e.key === 'ArrowDown') {
            setShowAutocomplete(true);
            return;
        }

        if (!showAutocomplete) return;

        if (e.key === 'ArrowDown') {
            e.preventDefault();
            setSelectedIndex(prev => (prev < autocompleteOptions.length - 1 ? prev + 1 : prev));
        } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            setSelectedIndex(prev => (prev > 0 ? prev - 1 : -1));
        } else if (e.key === 'Enter') {
            e.preventDefault();
            if (selectedIndex >= 0 && selectedIndex < autocompleteOptions.length) {
                setSearchName(autocompleteOptions[selectedIndex]);
                setShowAutocomplete(false);
                setSelectedIndex(-1);
            }
        } else if (e.key === 'Escape') {
            setShowAutocomplete(false);
            setSelectedIndex(-1);
        }
    };


    // 필터링된 목록
    const filteredList = useMemo(() => {
        if (!searchName.trim()) return savedList;
        return savedList.filter(v =>
            v.beneficiaryName.includes(searchName.trim())
        );
    }, [savedList, searchName]);

    // 페이지네이션 상태 및 로직 추가
    const [currentPage, setCurrentPage] = useState(1);
    const itemsPerPage = 20;

    // 필터 조건 변경 시 1페이지로 리셋
    useEffect(() => {
        setCurrentPage(1);
    }, [searchName, selectedMonth]);

    const totalPages = Math.max(1, Math.ceil(filteredList.length / itemsPerPage));
    const paginatedList = useMemo(() => {
        const start = (currentPage - 1) * itemsPerPage;
        return filteredList.slice(start, start + itemsPerPage);
    }, [filteredList, currentPage]);

    // 페이지네이션 버튼 그룹 (5개 단위)
    const pageGroupSize = 5;
    const currentGroup = Math.ceil(currentPage / pageGroupSize);
    const startPage = (currentGroup - 1) * pageGroupSize + 1;
    const endPage = Math.min(startPage + pageGroupSize - 1, totalPages);
    const pageNumbers = Array.from({ length: endPage - startPage + 1 }, (_, i) => startPage + i);

    // 날짜 범위 통계
    const dateRange = useMemo(() => {
        if (!filteredList.length) return null;
        const dates = filteredList
            .map(v => v.approvedAt)
            .filter(Boolean)
            .sort();
        return { min: dates[0], max: dates[dates.length - 1] };
    }, [filteredList]);

    // 대시보드 지표
    const totalAmount = useMemo(() => filteredList.reduce((sum, item) => sum + (item.amount || 0), 0), [filteredList]);
    const totalUsedHours = useMemo(() => filteredList.reduce((sum, item) => sum + (item.usedHours || 0), 0), [filteredList]);

    // 이용자 통계
    const activeBeneficiariesCount = useMemo(() => {
        const uniqueNames = new Set(filteredList.map(v => v.beneficiaryName));
        return uniqueNames.size;
    }, [filteredList]);

    const usageRate = totalBeneficiariesCount > 0 
        ? Math.round((activeBeneficiariesCount / totalBeneficiariesCount) * 100) 
        : 0;
    
    const inactiveCount = Math.max(0, totalBeneficiariesCount - activeBeneficiariesCount);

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
                console.error('[VoucherUpload] 대상자 수 조회 실패', err);
            }
        };
        fetchBeneficiariesCount();
    }, [orgId]);

    // 전체 누적 통계 데이터 가져오기 (savedList 변경 시 갱신)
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
                console.error('[VoucherUpload] 전체 통계 조회 실패:', err);
                setAllTimeStats(prev => ({ ...prev, loading: false }));
            }
        };
        fetchAllTimeStats();
    }, [orgId, savedList]);

    // 저장된 바우처 조회 (선택된 월 기준)
    const fetchSaved = async (ym: string) => {
        if (!orgId) return;
        setLoadingSaved(true);
        setSavedList([]);
        try {
            // orderBy('seq')를 파이어스토어 쿼리에서 제외하고 클라이언트 측에서 정렬하여 복합 인덱스 에러 방지
            const s = await getDocs(query(
                collection(db, 'voucherPayments'),
                where('orgId', '==', orgId),
                where('yearMonth', '==', ym)
            ));
            
            const rawList = s.docs.map(d => ({ id: d.id, ...d.data() } as SavedVoucher));
            rawList.sort((a, b) => a.seq - b.seq);
            
            setSavedList(rawList);
        } catch (err) {
            console.error('[VoucherUpload] 조회 실패:', err);
        } finally {
            setLoadingSaved(false);
        }
    };

    useEffect(() => {
        if (orgId) fetchSaved(selectedMonth);
    }, [orgId, selectedMonth]); // eslint-disable-line react-hooks/exhaustive-deps

    // 모달 닫기 처리
    const handleCloseModal = () => {
        if (uploading) return;
        setIsUploadModalOpen(false);
        setPreview([]);
        setFileName('');
        setDetectedYearMonth('');
        setErrorMsg('');
        setSuccessMsg('');
        if (fileRef.current) fileRef.current.value = '';
    };

    // 엑셀 파싱
    const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (!file) return;
        setFileName(file.name);
        setErrorMsg('');
        setPreview([]);
        setDetectedYearMonth('');

        const reader = new FileReader();
        reader.onload = (evt) => {
            try {
                const data = new Uint8Array(evt.target?.result as ArrayBuffer);
                const wb = XLSX.read(data, { type: 'array' });
                const sheetName = wb.SheetNames.find(n => n.includes('결제승인')) || wb.SheetNames[0];
                const ws = wb.Sheets[sheetName];
                const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(ws, { defval: '' });

                const parsed: VoucherRow[] = rows
                    .map((r, i) => ({
                        seq: i + 1,
                        approvedAt: parseDateString(r['승인일시'] || r['결제일시']),
                        paymentType: String(r['결제구분'] || ''),
                        businessType: String(r['사업유형'] || ''),
                        serviceType: String(r['서비스유형'] || r['서비스종류'] || r['서비스명'] || '주간활동'),
                        beneficiaryName: String(r['대상자명'] || r['이용자명'] || r['성명'] || r['수급자명'] || ''),
                        targetPersonnel: String(r['대상자 인원'] || ''),
                        providerName: String(r['제공인력명'] || ''),
                        amount: parseAmount(r['총금액'] || r['결제금액'] || r['금액']),
                        usedHours: parseUsedHours(r['총시간'] || r['이용시간'] || r['시간']),
                        startTime: String(r['시작시간'] || ''),
                        endTime: String(r['종료시간'] || ''),
                        paymentMethod: String(r['결제방식'] || ''),
                        retroactiveReason: String(r['소급사유'] || ''),
                    }))
                    .filter(r => r.beneficiaryName);

                const detected = detectYearMonth(parsed);
                setPreview(parsed);
                setDetectedYearMonth(detected);
            } catch {
                setErrorMsg('엑셀 파일을 읽는 중 오류가 발생했습니다. 형식을 확인해주세요.');
            }
        };
        reader.readAsArrayBuffer(file);
    };

    // Firestore 저장 — writeBatch (500건 단위)
    const handleUpload = async () => {
        if (!preview.length || !orgId) return;
        setUploading(true);
        setErrorMsg('');
        try {
            const BATCH_SIZE = 500;
            const uploadedBy = userData?.name || '';
            const targetYearMonth = detectedYearMonth || monthOptions[0];

            for (let i = 0; i < preview.length; i += BATCH_SIZE) {
                const chunk = preview.slice(i, i + BATCH_SIZE);
                const batch = writeBatch(db);
                chunk.forEach(row => {
                    const rowYearMonth = getRowYearMonth(row, targetYearMonth);
                    const ref = doc(collection(db, 'voucherPayments'));
                    batch.set(ref, {
                        orgId,
                        yearMonth: rowYearMonth,
                        ...row,
                        uploadedBy,
                        createdAt: serverTimestamp(),
                    });
                });
                await batch.commit();
            }

            setSuccessMsg(`${formatYearMonth(targetYearMonth)} 데이터 ${preview.length}건이 저장되었습니다!`);
            
            // 데이터 새로고침 및 성공 딜레이 후 모달 닫기
            setSelectedMonth(targetYearMonth);
            fetchSaved(targetYearMonth);
            
            setTimeout(() => {
                handleCloseModal();
            }, 1500);

        } catch (err) {
            console.error('[VoucherUpload] 저장 실패:', err);
            setErrorMsg('저장 중 오류가 발생했습니다. 개발자 콘솔(F12)을 확인해주세요.');
        } finally {
            setUploading(false);
        }
    };

    // 해당 월 일괄 삭제 모달 띄우기
    const handleDeleteMonth = () => {
        if (!orgId || savedList.length === 0) return;
        setIsDeleteModalOpen(true);
    };

    // 실제 삭제 실행
    const executeDeleteMonth = async () => {
        setIsDeleteModalOpen(false);
        setDeleting(true);
        try {
            const BATCH_SIZE = 500;
            for (let i = 0; i < savedList.length; i += BATCH_SIZE) {
                const chunk = savedList.slice(i, i + BATCH_SIZE);
                const batch = writeBatch(db);
                chunk.forEach(row => {
                    const ref = doc(db, 'voucherPayments', row.id);
                    batch.delete(ref);
                });
                await batch.commit();
            }
            toast.success('삭제 완료되었습니다. 이제 수정된 방식으로 다시 업로드해주세요.');
            fetchSaved(selectedMonth);
        } catch (err) {
            console.error('[VoucherUpload] 전체 삭제 실패:', err);
            toast.error('삭제 중 오류가 발생했습니다.');
        } finally {
            setDeleting(false);
        }
    };

    return (
        <div className="w-full mx-auto animate-fade-in space-y-6">
            
            {/* 상단 헤더 영역 */}
            <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 relative">
                <div className="sm:w-1/3">
                    <h1 className="text-2xl font-bold text-surface-900 dark:text-surface-50 flex items-center gap-2">
                        <CreditCard className="w-6 h-6 text-primary-500" />
                        바우처 결제 데이터
                    </h1>
                    <p className="text-sm text-surface-500 dark:text-surface-400 mt-1">결제 승인 내역을 확인하고 전체 현황을 관리합니다.</p>
                </div>
                
                <div className="flex gap-2 w-full sm:w-auto">
                    <button 
                        onClick={() => setIsUploadModalOpen(true)}
                        className="btn btn-primary w-full sm:w-auto shadow-sm"
                    >
                        <Upload className="w-4 h-4 mr-2" />
                        데이터 일괄 업로드
                    </button>
                </div>
            </div>

            {/* 전체 누적 통계 배너 (All-time Dashboard) */}
            <div className="bg-gradient-to-r from-surface-800 to-surface-900 dark:from-surface-900 dark:to-black rounded-2xl p-5 sm:p-6 text-white shadow-lg relative overflow-hidden">
                <div className="absolute right-0 top-0 w-64 h-64 bg-primary-500/10 rounded-full blur-3xl -translate-y-1/2 translate-x-1/3"></div>
                <div className="absolute left-0 bottom-0 w-48 h-48 bg-emerald-500/10 rounded-full blur-3xl translate-y-1/2 -translate-x-1/2"></div>
                
                <div className="relative z-10 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
                    <div className="flex flex-col gap-1.5">
                        <span className="text-surface-400 font-medium text-sm flex items-center gap-2">
                            <svg className="w-4 h-4 text-primary-400" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
                                <path strokeLinecap="round" strokeLinejoin="round" d="M20.25 6.375c0 2.278-3.694 4.125-8.25 4.125S3.75 8.653 3.75 6.375m16.5 0c0-2.278-3.694-4.125-8.25-4.125S3.75 4.097 3.75 6.375m16.5 0v11.25c0 2.278-3.694 4.125-8.25 4.125s-8.25-1.847-8.25-4.125V6.375m16.5 0v3.75m-16.5-3.75v3.75m16.5 0v3.75C20.25 16.153 16.556 18 12 18s-8.25-1.847-8.25-4.125v-3.75m16.5 0c0 2.278-3.694 4.125-8.25 4.125s-8.25-1.847-8.25-4.125" />
                            </svg>
                            DB 누적 전체 데이터
                        </span>
                        <h3 className="text-xl sm:text-2xl font-bold tracking-tight">
                            총 {allTimeStats.loading ? '...' : <span className="text-primary-400">{allTimeStats.totalCount.toLocaleString()}</span>}건의 결제 내역이 보관되어 있습니다.
                        </h3>
                    </div>
                    
                    <div className="flex flex-wrap gap-6 sm:gap-10">
                        <div className="flex flex-col gap-1.5 border-l border-surface-700 pl-6">
                            <span className="text-surface-400 text-[11px] font-semibold uppercase tracking-wider">데이터 수집 기간</span>
                            <span className="font-semibold text-surface-100 flex items-center gap-2">
                                {allTimeStats.loading ? '계산 중...' : (
                                    <>
                                        <span className="bg-surface-800/80 backdrop-blur-sm px-2.5 py-1 rounded-md text-sm shadow-inner">{allTimeStats.startDate}</span>
                                        <span className="text-surface-500 font-light">~</span>
                                        <span className="bg-surface-800/80 backdrop-blur-sm px-2.5 py-1 rounded-md text-sm shadow-inner">{allTimeStats.endDate}</span>
                                    </>
                                )}
                            </span>
                        </div>
                        <div className="flex flex-col gap-1.5 border-l border-surface-700 pl-6">
                            <span className="text-surface-400 text-[11px] font-semibold uppercase tracking-wider">결제 이력 대상자 수</span>
                            <span className="font-extrabold text-2xl text-emerald-400">
                                {allTimeStats.loading ? '...' : allTimeStats.uniqueBeneficiaries.toLocaleString()}<span className="text-sm text-emerald-600 ml-1 font-semibold">명</span>
                            </span>
                        </div>
                    </div>
                </div>
            </div>

            {/* 월별 조회 필터 */}
            <div className="glass-card p-4 relative z-[100]">
                <div className="flex flex-col sm:flex-row gap-4 items-end">
                    {/* 월 선택 */}
                    <div className="flex-1 w-full">
                        <label className="block text-xs font-semibold text-surface-500 mb-1.5">조회 월</label>
                        <select
                            value={selectedMonth}
                            onChange={e => setSelectedMonth(e.target.value)}
                            className="input text-sm w-full font-medium"
                        >
                            {monthOptions.map(m => (
                                <option key={m} value={m} className="dark:bg-surface-800 dark:text-surface-100">{formatYearMonth(m)}</option>
                            ))}
                        </select>
                    </div>
                    {/* 대상자명 검색 */}
                    <div className="flex-1 w-full relative" ref={searchRef}>
                        <label className="block text-xs font-semibold text-surface-500 mb-1.5">대상자명 검색</label>
                        <div className="relative">
                            <svg className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-surface-400" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
                                <path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-5.197-5.197m0 0A7.5 7.5 0 1 0 5.196 5.196a7.5 7.5 0 0 0 10.607 10.607Z" />
                            </svg>
                            <input
                                type="text"
                                placeholder="이름 입력..."
                                value={searchName}
                                onChange={e => {
                                    setSearchName(e.target.value);
                                    setShowAutocomplete(true);
                                }}
                                onFocus={() => setShowAutocomplete(true)}
                                onKeyDown={handleKeyDown}
                                className="input text-sm pl-9 w-full focus:ring-2 focus:ring-primary-500"
                            />
                        </div>
                        {showAutocomplete && autocompleteOptions.length > 0 && (
                            <div className="absolute z-[110] w-full mt-1 bg-white dark:bg-surface-800 border border-surface-200 dark:border-surface-700 rounded-xl shadow-lg max-h-60 overflow-y-auto custom-scrollbar">
                                <ul className="py-1">
                                    {autocompleteOptions.map((name, index) => (
                                        <li 
                                            key={name}
                                            onClick={() => {
                                                setSearchName(name);
                                                setShowAutocomplete(false);
                                                setSelectedIndex(-1);
                                            }}
                                            className={`px-4 py-2 cursor-pointer text-sm transition-colors ${
                                                selectedIndex === index 
                                                    ? 'bg-primary-50 dark:bg-primary-900/30 text-primary-900 dark:text-primary-100' 
                                                    : 'hover:bg-surface-50 dark:hover:bg-surface-700 text-surface-900 dark:text-surface-100'
                                            }`}
                                        >
                                            {name}
                                        </li>
                                    ))}
                                </ul>
                            </div>
                        )}
                    </div>
                    {/* 삭제 버튼 */}
                    <div className="flex-none pb-0.5">
                        <button 
                            onClick={handleDeleteMonth}
                            disabled={loadingSaved || savedList.length === 0 || deleting}
                            className="btn-danger flex items-center justify-center gap-2 text-sm px-4 py-2 w-full sm:w-auto min-w-[140px]"
                        >
                            {deleting ? (
                                <div className="w-4 h-4 spinner border-red-200" />
                            ) : (
                                <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
                                    <path strokeLinecap="round" strokeLinejoin="round" d="M14.74 9l-.346 9m-4.788 0L9.26 9m9.968-3.21c.342.052.682.107 1.022.166m-1.022-.165L18.16 19.673a2.25 2.25 0 01-2.244 2.077H8.084a2.25 2.25 0 01-2.244-2.077L4.772 5.79m14.456 0a48.108 48.108 0 00-3.478-.397m-12 .562c.34-.059.68-.114 1.022-.165m0 0a48.11 48.11 0 013.478-.397m7.5 0v-.916c0-1.18-.91-2.164-2.09-2.201a51.964 51.964 0 00-3.32 0c-1.18.037-2.09 1.022-2.09 2.201v.916m7.5 0a48.667 48.667 0 00-7.5 0" />
                                </svg>
                            )}
                            {deleting ? '삭제 중...' : '해당 월 전체 삭제'}
                        </button>
                    </div>
                </div>
            </div>

            {/* 대시보드 위젯 영역 (검색된 결과 기준) */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="glass-card p-5 flex flex-col justify-center border-l-4 border-l-surface-400 dark:border-l-surface-600 relative overflow-hidden group">
                    <div className="absolute -right-4 -top-4 opacity-5 group-hover:opacity-10 transition-opacity">
                        <svg className="w-24 h-24 text-surface-900 dark:text-white" fill="currentColor" viewBox="0 0 24 24"><path d="M19 3H5c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h14c1.1 0 2-.9 2-2V5c0-1.1-.9-2-2-2zm-5 14H7v-2h7v2zm3-4H7v-2h10v2zm0-4H7V7h10v2z"/></svg>
                    </div>
                    <span className="text-xs font-semibold text-surface-500 mb-1 relative z-10">결제 승인 건수</span>
                    <span className="text-2xl font-extrabold text-surface-900 dark:text-surface-100 relative z-10">{filteredList.length.toLocaleString()} <span className="text-sm font-medium text-surface-500">건</span></span>
                    {dateRange && (
                        <p className="text-[10px] text-surface-400 mt-2 relative z-10">{dateRange.min} ~ {dateRange.max}</p>
                    )}
                </div>

                <div className="glass-card p-5 flex flex-col justify-center border-l-4 border-l-primary-500 relative overflow-hidden group">
                    <div className="absolute -right-4 -top-4 opacity-5 group-hover:opacity-10 transition-opacity">
                        <svg className="w-24 h-24 text-primary-900 dark:text-primary-300" fill="currentColor" viewBox="0 0 24 24"><path d="M11.8 10.9c-2.27-.59-3-1.2-3-2.15 0-1.09 1.01-1.85 2.7-1.85 1.78 0 2.44.85 2.5 2.1h2.21c-.07-1.72-1.12-3.3-3.21-3.81V3h-3v2.16c-1.94.42-3.5 1.68-3.5 3.61 0 2.31 1.91 3.46 4.7 4.13 2.5.6 3 1.48 3 2.41 0 .69-.49 1.79-2.7 1.79-2.06 0-2.87-.92-2.98-2.1h-2.2c.12 2.19 1.76 3.42 3.68 3.83V21h3v-2.15c1.95-.37 3.5-1.5 3.5-3.55 0-2.84-2.43-3.81-4.7-4.4z"/></svg>
                    </div>
                    <span className="text-xs font-semibold text-surface-500 mb-1 relative z-10">총 결제 금액</span>
                    <span className="text-2xl font-extrabold text-primary-600 dark:text-primary-400 relative z-10">{totalAmount.toLocaleString()} <span className="text-sm font-medium text-primary-700/50">원</span></span>
                </div>

                <div className="glass-card p-5 flex flex-col justify-center border-l-4 border-l-emerald-500 relative overflow-hidden group">
                    <div className="absolute -right-4 -top-4 opacity-5 group-hover:opacity-10 transition-opacity">
                        <svg className="w-24 h-24 text-emerald-900 dark:text-emerald-300" fill="currentColor" viewBox="0 0 24 24"><path d="M11.99 2C6.47 2 2 6.48 2 12s4.47 10 9.99 10C17.52 22 22 17.52 22 12S17.52 2 11.99 2zM12 20c-4.42 0-8-3.58-8-8s3.58-8 8-8 8 3.58 8 8-3.58 8-8 8zm.5-13H11v6l5.25 3.15.75-1.23-4.5-2.67z"/></svg>
                    </div>
                    <span className="text-xs font-semibold text-surface-500 mb-1 relative z-10">총 제공 시간</span>
                    <span className="text-2xl font-extrabold text-emerald-600 dark:text-emerald-400 relative z-10">{totalUsedHours.toLocaleString()} <span className="text-sm font-medium text-emerald-700/50">시간</span></span>
                </div>

                <div className="glass-card p-5 flex flex-col justify-center border-l-4 border-l-violet-500 relative overflow-hidden group">
                    <div className="absolute -right-4 -top-4 opacity-5 group-hover:opacity-10 transition-opacity">
                        <svg className="w-24 h-24 text-violet-900 dark:text-violet-300" fill="currentColor" viewBox="0 0 24 24"><path d="M16 11c1.66 0 2.99-1.34 2.99-3S17.66 5 16 5c-1.66 0-3 1.34-3 3s1.34 3 3 3zm-8 0c1.66 0 2.99-1.34 2.99-3S9.66 5 8 5C6.34 5 5 6.34 5 8s1.34 3 3 3zm0 2c-2.33 0-7 1.17-7 3.5V19h14v-2.5c0-2.33-4.67-3.5-7-3.5zm8 0c-.29 0-.62.02-.97.05 1.16.84 1.97 1.97 1.97 3.45V19h6v-2.5c0-2.33-4.67-3.5-7-3.5z"/></svg>
                    </div>
                    <div className="flex items-center justify-between mb-1 relative z-10">
                        <span className="text-xs font-semibold text-surface-500">당월 이용자 현황</span>
                        <span className="text-[10px] font-bold px-1.5 py-0.5 bg-violet-100 text-violet-700 dark:bg-violet-900/30 dark:text-violet-300 rounded">
                            이용률 {usageRate}%
                        </span>
                    </div>
                    <div className="flex items-end gap-2 relative z-10">
                        <span className="text-2xl font-extrabold text-violet-600 dark:text-violet-400">
                            {activeBeneficiariesCount.toLocaleString()} <span className="text-sm font-medium text-violet-700/50">명</span>
                        </span>
                        <span className="text-xs font-medium text-surface-400 mb-1">
                            / 전체 {totalBeneficiariesCount}명
                        </span>
                    </div>
                    <p className="text-[10px] text-surface-400 mt-2 relative z-10">
                        결제 내역 없음: <span className="text-rose-500 font-semibold">{inactiveCount}명</span>
                    </p>
                </div>
            </div>

            {/* 결과 목록 테이블 */}
            <div className="glass-card overflow-hidden">
                <div className="p-4 border-b border-surface-100 dark:border-surface-800 bg-surface-50/50 dark:bg-surface-800/50">
                    <h3 className="text-sm font-bold text-surface-700 dark:text-surface-300">결제 내역 목록</h3>
                </div>
                <div className="p-4">
                    {loadingSaved && (
                        <div className="flex justify-center py-8">
                            <div className="w-6 h-6 spinner" />
                        </div>
                    )}
                    {!loadingSaved && filteredList.length === 0 && (
                        <div className="text-center py-12">
                            <svg className="w-12 h-12 text-surface-300 mx-auto mb-3" fill="none" viewBox="0 0 24 24" strokeWidth={1} stroke="currentColor">
                                <path strokeLinecap="round" strokeLinejoin="round" d="M19.5 14.25v-2.625a3.375 3.375 0 0 0-3.375-3.375h-1.5A1.125 1.125 0 0 1 13.5 7.125v-1.5a3.375 3.375 0 0 0-3.375-3.375H8.25m2.25 0H5.625c-.621 0-1.125.504-1.125 1.125v17.25c0 .621.504 1.125 1.125 1.125h12.75c.621 0 1.125-.504 1.125-1.125V11.25a9 9 0 0 0-9-9Z" />
                            </svg>
                            <p className="text-sm text-surface-500 font-medium">
                                {searchName ? `"${searchName}"에 해당하는 결제 내역이 없습니다` : `${formatYearMonth(selectedMonth)} 등록된 결제 내역이 없습니다.`}
                            </p>
                        </div>
                    )}
                    {!loadingSaved && filteredList.length > 0 && (
                        <div className="space-y-4">
                            <div className="space-y-2">
                                {paginatedList.map(v => (
                                    <div key={v.id} className="flex flex-col sm:flex-row sm:items-center gap-3 p-3 rounded-lg hover:bg-surface-50 dark:hover:bg-surface-800/50 transition-colors border border-transparent hover:border-surface-200 dark:hover:border-surface-700">
                                        <div className="flex items-center gap-4 flex-1">
                                            <div className="text-center shrink-0 w-16 bg-surface-100 dark:bg-surface-800 rounded py-1">
                                                <p className="text-xs font-medium text-surface-500">
                                                    {v.approvedAt?.substring(5) || ''}
                                                </p>
                                            </div>
                                            <div className="flex-1 min-w-0">
                                                <div className="flex items-center gap-2 mb-0.5">
                                                    <p className="text-sm font-bold text-surface-900 dark:text-surface-100">
                                                        {v.beneficiaryName}
                                                    </p>
                                                    <span className="text-[10px] px-1.5 py-0.5 bg-surface-200 dark:bg-surface-700 text-surface-600 dark:text-surface-300 rounded">
                                                        {v.providerName || '제공인력 없음'}
                                                    </span>
                                                </div>
                                                <p className="text-xs text-surface-500">
                                                    <span className={v.paymentType === '승인취소' ? 'text-red-500 font-medium' : 'text-emerald-600 dark:text-emerald-400 font-medium'}>
                                                        {v.paymentType || '결제'}
                                                    </span>
                                                    <span className="mx-1.5">·</span>{v.serviceType}<span className="mx-1.5">·</span>{v.usedHours}시간
                                                </p>
                                            </div>
                                        </div>
                                        <div className="flex sm:flex-col items-center sm:items-end justify-between sm:justify-center pl-16 sm:pl-0 shrink-0">
                                            <span className={`text-sm font-bold ${v.paymentType === '승인취소' ? 'text-red-500 line-through' : 'text-primary-600 dark:text-primary-400'}`}>
                                                {v.amount.toLocaleString()}원
                                            </span>
                                        </div>
                                    </div>
                                ))}
                            </div>

                            {/* 페이지네이션 컨트롤 */}
                            {totalPages > 1 && (
                                <div className="flex items-center justify-center gap-1 pt-4 border-t border-surface-100 dark:border-surface-800">
                                    <button 
                                        onClick={() => setCurrentPage(prev => Math.max(1, prev - 1))}
                                        disabled={currentPage === 1}
                                        className="p-1.5 rounded-lg text-surface-500 hover:bg-surface-100 dark:hover:bg-surface-800 disabled:opacity-30 transition-colors"
                                    >
                                        <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
                                            <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 19.5L8.25 12l7.5-7.5" />
                                        </svg>
                                    </button>
                                    
                                    {pageNumbers.map(num => (
                                        <button
                                            key={num}
                                            onClick={() => setCurrentPage(num)}
                                            className={`w-8 h-8 rounded-lg text-sm font-bold transition-colors ${
                                                currentPage === num
                                                    ? 'bg-primary-500 text-white shadow-sm'
                                                    : 'text-surface-600 dark:text-surface-300 hover:bg-surface-100 dark:hover:bg-surface-800'
                                            }`}
                                        >
                                            {num}
                                        </button>
                                    ))}

                                    <button 
                                        onClick={() => setCurrentPage(prev => Math.min(totalPages, prev + 1))}
                                        disabled={currentPage === totalPages}
                                        className="p-1.5 rounded-lg text-surface-500 hover:bg-surface-100 dark:hover:bg-surface-800 disabled:opacity-30 transition-colors"
                                    >
                                        <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
                                            <path strokeLinecap="round" strokeLinejoin="round" d="M8.25 4.5l7.5 7.5-7.5 7.5" />
                                        </svg>
                                    </button>
                                </div>
                            )}
                        </div>
                    )}
                </div>
            </div>

            {/* 엑셀 업로드 모달창 */}
            {isUploadModalOpen && (
                <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-surface-900/40 backdrop-blur-sm animate-fade-in">
                    <div className="bg-white dark:bg-surface-900 border border-surface-200 dark:border-surface-700 rounded-2xl shadow-2xl w-full max-w-2xl flex flex-col max-h-[90vh]">
                        {/* 모달 헤더 */}
                        <div className="flex items-center justify-between p-5 border-b border-surface-100 dark:border-surface-800">
                            <h2 className="text-lg font-bold text-surface-900 dark:text-surface-100">바우처 엑셀 데이터 일괄 업로드</h2>
                            <button onClick={handleCloseModal} disabled={uploading} className="p-2 -mr-2 text-surface-400 hover:text-surface-600 dark:hover:text-surface-200 rounded-lg hover:bg-surface-100 dark:hover:bg-surface-800 transition-colors">
                                <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
                                    <path strokeLinecap="round" strokeLinejoin="round" d="M6 18 18 6M6 6l12 12" />
                                </svg>
                            </button>
                        </div>
                        
                        {/* 모달 본문 */}
                        <div className="p-6 overflow-y-auto space-y-5">
                            <div className="bg-primary-50 dark:bg-primary-900/10 text-primary-800 dark:text-primary-200 p-4 rounded-xl text-sm">
                                <p><strong>'결제승인'</strong> 양식의 엑셀 파일(.xlsx)을 선택해 주세요.</p>
                                <p className="mt-1 opacity-80">파일 내 첫 번째 데이터의 승인일시를 기준으로 업로드 월이 자동 감지됩니다.</p>
                            </div>

                            <label
                                htmlFor="voucher-file-input"
                                className={`flex flex-col items-center justify-center w-full h-32 border-2 border-dashed rounded-xl cursor-pointer transition-colors ${fileName ? 'border-primary-400 bg-primary-50/50 dark:bg-primary-900/20' : 'border-surface-300 dark:border-surface-600 hover:border-primary-400 hover:bg-primary-50/30 dark:hover:bg-primary-900/10'}`}
                            >
                                <svg className={`w-8 h-8 mb-2 ${fileName ? 'text-primary-500' : 'text-surface-400'}`} fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
                                    {fileName ? (
                                        <path strokeLinecap="round" strokeLinejoin="round" d="M9 12.75 11.25 15 15 9.75M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z" />
                                    ) : (
                                        <path strokeLinecap="round" strokeLinejoin="round" d="M19.5 14.25v-2.625a3.375 3.375 0 0 0-3.375-3.375h-1.5A1.125 1.125 0 0 1 13.5 7.125v-1.5a3.375 3.375 0 0 0-3.375-3.375H8.25m2.25 0H5.625c-.621 0-1.125.504-1.125 1.125v17.25c0 .621.504 1.125 1.125 1.125h12.75c.621 0 1.125-.504 1.125-1.125V11.25a9 9 0 0 0-9-9Z" />
                                    )}
                                </svg>
                                <p className={`text-sm font-medium ${fileName ? 'text-primary-700 dark:text-primary-300' : 'text-surface-500'}`}>
                                    {fileName || '클릭하여 파일 선택'}
                                </p>
                                {!fileName && <p className="text-xs text-surface-400 mt-1">.xlsx, .xls 파일 지원</p>}
                            </label>
                            <input
                                id="voucher-file-input"
                                ref={fileRef}
                                type="file"
                                accept=".xlsx,.xls"
                                onChange={handleFileChange}
                                className="hidden"
                                disabled={uploading}
                            />

                            {/* 감지 결과 표시 */}
                            {detectedYearMonth && preview.length > 0 && (
                                <div className="bg-surface-50 dark:bg-surface-800 rounded-xl p-4 border border-surface-200 dark:border-surface-700">
                                    <div className="flex items-center justify-between mb-3">
                                        <span className="text-sm font-bold text-surface-900 dark:text-surface-100">데이터 미리보기</span>
                                        <span className="text-xs font-semibold bg-surface-200 dark:bg-surface-700 text-surface-700 dark:text-surface-300 px-2 py-1 rounded">총 {preview.length.toLocaleString()}건</span>
                                    </div>
                                    <p className="text-xs text-surface-500 mb-3">업로드 기준 월: <strong className="text-primary-600 dark:text-primary-400">{formatYearMonth(detectedYearMonth)}</strong></p>
                                    
                                    <div className="max-h-40 overflow-y-auto space-y-1.5 pr-1 custom-scrollbar">
                                        {preview.slice(0, 10).map((r, i) => (
                                            <div key={i} className="flex items-center gap-2 text-xs text-surface-700 dark:text-surface-300 bg-white dark:bg-surface-900 border border-surface-100 dark:border-surface-800 rounded-lg px-3 py-2 shadow-sm">
                                                <span className="font-medium w-5 text-surface-400">{r.seq}</span>
                                                <span className="text-surface-500 w-24 shrink-0">{r.approvedAt}</span>
                                                <span className="flex-1 truncate font-bold text-surface-900 dark:text-surface-100">{r.beneficiaryName}</span>
                                                <span className="text-primary-600 dark:text-primary-400 font-bold shrink-0">{r.amount.toLocaleString()}원</span>
                                            </div>
                                        ))}
                                        {preview.length > 10 && (
                                            <p className="text-xs font-medium text-surface-400 text-center py-2 bg-surface-100/50 dark:bg-surface-800/50 rounded-lg">
                                                외 {preview.length - 10}건이 더 있습니다.
                                            </p>
                                        )}
                                    </div>
                                </div>
                            )}

                            {/* 상태 메시지 */}
                            {errorMsg && (
                                <div className="flex items-center gap-2 text-sm text-red-600 bg-red-50 dark:bg-red-900/20 rounded-lg px-4 py-3 border border-red-100 dark:border-red-900/30">
                                    <svg className="w-5 h-5 shrink-0" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
                                        <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
                                    </svg>
                                    {errorMsg}
                                </div>
                            )}
                            {successMsg && (
                                <div className="flex items-center gap-2 text-sm text-emerald-600 bg-emerald-50 dark:bg-emerald-900/20 rounded-lg px-4 py-3 border border-emerald-100 dark:border-emerald-900/30">
                                    <svg className="w-5 h-5 shrink-0" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
                                        <path strokeLinecap="round" strokeLinejoin="round" d="M9 12.75 11.25 15 15 9.75M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z" />
                                    </svg>
                                    {successMsg}
                                </div>
                            )}
                        </div>

                        {/* 모달 하단 버튼 */}
                        <div className="p-5 border-t border-surface-100 dark:border-surface-800 flex justify-end gap-3 bg-surface-50 dark:bg-surface-800/30 rounded-b-2xl">
                            <button 
                                onClick={handleCloseModal} 
                                disabled={uploading}
                                className="px-4 py-2 text-sm font-medium text-surface-600 dark:text-surface-300 hover:bg-surface-200 dark:hover:bg-surface-700 rounded-lg transition-colors disabled:opacity-50"
                            >
                                취소
                            </button>
                            <button 
                                onClick={handleUpload} 
                                disabled={uploading || preview.length === 0} 
                                className="btn-primary flex items-center gap-2"
                            >
                                {uploading && <div className="w-4 h-4 spinner" />}
                                {uploading ? '저장 중...' : '데이터 저장하기'}
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* 삭제 확인 모달 */}
            <ConfirmModal
                open={isDeleteModalOpen}
                title="결제 내역 전체 삭제"
                message={`${formatYearMonth(selectedMonth)} 결제 내역 ${savedList.length}건을 전체 삭제하시겠습니까?\n이 작업은 되돌릴 수 없습니다.`}
                confirmText="삭제"
                confirmColor="danger"
                onConfirm={executeDeleteMonth}
                onCancel={() => setIsDeleteModalOpen(false)}
            />
        </div>
    );
}

