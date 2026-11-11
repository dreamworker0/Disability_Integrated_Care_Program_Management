/**
 * React 트리 밖(유틸·훅 내부 콜백 등)에서 토스트를 띄우는 진입점.
 *
 * 예전에는 이 자리에서 `react-hot-toast` 를 직접 불렀지만, 그 라이브러리의 `<Toaster />` 는
 * 앱 어디에도 마운트된 적이 없어 31개 파일의 성공·오류 알림이 **화면에 한 번도 나오지 않았다**
 * (단위 테스트는 react-hot-toast 를 모킹해서 드러나지 않았다). 화면에 실제로 그려지는 토스트는
 * `ToastProviderWrapper` 가 렌더링하는 `useToastStore` 하나뿐이므로, 이 모듈은 그 스토어로
 * 보낸다. react-hot-toast 를 다시 들이지 말 것.
 */
import { useToastStore } from '../store/useToastStore';

export interface ToastCallOptions {
    /** 같은 id 의 토스트를 새 것으로 교체한다(react-hot-toast 의 `id` 와 같은 의미). */
    id?: string;
    duration?: number;
}

const DEFAULT_DURATION = { success: 3000, error: 5000, info: 3000, warning: 5000 } as const;

function show(type: keyof typeof DEFAULT_DURATION, message: string, options: ToastCallOptions = {}) {
    useToastStore.getState().showToast(message, type, {
        duration: options.duration ?? DEFAULT_DURATION[type],
        key: options.id,
    });
}

export const toast = {
    success: (message: string, options?: ToastCallOptions) => show('success', message, options),
    error: (message: string, options?: ToastCallOptions) => show('error', message, options),
    info: (message: string, options?: ToastCallOptions) => show('info', message, options),
    warning: (message: string, options?: ToastCallOptions) => show('warning', message, options),
};

export default toast;
