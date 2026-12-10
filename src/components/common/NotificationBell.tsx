import { useState, useEffect, useRef, useCallback } from 'react';
import { useAuth } from '../../hooks/useAuth';
import { subscribeNotifications, markNotificationsRead, getNotifications, deleteNotification } from '../../lib/firestore';
import type { Notification } from '../../types/notification';
import { logger } from '../../lib/logger';
import MarkdownText from './MarkdownText';

const URL_REGEX = /(https?:\/\/[^\s]+)/g;

function renderMessageWithLinks(text: string) {
    if (!text) return null;
    const parts = text.split(URL_REGEX);
    return parts.map((part, i) => {
        if (part.match(URL_REGEX)) {
            return (
                <a
                    key={i}
                    href={part}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-primary-500 hover:text-primary-600 dark:text-primary-400 dark:hover:text-primary-300 underline break-all"
                >
                    {part}
                </a>
            );
        }
        return <span key={i}>{part}</span>;
    });
}

/** 알림 유형별 아이콘 반환 */
function getNotificationIcon(type?: string) {
    switch (type) {
        case 'feedback_reply': return '💬';
        case 'approval': return '✅';
        case 'rejection': return '❌';
        case 'admin_notice': return '📢';
        default: return 'ℹ️';
    }
}

export default function NotificationBell() {
    const { user } = useAuth();
    const [notifications, setNotifications] = useState<Notification[]>([]);
    const [isOpen, setIsOpen] = useState(false);
    const [allNotifications, setAllNotifications] = useState<Notification[]>([]);
    const containerRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        if (!user) return;
        const unsubscribe = subscribeNotifications(user.uid, (notifs) => {
            setNotifications(notifs as Notification[]);
        });
        return () => unsubscribe();
    }, [user]);

    // 외부 클릭 감지
    const handleClickOutside = useCallback((e: MouseEvent | TouchEvent) => {
        if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
            setIsOpen(false);
        }
    }, []);

    useEffect(() => {
        if (isOpen) {
            document.addEventListener('mousedown', handleClickOutside);
            document.addEventListener('touchstart', handleClickOutside);
        }
        return () => {
            document.removeEventListener('mousedown', handleClickOutside);
            document.removeEventListener('touchstart', handleClickOutside);
        };
    }, [isOpen, handleClickOutside]);

    const handleOpen = async () => {
        setIsOpen(!isOpen);
        if (!isOpen && user) {
            // 읽지 않은 알림 모두 읽음 처리 → 뱃지 숫자 즉시 제거.
            // 건마다 updateDoc 을 보내지 않고 한 번의 배치 쓰기로 묶는다.
            markNotificationsRead(notifications.map(n => n.id)).catch(() => {
                // 실패는 markNotificationsRead 의 captureError 가 이미 보고한다 — 다음 열 때 다시 시도된다
            });
            const all = await getNotifications(user.uid, 20);
            setAllNotifications((all as Notification[]).map(n => ({ ...n, read: true })));
        }
    };

    const handleDelete = async (id: string) => {
        try {
            await deleteNotification(id);
            setAllNotifications(prev => prev.filter(n => n.id !== id));
            setNotifications(prev => prev.filter(n => n.id !== id));
        } catch (error) {
            logger.error('Failed to delete notification:', error);
        }
    };

    const unreadCount = notifications.length;

    return (
        <div className="relative" ref={containerRef}>
            <button
                onClick={handleOpen}
                aria-expanded={isOpen}
                className="relative btn-icon text-surface-500 dark:text-surface-400 hover:text-surface-700 dark:text-surface-300"
                aria-label={`알림${unreadCount > 0 ? ` (${unreadCount}건 읽지 않음)` : ''}`}
            >
                <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M14.857 17.082a23.848 23.848 0 0 0 5.454-1.31A8.967 8.967 0 0 1 18 9.75V9A6 6 0 0 0 6 9v.75a8.967 8.967 0 0 1-2.312 6.022c1.733.64 3.56 1.085 5.455 1.31m5.714 0a24.255 24.255 0 0 1-5.714 0m5.714 0a3 3 0 1 1-5.714 0" />
                </svg>
                {unreadCount > 0 && (
                    <span className="absolute -top-1 -right-1 w-5 h-5 bg-red-500 dark:bg-red-600 text-white text-xs font-bold rounded-full flex items-center justify-center animate-scale-in">
                        {unreadCount > 9 ? '9+' : unreadCount}
                    </span>
                )}
            </button>

            {isOpen && (
                <div className="notification-dropdown">
                    <div className="p-4 border-b border-surface-100 dark:border-surface-700">
                        <h3 className="font-semibold text-surface-800 dark:text-surface-200">알림</h3>
                    </div>
                    {allNotifications.length === 0 ? (
                        <div className="p-8 text-center text-sm text-surface-500 dark:text-surface-400">
                            알림이 없습니다
                        </div>
                    ) : (
                        // 알림 한 건은 읽기 전용 목록 항목이다. 예전에는 항목 전체가 <div role="button"> 이라
                        // aria-label('읽은 알림')이 제목·본문을 덮어 스크린리더가 내용을 못 읽었고, 그 안에 삭제 버튼과
                        // 본문 링크가 중첩돼 있었다(열 때 모두 읽음 처리하므로 항목 클릭 동작도 실제로는 없었다).
                        <ul className="divide-y divide-surface-50 dark:divide-surface-700">
                            {allNotifications.map(n => {
                                const icon = getNotificationIcon(n.type);
                                return (
                                    <li
                                        key={n.id}
                                        className={`p-4 transition-colors ${n.read ? 'bg-white dark:bg-surface-800' : 'bg-primary-50/50 dark:bg-primary-900/20'
                                            } hover:bg-surface-50 dark:hover:bg-surface-700`}
                                    >
                                        <div className="flex items-start gap-2">
                                            <span className="text-base mt-0.5 flex-shrink-0" aria-hidden="true">{icon}</span>
                                            <div className="min-w-0 flex-1 pr-4">
                                                <div className="flex justify-between items-start gap-2">
                                                    <p className="text-sm font-medium text-surface-800 dark:text-surface-200">{n.title}</p>
                                                    <button
                                                        type="button"
                                                        onClick={() => handleDelete(n.id)}
                                                        className="text-surface-500 dark:text-surface-400 hover:text-red-500 transition-colors p-1 -mr-2"
                                                        aria-label={n.title ? `알림 삭제: ${n.title}` : '알림 삭제'}
                                                    >
                                                        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" aria-hidden="true">
                                                            <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                                                        </svg>
                                                    </button>
                                                </div>
                                                {/* 문의·건의 답변만 운영자가 쓴 서식대로 그린다. 다른 알림은 서버가 만든 평문이라 그대로 둔다.
                                                    링크를 눌러도 항목·바깥 요소의 클릭으로 번지지 않게 막는다. */}
                                                {n.type === 'feedback_reply' ? (
                                                    <MarkdownText
                                                        text={n.message}
                                                        size="xs"
                                                        stopLinkPropagation
                                                        className="text-xs text-surface-500 dark:text-surface-400 mt-1 leading-relaxed"
                                                    />
                                                ) : (
                                                    <p className="text-xs text-surface-500 dark:text-surface-400 mt-1 break-words whitespace-pre-wrap leading-relaxed">
                                                        {renderMessageWithLinks(n.message)}
                                                    </p>
                                                )}
                                            </div>
                                        </div>
                                    </li>
                                );
                            })}
                        </ul>
                    )}
                </div>
            )}
        </div>
    );
}
