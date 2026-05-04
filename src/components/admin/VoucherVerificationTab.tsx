import { useState, useEffect } from 'react';
import { useAuth } from '../../hooks/useAuth';
import { db } from '../../lib/firebase';
import { collection, query, where, getDocs } from 'firebase/firestore';
import type { ActivityRecord } from '../../types/activityRecord';

interface VoucherPayment {
    id: string;
    orgId: string;
    yearMonth: string;
    approvedAt: string;
    beneficiaryName: string;
    serviceType: string;
    usedHours: number;
    amount: number;
    cardNumber?: string;
    note?: string;
}

interface VerificationRow {
    date: string;
    beneficiaryName: string;
    voucherHours: number;
    activityHours: number;
    status: 'MATCH' | 'MISMATCH' | 'MISSING_RECORD' | 'MISSING_VOUCHER';
    employeeName?: string;
}

function calculateHours(startTime?: string, endTime?: string): number {
    if (!startTime || !endTime) return 0;
    const [sh, sm] = startTime.split(':').map(Number);
    const [eh, em] = endTime.split(':').map(Number);
    const totalMins = (eh * 60 + em) - (sh * 60 + sm);
    return Math.max(0, totalMins / 60);
}

function getYearMonth() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

export default function VoucherVerificationTab() {
    const { userData } = useAuth();
    const orgId = userData?.organizationId || '';
    const [yearMonth, setYearMonth] = useState(getYearMonth());
    
    const [loading, setLoading] = useState(false);
    const [rows, setRows] = useState<VerificationRow[]>([]);
    
    // 통계용
    const [stats, setStats] = useState({
        totalVoucherHours: 0,
        totalActivityHours: 0,
        matchCount: 0,
        mismatchCount: 0,
        missingRecordCount: 0,
        missingVoucherCount: 0,
    });

    const fetchData = async () => {
        if (!orgId) return;
        setLoading(true);
        try {
            // 1. 바우처 데이터 로드
            const vSnap = await getDocs(query(
                collection(db, 'voucherPayments'),
                where('orgId', '==', orgId),
                where('yearMonth', '==', yearMonth)
            ));
            const vouchers = vSnap.docs.map(d => ({ id: d.id, ...d.data() } as VoucherPayment));

            // 2. 일지 데이터 로드 (시작일~종료일 기준 또는 yearMonth 기준)
            // ActivityRecord는 date 필드가 YYYY-MM-DD 형식
            // 여기서는 성능을 위해 orgId로 가져온 후 메모리에서 필터링하거나 month 접두사로 필터링
            // firestore에 yearMonth 필드가 없으므로, date >= YYYY-MM-01 && date <= YYYY-MM-31 로 쿼리
            const startDate = `${yearMonth}-01`;
            const endDate = `${yearMonth}-31`;
            
            const aSnap = await getDocs(query(
                collection(db, 'activityRecords'),
                where('orgId', '==', orgId),
                where('date', '>=', startDate),
                where('date', '<=', endDate)
            ));
            const activities = aSnap.docs.map(d => ({ id: d.id, ...d.data() } as ActivityRecord));

            // 2-2. 직원(users) 데이터 로드 (이름 매핑용)
            const uSnap = await getDocs(query(
                collection(db, 'users'),
                where('organizationId', '==', orgId)
            ));
            const usersMap = new Map<string, string>();
            uSnap.forEach(d => {
                usersMap.set(d.id, d.data().name || '알수없음');
            });

            // 3. 매핑 로직 (수급자명 + 날짜)
            const map = new Map<string, VerificationRow>();

            // 3-1. 바우처 기준 맵 구성
            vouchers.forEach(v => {
                // 승인일시를 YYYY-MM-DD 로 간주 (VoucherUploadTab에서 파싱 완료)
                const dateKey = v.approvedAt;
                const bName = v.beneficiaryName.trim();
                const key = `${dateKey}_${bName}`;
                
                if (!map.has(key)) {
                    map.set(key, {
                        date: dateKey,
                        beneficiaryName: bName,
                        voucherHours: 0,
                        activityHours: 0,
                        status: 'MISSING_RECORD'
                    });
                }
                const row = map.get(key)!;
                row.voucherHours += v.usedHours;
            });

            // 3-2. 일지 기준 병합
            activities.forEach(a => {
                const dateKey = a.date;
                const bName = (a.beneficiaryName || '').trim();
                const key = `${dateKey}_${bName}`;
                
                const actHours = calculateHours(a.startTime, a.endTime);

                if (!map.has(key)) {
                    map.set(key, {
                        date: dateKey,
                        beneficiaryName: bName,
                        voucherHours: 0,
                        activityHours: 0,
                        status: 'MISSING_VOUCHER',
                        employeeName: '',
                    });
                }
                const row = map.get(key)!;
                row.activityHours += actHours;
                
                const empName = a.substituteStaffName || usersMap.get(a.createdBy) || '알수없음';
                if (!row.employeeName && empName) {
                    row.employeeName = empName;
                }
            });

            // 4. 상태 및 통계 판별
            let tVoucher = 0, tAct = 0, matchC = 0, misC = 0, mrC = 0, mvC = 0;
            const resultList = Array.from(map.values()).map(r => {
                tVoucher += r.voucherHours;
                tAct += r.activityHours;
                
                // 소수점 오차 방지용 (0.1시간 단위 허용 혹은 반올림 비교)
                const diff = Math.abs(r.voucherHours - r.activityHours);
                
                if (r.voucherHours > 0 && r.activityHours === 0) {
                    r.status = 'MISSING_RECORD';
                    mrC++;
                } else if (r.voucherHours === 0 && r.activityHours > 0) {
                    r.status = 'MISSING_VOUCHER';
                    mvC++;
                } else if (diff < 0.1) { // 약간의 분 단위 오차는 MATCH로 처리 (필요시 조정)
                    r.status = 'MATCH';
                    matchC++;
                } else {
                    r.status = 'MISMATCH';
                    misC++;
                }
                return r;
            });

            // 정렬: 날짜 역순, 그다음 이름
            resultList.sort((a, b) => b.date.localeCompare(a.date) || a.beneficiaryName.localeCompare(b.beneficiaryName));

            setRows(resultList);
            setStats({
                totalVoucherHours: tVoucher,
                totalActivityHours: tAct,
                matchCount: matchC,
                mismatchCount: misC,
                missingRecordCount: mrC,
                missingVoucherCount: mvC
            });
            
        } catch (error) {
            console.error('검증 데이터 로드 실패:', error);
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        fetchData();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [orgId, yearMonth]);

    const getStatusBadge = (status: VerificationRow['status']) => {
        switch (status) {
            case 'MATCH':
                return <span className="px-2 py-1 rounded bg-emerald-100 text-emerald-800 text-xs font-bold">일치</span>;
            case 'MISMATCH':
                return <span className="px-2 py-1 rounded bg-amber-100 text-amber-800 text-xs font-bold">시간 다름</span>;
            case 'MISSING_RECORD':
                return <span className="px-2 py-1 rounded bg-red-100 text-red-800 text-xs font-bold">일지 누락</span>;
            case 'MISSING_VOUCHER':
                return <span className="px-2 py-1 rounded bg-purple-100 text-purple-800 text-xs font-bold">결제 누락</span>;
        }
    };

    return (
        <div className="animate-fade-in w-full mx-auto pb-10">
            <div className="flex flex-col md:flex-row justify-between items-start md:items-center mb-6 gap-4">
                <div>
                    <h1 className="text-xl font-bold text-surface-900 dark:text-surface-100">바우처-일지 대조 검수</h1>
                    <p className="text-sm text-surface-500 mt-1">업로드된 결제 내역과 직원이 제출한 일지 시간을 비교합니다.</p>
                </div>
                <input
                    type="month"
                    value={yearMonth}
                    onChange={(e) => setYearMonth(e.target.value)}
                    className="input-field w-auto px-4 py-2 bg-white dark:bg-surface-800 border border-surface-200 dark:border-surface-700 rounded-lg text-surface-900 dark:text-surface-100 shadow-sm focus:ring-2 focus:ring-primary-500 focus:border-primary-500 transition-colors [color-scheme:light] dark:[color-scheme:dark]"
                />
            </div>

            {/* 통계 요약 카드 */}
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-8">
                <div className="glass-card p-4 border-l-4 border-emerald-500">
                    <p className="text-xs text-surface-500 mb-1">정상 일치</p>
                    <p className="text-2xl font-bold text-surface-900 dark:text-surface-100">{stats.matchCount}건</p>
                </div>
                <div className="glass-card p-4 border-l-4 border-amber-500">
                    <p className="text-xs text-surface-500 mb-1">시간 불일치</p>
                    <p className="text-2xl font-bold text-surface-900 dark:text-surface-100">{stats.mismatchCount}건</p>
                </div>
                <div className="glass-card p-4 border-l-4 border-red-500">
                    <p className="text-xs text-surface-500 mb-1">일지 누락</p>
                    <p className="text-2xl font-bold text-surface-900 dark:text-surface-100">{stats.missingRecordCount}건</p>
                </div>
                <div className="glass-card p-4 border-l-4 border-purple-500">
                    <p className="text-xs text-surface-500 mb-1">결제 미발생</p>
                    <p className="text-2xl font-bold text-surface-900 dark:text-surface-100">{stats.missingVoucherCount}건</p>
                </div>
            </div>

            {loading ? (
                <div className="flex justify-center py-20"><div className="w-8 h-8 spinner border-primary-500" /></div>
            ) : rows.length === 0 ? (
                <div className="glass-card p-10 text-center text-surface-500">해당 월에 비교할 데이터가 없습니다.</div>
            ) : (
                <div className="glass-card overflow-hidden">
                    <div className="overflow-x-auto">
                        <table className="w-full text-left text-sm text-surface-600 dark:text-surface-300">
                            <thead className="bg-surface-50 dark:bg-surface-800/50 text-xs uppercase text-surface-500">
                                <tr>
                                    <th className="px-4 py-3">일자</th>
                                    <th className="px-4 py-3">수급자명</th>
                                    <th className="px-4 py-3">지원사명 (추정)</th>
                                    <th className="px-4 py-3 text-right">결제 시간</th>
                                    <th className="px-4 py-3 text-right">일지 시간</th>
                                    <th className="px-4 py-3 text-center">상태</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-surface-100 dark:divide-surface-800">
                                {rows.map((row, idx) => (
                                    <tr key={idx} className="hover:bg-surface-50 dark:hover:bg-surface-800/30 transition-colors">
                                        <td className="px-4 py-3 whitespace-nowrap">{row.date}</td>
                                        <td className="px-4 py-3 font-medium text-surface-900 dark:text-surface-100">{row.beneficiaryName}</td>
                                        <td className="px-4 py-3">{row.employeeName || '-'}</td>
                                        <td className="px-4 py-3 text-right font-medium text-primary-600 dark:text-primary-400">
                                            {row.voucherHours > 0 ? `${row.voucherHours.toFixed(1)}h` : '-'}
                                        </td>
                                        <td className="px-4 py-3 text-right font-medium text-emerald-600 dark:text-emerald-400">
                                            {row.activityHours > 0 ? `${row.activityHours.toFixed(1)}h` : '-'}
                                        </td>
                                        <td className="px-4 py-3 text-center">
                                            {getStatusBadge(row.status)}
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                </div>
            )}
        </div>
    );
}
