import { useState, useEffect } from 'react';
import { useAuth } from '../../hooks/useAuth';
import { db } from '../../lib/firebase';
import { collection, query, where, getDocs } from 'firebase/firestore';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer } from 'recharts';
import { useThemeStore } from '../../store/useThemeStore';

function getYearMonth() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

export default function AnalyticsDashboard() {
    const { userData } = useAuth();
    const orgId = userData?.organizationId || '';
    const isDark = useThemeStore(state => state.theme) === 'dark';
    const [yearMonth, setYearMonth] = useState(getYearMonth());
    const [loading, setLoading] = useState(false);
    
    const [stats, setStats] = useState({
        voucherHours: 0,
        activityHours: 0,
        missingRecords: 0,
    });

    const fetchData = async () => {
        if (!orgId) return;
        setLoading(true);
        try {
            // 바우처 결제 시간 로드
            const vSnap = await getDocs(query(
                collection(db, 'voucherPayments'),
                where('orgId', '==', orgId),
                where('yearMonth', '==', yearMonth)
            ));
            let vHours = 0;
            vSnap.docs.forEach(d => {
                vHours += Number(d.data().usedHours || 0);
            });

            // 일지 활동 시간 로드
            const startDate = `${yearMonth}-01`;
            const endDate = `${yearMonth}-31`;
            const aSnap = await getDocs(query(
                collection(db, 'activityRecords'),
                where('orgId', '==', orgId),
                where('date', '>=', startDate),
                where('date', '<=', endDate)
            ));
            
            let aHours = 0;
            aSnap.docs.forEach(d => {
                const { startTime, endTime } = d.data();
                if (startTime && endTime) {
                    const [sh, sm] = startTime.split(':').map(Number);
                    const [eh, em] = endTime.split(':').map(Number);
                    const totalMins = (eh * 60 + em) - (sh * 60 + sm);
                    if (totalMins > 0) {
                        aHours += (totalMins / 60);
                    }
                }
            });

            setStats({
                voucherHours: vHours,
                activityHours: aHours,
                missingRecords: Math.max(0, vHours - aHours) // 대략적인 누락 시간
            });

        } catch (error) {
            console.error('통계 로드 실패:', error);
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        fetchData();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [orgId, yearMonth]);

    const chartData = [
        {
            name: `${yearMonth.split('-')[1]}월 현황`,
            '결제된 시간 (바우처)': Number(stats.voucherHours.toFixed(1)),
            '기록된 시간 (일지)': Number(stats.activityHours.toFixed(1))
        }
    ];

    return (
        <div className="w-full mx-auto animate-fade-in pb-10">
            <div className="flex justify-between items-center mb-6">
                <h1 className="text-xl font-bold text-surface-900 dark:text-surface-100">활동 분석 통계</h1>
                <input
                    type="month"
                    value={yearMonth}
                    onChange={(e) => setYearMonth(e.target.value)}
                    className="input-field w-auto dark:[color-scheme:dark]"
                />
            </div>

            {loading ? (
                <div className="flex justify-center py-20"><div className="w-8 h-8 spinner" /></div>
            ) : (
                <>
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-8">
                        <div className="glass-card p-5 border-t-4 border-primary-500">
                            <p className="text-sm text-surface-500 mb-1">총 결제 시간</p>
                            <p className="text-3xl font-bold text-primary-600 dark:text-primary-400">
                                {stats.voucherHours.toFixed(1)} <span className="text-sm font-normal text-surface-400">시간</span>
                            </p>
                        </div>
                        <div className="glass-card p-5 border-t-4 border-emerald-500">
                            <p className="text-sm text-surface-500 mb-1">총 기록된 활동 시간</p>
                            <p className="text-3xl font-bold text-emerald-600 dark:text-emerald-400">
                                {stats.activityHours.toFixed(1)} <span className="text-sm font-normal text-surface-400">시간</span>
                            </p>
                        </div>
                        <div className="glass-card p-5 border-t-4 border-amber-500">
                            <p className="text-sm text-surface-500 mb-1">기록 누락 (추정치)</p>
                            <p className="text-3xl font-bold text-amber-600 dark:text-amber-400">
                                {stats.missingRecords.toFixed(1)} <span className="text-sm font-normal text-surface-400">시간</span>
                            </p>
                        </div>
                    </div>

                    <div className="glass-card p-6 h-96">
                        <h2 className="text-sm font-semibold text-surface-600 dark:text-surface-400 mb-6">결제 vs 기록 비교 차트</h2>
                        <ResponsiveContainer width="100%" height="100%">
                            <BarChart data={chartData} margin={{ top: 10, right: 30, left: 0, bottom: 20 }}>
                                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--tw-colors-surface-200)" />
                                <XAxis dataKey="name" tick={{ fill: 'var(--tw-colors-surface-500)' }} axisLine={false} tickLine={false} />
                                <YAxis tick={{ fill: 'var(--tw-colors-surface-500)' }} axisLine={false} tickLine={false} />
                                <Tooltip
                                    cursor={{ fill: isDark ? 'var(--tw-colors-surface-700)' : 'var(--tw-colors-surface-100)', opacity: 0.5 }}
                                    contentStyle={{ 
                                        borderRadius: '12px', 
                                        border: isDark ? '1px solid var(--tw-colors-surface-700)' : 'none', 
                                        boxShadow: '0 4px 6px -1px rgb(0 0 0 / 0.1)',
                                        backgroundColor: isDark ? 'var(--tw-colors-surface-800)' : '#fff',
                                        color: isDark ? 'var(--tw-colors-surface-100)' : 'inherit'
                                    }}
                                />
                                <Legend wrapperStyle={{ paddingTop: '20px' }} />
                                <Bar dataKey="결제된 시간 (바우처)" fill="var(--tw-colors-primary-500)" radius={[4, 4, 0, 0]} maxBarSize={60} />
                                <Bar dataKey="기록된 시간 (일지)" fill="var(--tw-colors-emerald-500)" radius={[4, 4, 0, 0]} maxBarSize={60} />
                            </BarChart>
                        </ResponsiveContainer>
                    </div>
                </>
            )}
        </div>
    );
}
