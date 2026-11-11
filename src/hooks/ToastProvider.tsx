import { ReactNode } from 'react';
import { useToastStore, type ToastItem } from '../store/useToastStore';

export function ToastProviderWrapper({ children }: { children: ReactNode }) {
    const toasts = useToastStore(state => state.toasts);
    const removeToast = useToastStore(state => state.removeToast);

    const handleAction = (toast: ToastItem) => {
        removeToast(toast.id);
        if (toast.onAction) toast.onAction();
    };

    return (
        <>
            {children}
            {/* 토스트 렌더링 — 라이브 영역은 항상 DOM 에 둔다. 토스트가 생길 때 영역째 새로 삽입하면
                스크린리더가 변경을 감지하지 못해 읽지 않는다. */}
            <div
                role="status"
                aria-live="polite"
                className="pointer-events-none fixed right-4 z-[9999] flex flex-col gap-2 max-w-sm"
                style={{ top: 'calc(1rem + env(safe-area-inset-top, 0px))' }}
            >
                    {toasts.map(toast => (
                        <div
                            key={toast.id}
                            className={`
                                pointer-events-auto px-4 py-3 rounded-lg shadow-lg text-white text-sm font-medium
                                animate-slide-in flex items-center gap-2
                                ${toast.type === 'error' ? 'bg-red-500' :
                                    toast.type === 'success' ? 'bg-green-500' :
                                        toast.type === 'warning' ? 'bg-yellow-500 text-gray-900' :
                                            'bg-blue-500'}
                            `}
                        >
                            <span className="shrink-0" aria-hidden="true">
                                {toast.type === 'error' ? '❌' :
                                    toast.type === 'success' ? '✅' :
                                        toast.type === 'warning' ? '⚠️' : 'ℹ️'}
                            </span>
                            {/* 본문은 그대로 읽히게 둔다 — 예전에는 본문 span 에 aria-label="알림 닫기" 를 붙여
                                스크린리더가 메시지 대신 "알림 닫기"만 읽었다. 닫기는 별도 버튼으로 분리. */}
                            <span className="flex-1">
                                {toast.message}
                            </span>
                            {toast.actionLabel && (
                                <button
                                    onClick={() => handleAction(toast)}
                                    className={`
                                        shrink-0 px-2 py-1 rounded text-xs font-bold
                                        transition-colors duration-150
                                        ${toast.type === 'warning'
                                            ? 'bg-gray-800 text-white hover:bg-gray-700'
                                            : 'bg-white/20 hover:bg-white/30'}
                                    `}
                                >
                                    {toast.actionLabel}
                                </button>
                            )}
                            <button
                                type="button"
                                onClick={() => removeToast(toast.id)}
                                aria-label="알림 닫기"
                                className="shrink-0 -my-1 -mr-2 flex h-8 w-8 items-center justify-center rounded opacity-80 hover:opacity-100 hover:bg-white/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
                            >
                                <span aria-hidden="true">✕</span>
                            </button>
                        </div>
                    ))}
            </div>
        </>
    );
}
