import { create } from 'zustand';

export interface ConfirmOptions {
    title?: string;
    message: string;
    type?: 'confirm' | 'input';
    inputLabel?: string;
    inputPlaceholder?: string;
    inputDefault?: string;
    confirmText?: string;
    cancelText?: string;
    confirmColor?: 'primary' | 'danger' | 'warning';
}

interface ConfirmState {
    open: boolean;
    options: ConfirmOptions;
    // 입력 모달의 경우 텍스트를, 아니면 boolean을 반환합니다.
    resolveCallback: ((value: boolean | string | null) => void) | null;
    
    // Actions
    // 반환타입을 T로 추론하거나 제약 없이 union 사용
    confirm: (options: ConfirmOptions) => Promise<boolean | string | null>;
    handleConfirm: (value?: string) => void;
    handleCancel: () => void;
}

export const useConfirmStore = create<ConfirmState>((set, get) => ({
    open: false,
    options: { message: '' },
    resolveCallback: null,
    
    confirm: (options) => {
        // 확인창이 열린 채로 다시 호출되면 새 요청이 이전 resolve 를 덮어써, 이전 호출부의
        // await 가 영영 끝나지 않았다(저장 중 상태 잠김 등). 이전 요청은 취소(false)로 먼저 끝낸다.
        const { resolveCallback: previous } = get();
        return new Promise<boolean | string | null>((resolve) => {
            set({ open: true, options, resolveCallback: resolve });
            if (previous) previous(false);
        });
    },
    
    handleConfirm: (value?: string) => {
        const { resolveCallback, options } = get();
        set({ open: false, resolveCallback: null });
        if (resolveCallback) {
            // input 타입이고 값이 전달되었으면 string 반환, 없으면 기본적으로 true 반환
            // input이면서 값이 없으면 빈 문자열('') 반환
            if (options.type === 'input') {
                resolveCallback(value ?? '');
            } else {
                resolveCallback(true);
            }
        }
    },
    
    handleCancel: () => {
        const { resolveCallback } = get();
        set({ open: false, resolveCallback: null });
        if (resolveCallback) resolveCallback(false);
    }
}));
