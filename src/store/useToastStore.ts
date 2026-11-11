import { create } from 'zustand';

export type ToastType = 'info' | 'success' | 'warning' | 'error';

export interface ToastOptions {
    duration?: number;
    actionLabel?: string;
    onAction?: () => void;
    /**
     * 같은 key 의 토스트가 떠 있으면 그것을 지우고 새로 띄운다(중복 누적 방지).
     * 예: 자동 저장 알림처럼 짧은 간격으로 반복되는 메시지.
     */
    key?: string;
}

export interface ToastItem {
    id: number;
    message: string;
    type: ToastType;
    actionLabel: string | null;
    onAction: (() => void) | null;
    key: string | null;
}

interface ToastState {
    toasts: ToastItem[];
    showToast: (message: string, type?: ToastType, options?: number | ToastOptions) => void;
    removeToast: (id: number) => void;
}

export const useToastStore = create<ToastState>((set) => ({
    toasts: [],
    showToast: (message, type = 'info', options = 3000) => {
        const id = Date.now() + Math.random();
        const config: Required<Pick<ToastOptions, 'duration'>> & ToastOptions =
            typeof options === 'number'
                ? { duration: options }
                : { duration: 5000, ...options };
        const key = config.key ?? null;

        set((state) => ({
            toasts: [
                ...(key ? state.toasts.filter(t => t.key !== key) : state.toasts),
                {
                    id,
                    message,
                    type,
                    actionLabel: config.actionLabel || null,
                    onAction: config.onAction || null,
                    key,
                },
            ]
        }));

        setTimeout(() => {
            set((state) => ({
                toasts: state.toasts.filter(t => t.id !== id)
            }));
        }, config.duration);
    },
    removeToast: (id) => set((state) => ({
        toasts: state.toasts.filter(t => t.id !== id)
    })),
}));
