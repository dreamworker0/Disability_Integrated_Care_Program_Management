/**
 * ReleaseUpdateBanner — 새 업데이트가 있을 때 관리자 화면 상단에 1회 노출되는 배너
 *
 * 릴리스 노트(src/lib/releaseNotes.ts)는 코드로 관리되며, 배포 시 새 항목이 추가된다.
 * 마지막으로 본(닫은) 릴리스 date를 localStorage에 저장해, 더 최신 항목이 추가되기
 * 전까지는 다시 노출하지 않는다.
 */

import { useState } from 'react';
import { Link } from 'react-router-dom';
import { LATEST_RELEASE } from '../../lib/releaseNotes';

const STORAGE_KEY = 'release-banner-seen';

/** 마지막으로 본 릴리스 date(YYYY-MM-DD)를 읽는다. 없거나 손상되면 null. */
function readSeen(): string | null {
    if (typeof window === 'undefined') return null;
    try {
        return localStorage.getItem(STORAGE_KEY);
    } catch {
        return null;
    }
}

/** 최신 릴리스가 아직 안 본 버전이면 true. YYYY-MM-DD 문자열은 사전식 비교가 곧 날짜 비교. */
function shouldShowBanner(seen: string | null, latestDate: string): boolean {
    return seen == null || seen < latestDate;
}

export default function ReleaseUpdateBanner() {
    const [visible, setVisible] = useState(() => shouldShowBanner(readSeen(), LATEST_RELEASE.date));

    if (!visible) return null;

    const dismiss = () => {
        try {
            localStorage.setItem(STORAGE_KEY, LATEST_RELEASE.date);
        } catch {
            // localStorage 사용 불가(시크릿 모드 등) — 이번 세션 동안만 숨긴다.
        }
        setVisible(false);
    };

    return (
        <div
            className="glass-card border-2 border-primary-200 dark:border-primary-800 p-4 mb-4 animate-fade-in relative print:hidden"
            role="region"
            aria-label="새 업데이트 소식"
        >
            <button
                onClick={dismiss}
                className="absolute top-3 right-3 p-1 rounded-lg text-surface-400 hover:text-surface-600 dark:text-surface-400 dark:hover:text-surface-200 hover:bg-surface-100 dark:hover:bg-surface-700 transition-colors"
                aria-label="업데이트 소식 닫기"
                title="닫기"
            >
                <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M6 18 18 6M6 6l12 12" />
                </svg>
            </button>

            <div className="flex items-start gap-3 pr-8">
                <span className="w-9 h-9 rounded-xl bg-primary-100 dark:bg-primary-900/30 flex items-center justify-center text-lg flex-shrink-0">
                    ✨
                </span>
                <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                        <p className="text-sm font-bold text-surface-900 dark:text-surface-100">
                            새로운 업데이트가 있어요
                        </p>
                        <time
                            dateTime={LATEST_RELEASE.date}
                            className="text-xs font-mono font-medium text-primary-600 dark:text-primary-400"
                        >
                            {LATEST_RELEASE.date}
                        </time>
                    </div>
                    {LATEST_RELEASE.title && (
                        <p className="mt-0.5 text-sm text-surface-600 dark:text-surface-300 line-clamp-2">
                            {LATEST_RELEASE.title}
                        </p>
                    )}
                    <Link
                        to="/release-notes"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="mt-2 inline-flex items-center gap-1 text-sm font-medium text-primary-600 dark:text-primary-400 hover:underline"
                        aria-label="업데이트 소식 자세히 보기 (새 창)"
                    >
                        자세히 보기
                        <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
                            <path strokeLinecap="round" strokeLinejoin="round" d="M13.5 6H5.25A2.25 2.25 0 0 0 3 8.25v10.5A2.25 2.25 0 0 0 5.25 21h10.5A2.25 2.25 0 0 0 18 18.75V10.5m-10.5 6L21 3m0 0h-5.25M21 3v5.25" />
                        </svg>
                    </Link>
                </div>
            </div>
        </div>
    );
}
