/**
 * 토스페이먼츠 결제 SDK(V2) 지연 로더.
 *
 * 예전에는 index.html 이 `<script src="https://js.tosspayments.com/v2/standard" defer>` 로
 * 모든 화면(랜딩·직원 화면 포함)에서 SDK 를 받았다. 결제는 관리자 결제 화면(PaymentPage)
 * 한 곳뿐이므로 그 화면에 들어올 때만 스크립트를 붙인다.
 *
 * - CSP: firebase.json 의 `script-src` 가 이미 `https://js.tosspayments.com` 을 허용한다
 *   (외부 src 스크립트는 동적으로 붙여도 같은 출처 허용 목록으로 판정된다).
 * - 실패(네트워크·차단·시간 초과) 시 대기 중인 Promise 를 버려 다음 호출이 다시 시도하게 한다.
 */

export interface TossPaymentInstance {
    requestPayment: (params: {
        method: string;
        amount: { value: number; currency: string };
        orderId: string;
        orderName: string;
        successUrl: string;
        failUrl: string;
        customerEmail?: string;
        customerName?: string;
        customerMobilePhone?: string;
    }) => Promise<void>;
}

export type TossPaymentsFactory = (clientKey: string) => {
    payment: (params: { customerKey: string }) => TossPaymentInstance;
};

declare global {
    interface Window {
        TossPayments?: TossPaymentsFactory;
    }
}

export const TOSS_PAYMENTS_SDK_URL = 'https://js.tosspayments.com/v2/standard';
export const TOSS_PAYMENTS_SDK_TIMEOUT_MS = 15_000;

let pending: Promise<TossPaymentsFactory> | null = null;

export function loadTossPaymentsSdk(): Promise<TossPaymentsFactory> {
    if (window.TossPayments) return Promise.resolve(window.TossPayments);
    if (pending) return pending;

    pending = new Promise<TossPaymentsFactory>((resolve, reject) => {
        const script = document.createElement('script');
        script.src = TOSS_PAYMENTS_SDK_URL;
        script.async = true;

        const timer = setTimeout(() => {
            fail(new Error('토스페이먼츠 SDK 로딩 시간이 초과되었습니다.'));
        }, TOSS_PAYMENTS_SDK_TIMEOUT_MS);

        function settle() {
            clearTimeout(timer);
            script.onload = null;
            script.onerror = null;
        }

        function fail(err: Error) {
            settle();
            // 실패한 태그를 남기면 재시도 때 같은 태그가 둘이 된다
            script.remove();
            pending = null;
            reject(err);
        }

        script.onload = () => {
            if (window.TossPayments) {
                settle();
                resolve(window.TossPayments);
            } else {
                fail(new Error('토스페이먼츠 SDK 를 불러왔지만 초기화 함수가 없습니다.'));
            }
        };
        script.onerror = () => {
            fail(new Error('토스페이먼츠 SDK 를 불러오지 못했습니다.'));
        };

        document.head.appendChild(script);
    });

    return pending;
}
