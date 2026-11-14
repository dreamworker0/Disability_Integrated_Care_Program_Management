import { useState, useEffect, useRef } from 'react';

/** 화면 맨 위(fixed top-0)에 뜨므로 노치·상태 표시줄 아래로 글자를 내린다 — py-2 의 위쪽 0.5rem + safe-area inset */
const SAFE_TOP_PADDING = { paddingTop: 'calc(0.5rem + env(safe-area-inset-top, 0px))' } as const;

/** 재연결 안내를 보여 주는 시간 */
export const RECONNECTED_NOTICE_MS = 3000;

/**
 * 온·오프라인 안내는 이 배너 한 곳에서만 한다(오프라인 중 빨간 배너, 다시 연결되면 초록 배너).
 * 예전에는 NetworkStatusManager 가 같은 내용을 토스트로 또 띄워 배너와 겹치고 스크린리더도 두 번
 * 읽었다(2026-11 모바일 화면 점검·인터페이스 리뷰) — 토스트로 다시 나누지 않는다.
 */
export default function OfflineBanner() {
    const [isOffline, setIsOffline] = useState(!navigator.onLine);
    const [showReconnected, setShowReconnected] = useState(false);
    const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

    useEffect(() => {
        const clearHideTimer = () => {
            if (hideTimer.current) clearTimeout(hideTimer.current);
            hideTimer.current = null;
        };
        const handleOffline = () => {
            clearHideTimer();
            setShowReconnected(false);
            setIsOffline(true);
        };
        const handleOnline = () => {
            setIsOffline(false);
            // 오프라인 중 작성한 내용은 Firestore 네이티브 영속성으로 재연결 시 자동 반영된다.
            // 연결이 짧게 끊겼다 이어지기를 반복해도 마지막 재연결부터 시간을 다시 잰다.
            clearHideTimer();
            setShowReconnected(true);
            hideTimer.current = setTimeout(() => setShowReconnected(false), RECONNECTED_NOTICE_MS);
        };

        window.addEventListener('offline', handleOffline);
        window.addEventListener('online', handleOnline);
        return () => {
            window.removeEventListener('offline', handleOffline);
            window.removeEventListener('online', handleOnline);
            clearHideTimer();
        };
    }, []);

    if (isOffline) {
        return (
            <div
                role="alert"
                aria-live="assertive"
                style={SAFE_TOP_PADDING}
                className="fixed top-0 left-0 right-0 z-[9999] bg-red-500 dark:bg-red-600 text-white text-center py-2 px-4 text-sm font-medium flex items-center justify-center gap-2 animate-fade-in"
            >
                <svg className="w-4 h-4 shrink-0" aria-hidden="true" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v3.75m-9.303 3.376c-.866 1.5.217 3.374 1.948 3.374h14.71c1.73 0 2.813-1.874 1.948-3.374L13.949 3.378c-.866-1.5-3.032-1.5-3.898 0L2.697 16.126ZM12 15.75h.007v.008H12v-.008Z" />
                </svg>
                오프라인 상태입니다 · 저장한 내용은 연결 복구 시 자동 동기화됩니다
            </div>
        );
    }

    if (showReconnected) {
        return (
            <div
                role="status"
                aria-live="polite"
                style={SAFE_TOP_PADDING}
                className="fixed top-0 left-0 right-0 z-[9999] bg-green-500 dark:bg-green-600 text-white text-center py-2 px-4 text-sm font-medium flex items-center justify-center gap-2 animate-fade-in"
            >
                <svg className="w-4 h-4 shrink-0" aria-hidden="true" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" d="m4.5 12.75 6 6 9-13.5" />
                </svg>
                다시 연결되었습니다 · 저장한 내용을 동기화합니다
            </div>
        );
    }

    return null;
}
