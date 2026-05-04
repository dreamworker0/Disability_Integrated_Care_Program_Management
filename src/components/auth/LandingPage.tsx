/**
 * LandingPage — 서비스 소개 (비로그인 첫 화면)
 */
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import useForceLightMode from '../../hooks/useForceLightMode';
import SEOHead from '../common/SEOHead';
import PublicNav from '../common/PublicNav';
import PublicFeedbackModal from '../common/PublicFeedbackModal';

interface Feature {
    icon: string;
    title: string;
    desc: string;
}

const FEATURES: Feature[] = [
    {
        icon: '📅',
        title: '활동 계획 수립',
        desc: '당사자의 일정과 특성에 맞춘 주간/월간 활동 계획을 달력에서 손쉽게 생성하고 관리하세요.',
    },
    {
        icon: '📝',
        title: '실시간 활동 일지',
        desc: '모바일에서 바로 오늘의 활동 일지를 작성하세요. 시간, 진행 내용, 특이사항을 체계적으로 기록합니다.',
    },
    {
        icon: '👤',
        title: '당사자 맞춤 관리',
        desc: '당사자별 매칭된 담당 직원, 장애 유형, 보호자 정보 등 필수 정보를 안전하게 보관합니다.',
    },
    {
        icon: '🏢',
        title: '기관 통합 모니터링',
        desc: '직원 초대, 당사자 매칭, 권한 분리로 기관 전체의 활동 내역을 한눈에 파악하고 결재하세요.',
    },
    {
        icon: '🔒',
        title: '데이터 완벽 격리',
        desc: '각 기관의 데이터는 철저히 분리되며, 담당 직원만 자신이 관리하는 계획과 일지를 작성할 수 있습니다.',
    },
    {
        icon: '📱',
        title: '모바일 최적화',
        desc: '현장에서 이동 중인 활동지원사도 직관적으로 일지를 입력할 수 있도록 모바일 중심으로 설계되었습니다.',
    },
];

interface Step {
    num: string;
    title: string;
    desc: string;
}

const STEPS: Step[] = [
    {
        num: '1',
        title: '기관 신청',
        desc: '고유번호증을 제출하면 관리자 확인 후 승인 처리됩니다.',
    },
    {
        num: '2',
        title: '등록 및 매칭',
        desc: '직원을 초대하고 당사자를 등록한 뒤 서로 매칭합니다.',
    },
    {
        num: '3',
        title: '활동 시작',
        desc: '계획을 수립하고 매일의 활동 내역을 일지로 남기세요.',
    },
];

interface SubFeature {
    icon: string;
    label: string;
}

const SUB_FEATURES: SubFeature[] = [
    { icon: '👥', label: '당사자 매칭' },
    { icon: '📅', label: '캘린더 스케줄링' },
    { icon: '📝', label: '모바일 일지 작성' },
    { icon: '📴', label: '오프라인 캐시 지원' },
    { icon: '🌙', label: '다크 모드' },
    { icon: '🔠', label: '글꼴 크기 조절' },
    { icon: '🔒', label: '권한 및 데이터 격리' },
    { icon: '💾', label: '안전한 자동 백업' },
    { icon: '🤝', label: '결재 시스템' },
    { icon: '💬', label: '의견 보내기' },
];

export default function LandingPage() {
    const [isFeedbackModalOpen, setIsFeedbackModalOpen] = useState(false);
    useForceLightMode();
    const navigate = useNavigate();

    return (
        <div className="min-h-screen flex flex-col bg-gradient-to-br from-primary-600 via-primary-700 to-primary-900 text-white">
            <SEOHead
                title="장애인 활동 지원 앱 - 사회복지기관·비영리단체 전용"
                description="장애인 당사자의 활동 계획 수립부터 일지 기록까지. 사회복지기관을 위한 활동 지원 관리 서비스."
                path="/"
                isHome
            />
            {/* 배경 장식 */}
            <div className="absolute inset-0 overflow-hidden pointer-events-none">
                <div className="absolute -top-40 -right-40 w-80 h-80 bg-primary-400/20 rounded-full blur-3xl" />
                <div className="absolute -bottom-40 -left-40 w-96 h-96 bg-primary-300/10 rounded-full blur-3xl" />
                <div className="absolute top-1/3 left-1/4 w-64 h-64 bg-accent-400/10 rounded-full blur-3xl" />
            </div>

            {/* ─── 상단 네비게이션 ─── */}
            <PublicNav variant="overlay" />

            {/* ─── 히어로 ─── */}
            <header className="relative flex-1 flex flex-col items-center justify-center text-center px-4 py-16 sm:py-24">
                <div className="w-20 h-20 mx-auto mb-6 bg-white/10 dark:bg-surface-800/10 backdrop-blur-md rounded-2xl flex items-center justify-center border border-white/20 animate-scale-in" aria-hidden="true">
                    <svg className="w-10 h-10 text-white" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor" aria-hidden="true">
                        <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 6a3.75 3.75 0 1 1-7.5 0 3.75 3.75 0 0 1 7.5 0ZM4.501 20.118a7.5 7.5 0 0 1 14.998 0A17.933 17.933 0 0 1 12 21.75c-2.676 0-5.216-.584-7.499-1.632Z" />
                    </svg>
                </div>

                <h1 className="text-3xl sm:text-4xl font-bold mb-3 animate-fade-in">장애인 활동 지원</h1>
                <p className="text-primary-200 text-base sm:text-lg max-w-md mb-2 animate-fade-in">
                    사회복지기관·비영리단체 전용
                </p>
                <p className="text-primary-300/80 text-sm max-w-sm mb-8 animate-fade-in">
                    활동 계획 수립, 담당자 매칭, 실시간 일지 기록까지.<br />
                    당사자 중심의 활동 지원 관리를 하나로 해결합니다.
                </p>

                <div className="flex flex-col sm:flex-row gap-3 w-full max-w-xs sm:max-w-md animate-fade-in">
                    <button
                        onClick={() => navigate('/apply')}
                        className="flex-1 btn bg-white dark:bg-surface-800 text-primary-700 font-bold hover:bg-primary-50 shadow-lg hover:shadow-xl transition-all"
                    >
                        기관 신청하기
                    </button>
                    <button
                        onClick={() => navigate('/login')}
                        className="flex-1 btn bg-white/10 dark:bg-surface-800/10 backdrop-blur-sm text-white border border-white/20 hover:bg-white/20 transition-all"
                    >
                        로그인
                    </button>
                </div>

                <div className="mt-4 flex flex-col items-center gap-2">
                    <p className="text-primary-300/60 text-xs">✨ 완전 무료 · 광고 없음</p>
                    <button 
                        onClick={() => setIsFeedbackModalOpen(true)}
                        className="text-primary-300/80 hover:text-white text-sm underline underline-offset-4 transition-colors"
                    >
                        이용 문의하기
                    </button>
                </div>
            </header>

            {/* ─── 3단계로 시작하세요 ─── */}
            <section className="relative bg-primary-800/50 backdrop-blur-sm px-4 py-12 sm:py-16">
                <div className="max-w-3xl mx-auto">
                    <h2 className="text-2xl font-bold text-center mb-10">3단계로 시작하세요</h2>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-6">
                        {STEPS.map((s) => (
                            <div key={s.num} className="text-center">
                                <div className="w-12 h-12 mx-auto mb-4 bg-white/10 rounded-full flex items-center justify-center text-xl font-bold border border-white/20">
                                    {s.num}
                                </div>
                                <h3 className="text-lg font-semibold mb-2">{s.title}</h3>
                                <p className="text-primary-200/80 text-sm leading-relaxed">{s.desc}</p>
                            </div>
                        ))}
                    </div>
                </div>
            </section>

            {/* ─── 주요 기능 ─── */}
            <section className="relative bg-white dark:bg-surface-800 text-surface-900 dark:text-surface-100 px-4 py-16 sm:py-20">
                <div className="max-w-4xl mx-auto">
                    <h2 className="text-2xl font-bold text-center mb-10">주요 기능</h2>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
                        {FEATURES.map((f) => (
                            <div
                                key={f.title}
                                className="bg-surface-50 dark:bg-surface-800 rounded-2xl p-6 text-center hover:shadow-lg transition-shadow"
                            >
                                <div className="text-4xl mb-4">{f.icon}</div>
                                <h3 className="text-lg font-semibold mb-2">{f.title}</h3>
                                <p className="text-sm text-surface-500 dark:text-surface-400 leading-relaxed">{f.desc}</p>
                            </div>
                        ))}
                    </div>

                    {/* 부가 기능 칩 */}
                    <div className="flex flex-wrap justify-center gap-3 mt-10">
                        {SUB_FEATURES.map((s) => (
                            <span
                                key={s.label}
                                className="inline-flex items-center gap-1.5 px-4 py-2 bg-primary-50 text-primary-700 rounded-full text-sm font-medium"
                            >
                                {s.icon} {s.label}
                            </span>
                        ))}
                    </div>
                </div>
            </section>

            {/* ─── 대상 안내 ─── */}
            <section className="relative bg-surface-50 dark:bg-surface-800 text-surface-900 dark:text-surface-100 px-4 py-12 sm:py-16">
                <div className="max-w-2xl mx-auto text-center">
                    <h2 className="text-xl font-bold mb-4">누가 사용할 수 있나요?</h2>
                    <p className="text-surface-600 dark:text-surface-400 text-sm leading-relaxed mb-6">
                        사회복지법인, 사회복지시설, 비영리사단법인·재단법인 등<br />
                        <strong>고유번호증 또는 사업자등록증을 보유한 비영리단체</strong>라면 누구나 신청할 수 있습니다.
                    </p>
                    <div className="inline-flex items-center gap-2 bg-amber-50 border border-amber-200 text-amber-800 rounded-xl px-4 py-2 text-sm">
                        <span>⚠️</span>
                        <span>영리 기업 및 종교단체, 학교, 병원은 이용 대상이 아닙니다</span>
                    </div>
                </div>
            </section>

            {/* ─── CTA ─── */}
            <section className="relative bg-primary-800 text-white px-4 py-12 sm:py-16 text-center">
                <h2 className="text-xl font-bold mb-2">지금 바로 시작하세요</h2>
                <p className="text-primary-300 text-sm mb-6">신청부터 승인까지 보통 1~2 영업일이면 완료됩니다.</p>
                <button
                    onClick={() => navigate('/apply')}
                    className="btn bg-white dark:bg-surface-800 text-primary-700 font-bold hover:bg-primary-50 shadow-lg hover:shadow-xl transition-all"
                >
                    기관 사용 신청하기
                </button>
            </section>

            {/* ─── 푸터 ─── */}
            <footer className="relative bg-primary-900 text-primary-300/60 text-center text-xs px-4 py-6 space-y-2" role="contentinfo">
                <nav className="space-x-2" aria-label="법적 고지">
                    <a href="/terms" className="hover:text-white underline underline-offset-2 transition-colors">이용약관</a>
                    <span className="text-primary-300/30" aria-hidden="true">|</span>
                    <a href="/privacy" className="hover:text-white underline underline-offset-2 transition-colors">개인정보 처리방침</a>
                </nav>
                <p>© 2026 장애인 활동 지원 시스템. All rights reserved.</p>
            </footer>
            {/* 피드백(문의하기) 모달 */}
            <PublicFeedbackModal 
                isOpen={isFeedbackModalOpen} 
                onClose={() => setIsFeedbackModalOpen(false)} 
            />
        </div>
    );
}
