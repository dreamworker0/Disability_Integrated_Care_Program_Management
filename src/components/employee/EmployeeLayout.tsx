import { useState, useEffect, Suspense, startTransition } from 'react';
import { Routes, Route, NavLink, Navigate, useNavigate } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth';
import { lazyWithRetry } from '../../lib/lazyWithRetry';
import { doc, getDoc } from 'firebase/firestore';
import { db } from '../../lib/firebase';
import { SA_TEST_ROLE_KEY } from '../../App';
import NotificationBell from '../common/NotificationBell';
import AdminNotice from '../admin/AdminNotice';
import IOSInstallPrompt from '../common/IOSInstallPrompt';
import useBackButton from '../../hooks/useBackButton';
import ErrorBoundary from '../common/ErrorBoundary';

const TodayDashboard = lazyWithRetry(() => import('./TodayDashboard'));
const ActivityPlanTab = lazyWithRetry(() => import('./ActivityPlanTab'));
const ActivityRecordTab = lazyWithRetry(() => import('./ActivityRecordTab'));
const MyRecords = lazyWithRetry(() => import('./MyRecords'));
const MorePage = lazyWithRetry(() => import('./MorePage'));

interface NavItem {
    to: string;
    label: string;
    icon: React.ReactElement;
}

const navItems: NavItem[] = [
    {
        to: '/employee/today',
        label: '하루활동',
        icon: (
            <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" d="M2.25 12c0-5.385 4.365-9.75 9.75-9.75s9.75 4.365 9.75 9.75-4.365 9.75-9.75 9.75S2.25 17.385 2.25 12Z" />
                <path strokeLinecap="round" strokeLinejoin="round" d="M12 6v6h4.5" />
            </svg>
        ),
    },
    {
        to: '/employee/plan',
        label: '활동계획',
        icon: (
            <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" d="M6.75 3v2.25M17.25 3v2.25M3 18.75V7.5a2.25 2.25 0 0 1 2.25-2.25h13.5A2.25 2.25 0 0 1 21 7.5v11.25m-18 0A2.25 2.25 0 0 0 5.25 21h13.5A2.25 2.25 0 0 0 21 18.75m-18 0v-7.5A2.25 2.25 0 0 1 5.25 9h13.5A2.25 2.25 0 0 1 21 11.25v7.5" />
            </svg>
        ),
    },
    {
        // 중앙 FAB — 활동기록 입력
        to: '/employee/record',
        label: '기록',
        icon: (
            <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" d="M12 4.5v15m7.5-7.5h-15" />
            </svg>
        ),
    },
    {
        to: '/employee/my-records',
        label: '내 기록',
        icon: (
            <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" d="M8.25 6.75h12M8.25 12h12m-12 5.25h12M3.75 6.75h.007v.008H3.75V6.75Zm.375 0a.375.375 0 1 1-.75 0 .375.375 0 0 1 .75 0ZM3.75 12h.007v.008H3.75V12Zm.375 0a.375.375 0 1 1-.75 0 .375.375 0 0 1 .75 0Zm-.375 5.25h.007v.008H3.75v-.008Zm.375 0a.375.375 0 1 1-.75 0 .375.375 0 0 1 .75 0Z" />
            </svg>
        ),
    },
    {
        to: '/employee/more',
        label: '더보기',
        icon: (
            <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" d="M6.75 12a.75.75 0 1 1-1.5 0 .75.75 0 0 1 1.5 0ZM12.75 12a.75.75 0 1 1-1.5 0 .75.75 0 0 1 1.5 0ZM18.75 12a.75.75 0 1 1-1.5 0 .75.75 0 0 1 1.5 0Z" />
            </svg>
        ),
    },
];

export default function EmployeeLayout() {
    const { userData, isSuperAdmin } = useAuth();
    const navigate = useNavigate();
    const [orgName, setOrgName] = useState('');
    useBackButton();

    useEffect(() => {
        if (!userData?.organizationId) return;
        getDoc(doc(db, 'organizations', userData.organizationId))
            .then(snap => snap.exists() && setOrgName((snap.data() as Record<string, string>).name || ''))
            .catch(() => { });
    }, [userData?.organizationId]);

    return (
        <div className="min-h-screen bg-surface-100 dark:bg-surface-950 flex justify-center">
            <div className="relative w-full max-w-[480px] min-h-screen bg-surface-50 dark:bg-surface-950 flex flex-col shadow-2xl shadow-black/20 dark:shadow-black/60">

            {/* 상단 바 */}
            <header className="sticky top-0 z-30 bg-white/80 dark:bg-surface-900/80 backdrop-blur-md border-b border-surface-100 dark:border-surface-700 px-4 h-14 flex items-center justify-between safe-top">
                <div className="flex items-center gap-3">
                    <div className="w-8 h-8 bg-primary-100 dark:bg-primary-900/40 rounded-lg flex items-center justify-center">
                        {/* 장애인 활동 아이콘 (♿ wheelchair 기반 SVG) */}
                        <svg className="w-5 h-5 text-primary-600" fill="currentColor" viewBox="0 0 24 24">
                            <circle cx="12" cy="4" r="2" />
                            <path d="M10 8.5C10 7.67 10.67 7 11.5 7h1C13.33 7 14 7.67 14 8.5V13h3.5c.83 0 1.5.67 1.5 1.5s-.67 1.5-1.5 1.5H13v3.5c0 .83-.67 1.5-1.5 1.5S10 20.33 10 19.5V14H8.5C7.67 14 7 13.33 7 12.5S7.67 11 8.5 11H10V8.5Z" />
                        </svg>
                    </div>
                    <span className="font-semibold text-surface-900 dark:text-surface-100 text-sm">{orgName || '주간활동'}</span>
                </div>
                <div className="flex items-center gap-2">
                    {isSuperAdmin && (
                        <button
                            onClick={() => { localStorage.removeItem(SA_TEST_ROLE_KEY); window.location.href = '/super-admin'; }}
                            className="flex items-center gap-1 text-xs bg-amber-50 dark:bg-amber-900/30 text-amber-700 dark:text-amber-400 hover:bg-amber-100 dark:hover:bg-amber-900/50 px-2.5 py-1 rounded-lg transition-colors font-medium"
                            title="슈퍼관리자 화면으로 복귀"
                        >
                            ⚡ 슈퍼관리자
                        </button>
                    )}
                    {(userData?.role === 'admin' || isSuperAdmin) && (
                        <button
                            onClick={() => {
                                if (isSuperAdmin) {
                                    localStorage.setItem(SA_TEST_ROLE_KEY, 'admin');
                                    window.location.href = '/admin';
                                } else {
                                    startTransition(() => {
                                        navigate('/admin');
                                    });
                                }
                            }}
                            className="btn-icon text-surface-500 dark:text-surface-400 hover:text-primary-600"
                            title="관리자 화면으로 전환"
                        >
                            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
                                <path strokeLinecap="round" strokeLinejoin="round" d="M7.5 21 3 16.5m0 0L7.5 12M3 16.5h13.5m0-13.5L21 7.5m0 0L16.5 12M21 7.5H7.5" />
                            </svg>
                        </button>
                    )}
                    <AdminNotice />
                    <NotificationBell />
                </div>
            </header>

            {/* iOS Safari 홈 화면 추가 안내 */}
            <IOSInstallPrompt />

            {/* 메인 콘텐츠 */}
            <main className="flex-1 p-4 overflow-y-auto" style={{ paddingBottom: 'calc(5rem + env(safe-area-inset-bottom, 0px))' }}>
                <ErrorBoundary>
                <Suspense fallback={<div className="flex items-center justify-center py-20"><div className="w-8 h-8 spinner" /></div>}>
                    <Routes>
                        <Route path="today" element={<TodayDashboard />} />
                        <Route path="plan" element={<ActivityPlanTab />} />
                        <Route path="record" element={<ActivityRecordTab />} />
                        <Route path="my-records" element={<MyRecords />} />
                        <Route path="more" element={<MorePage />} />
                        <Route path="" element={<Navigate to="today" replace />} />
                    </Routes>
                </Suspense>
                </ErrorBoundary>
            </main>

            {/* 하단 탭 바 (모바일 최적화) — 부모 컬럼 기준 sticky */}
            <nav className="sticky bottom-0 bg-white/85 dark:bg-surface-900/85 backdrop-blur-xl border-t border-surface-200/50 dark:border-surface-700/50 z-30 safe-bottom" aria-label="직원 메뉴">
                <div className="flex items-center justify-between h-[68px] px-4 relative">
                    {navItems.map((item, idx) => {
                        const handleNavClick = (e: React.MouseEvent<HTMLAnchorElement, MouseEvent>) => {
                            if (e.button === 0 && !e.ctrlKey && !e.metaKey && !e.shiftKey) {
                                e.preventDefault();
                                startTransition(() => {
                                    navigate(item.to);
                                });
                            }
                        };

                        // 중앙의 Elevated FAB (활동기록 입력)
                        if (idx === 2) {
                            return (
                                <NavLink
                                    key={item.to}
                                    to={item.to}
                                    onClick={handleNavClick}
                                    className={({ isActive }) =>
                                        `absolute left-1/2 -translate-x-1/2 -top-5 flex flex-col items-center justify-center w-14 h-14 rounded-full shadow-lg transition-all duration-300 transform hover:scale-105 active:scale-95 ${isActive
                                            ? 'bg-primary-600 text-white ring-4 ring-white/50 dark:ring-surface-900/50'
                                            : 'bg-surface-800 text-surface-50 dark:bg-surface-200 dark:text-surface-900 ring-4 ring-surface-50 dark:ring-surface-900 shadow-surface-300/50 dark:shadow-black/50 hover:bg-surface-700 dark:hover:bg-surface-300'
                                        }`
                                    }
                                >
                                    <div className="scale-110">{item.icon}</div>
                                </NavLink>
                            );
                        }

                        // 일반 탭 아이템
                        return (
                            <NavLink
                                key={item.to}
                                to={item.to}
                                onClick={handleNavClick}
                                className={({ isActive }) =>
                                    `flex flex-col items-center gap-1 w-14 py-1.5 rounded-xl transition-all duration-200 ${
                                        idx === 1 ? 'mr-14' : idx === 3 ? 'ml-14' : ''
                                    } ${isActive
                                        ? 'text-primary-600 font-bold'
                                        : 'text-surface-400 hover:text-surface-600 hover:bg-surface-100/50 dark:hover:bg-surface-800/50 font-medium'
                                    }`
                                }
                            >
                                {({ isActive }) => (
                                    <>
                                        <div className={isActive ? 'scale-110 transition-transform' : 'transition-transform'}>
                                            {item.icon}
                                        </div>
                                        <span className={`text-[10px] ${isActive ? 'tracking-tight' : ''}`}>{item.label}</span>
                                    </>
                                )}
                            </NavLink>
                        );
                    })}
                </div>
            </nav>
            </div>
        </div>
    );
}
