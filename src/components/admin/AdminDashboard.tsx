/**
 * AdminDashboard — 관리자 대시보드 (장애인주간활동 도메인)
 */
import { useState, useEffect } from 'react';
import { useAuth } from '../../hooks/useAuth';
import { auth } from '../../lib/firebase';
import { refreshTokenSilently } from '../../lib/tokenRefresh';
import { getOrganizationMembers, getOrganization } from '../../lib/firestore';
import { SkeletonStatCard } from '../common/Skeleton';
import type { Organization } from '../../types/organization';
import AdminOnboardingWizard from './AdminOnboardingWizard';
import { getBeneficiaries } from '../../lib/firestore/beneficiaries';

export default function AdminDashboard() {
    const { userData } = useAuth();
    const [stats, setStats] = useState({
        beneficiaryCount: 0,
        employeeCount: 0,
        todayActivities: 0,
    });
    const [loading, setLoading] = useState(true);
    const [showOnboarding, setShowOnboarding] = useState(false);
    const [inviteCode, setInviteCode] = useState('');

    useEffect(() => {
        if (!userData?.organizationId) return;
        const orgId = userData.organizationId;

        const fetchStats = async (retryCount = 0) => {
            try {
                const [beneficiaries, members] = await Promise.all([
                    getBeneficiaries(orgId),
                    getOrganizationMembers(orgId),
                ]);

                setStats({
                    beneficiaryCount: beneficiaries.length,
                    employeeCount: members.filter(m => m.role !== 'superAdmin').length,
                    todayActivities: 0, // TODO: 오늘 활동기록 건수 연동
                });

                if (AdminOnboardingWizard.shouldShow(beneficiaries.length, members.length)) {
                    setShowOnboarding(true);
                    try {
                        const org = await getOrganization(orgId);
                        setInviteCode((org as Organization)?.inviteCode || '');
                    } catch { /* noop */ }
                }
            } catch (err) {
                const firebaseErr = err as { code?: string; message?: string };
                const isPermError = firebaseErr.code === 'permission-denied'
                    || firebaseErr.message?.includes('Missing or insufficient permissions');

                if (isPermError && retryCount < 2) {
                    const delayMs = 1500 * Math.pow(2, retryCount);
                    console.debug(`대시보드 권한 오류 — 토큰 갱신 후 재시도 (${retryCount + 1}/2, ${delayMs}ms 대기)`);
                    try { if (auth.currentUser) await refreshTokenSilently(auth.currentUser); } catch { /* noop */ }
                    await new Promise(r => setTimeout(r, delayMs));
                    return fetchStats(retryCount + 1);
                }
                console.error('대시보드 로드 실패:', err);

                if (isPermError) {
                    setShowOnboarding(true);
                    try {
                        const org = await getOrganization(orgId);
                        setInviteCode((org as Organization)?.inviteCode || '');
                    } catch { /* noop */ }
                }
            } finally {
                setLoading(false);
            }
        };
        fetchStats();
    }, [userData?.organizationId]);

    const statCards = [
        { label: '등록 이용자', value: `${stats.beneficiaryCount}명`, icon: '🧑‍🦽', color: 'bg-primary-50 dark:bg-primary-900/30 text-primary-600 dark:text-primary-400' },
        { label: '등록 직원', value: `${stats.employeeCount}명`, icon: '👨‍💼', color: 'bg-teal-50 dark:bg-teal-900/30 text-teal-600 dark:text-teal-400' },
        { label: '오늘 활동', value: `${stats.todayActivities}건`, icon: '📋', color: 'bg-purple-50 dark:bg-purple-900/30 text-purple-600 dark:text-purple-400' },
    ];

    return (
        <div className="w-full mx-auto animate-fade-in">
            {showOnboarding && (
                <AdminOnboardingWizard
                    inviteCode={inviteCode}
                    onDismiss={() => setShowOnboarding(false)}
                />
            )}
            <h1 className="text-2xl font-bold text-surface-900 dark:text-surface-100 mb-6">대시보드</h1>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 mb-8">
                {loading
                    ? Array.from({ length: 3 }).map((_, i) => <SkeletonStatCard key={i} />)
                    : statCards.map((stat) => (
                        <div key={stat.label} className="glass-card p-4">
                            <div className="flex items-center justify-between gap-2">
                                <div className="min-w-0">
                                    <p className="text-xs text-surface-500 dark:text-surface-400 mb-1">{stat.label}</p>
                                    <p className="text-xl font-bold text-surface-900 dark:text-surface-100">{stat.value}</p>
                                </div>
                                <div className={`w-10 h-10 rounded-xl flex items-center justify-center text-lg flex-shrink-0 ${stat.color}`}>
                                    {stat.icon}
                                </div>
                            </div>
                        </div>
                    ))}
            </div>

            {/* TODO: 오늘 일정 요약, 최근 활동기록, 미승인 이용자 등 위젯 추가 */}
            <div className="glass-card p-8 text-center">
                <div className="text-4xl mb-3">🏥</div>
                <p className="text-surface-500 dark:text-surface-400 font-medium mb-1">활동 현황 위젯 준비 중</p>
                <p className="text-sm text-surface-400">이용자 일정, 활동기록 현황이 여기에 표시됩니다.</p>
            </div>
        </div>
    );
}
