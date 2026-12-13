/**
 * 결제 실패 화면(PaymentFail) 안내 문구.
 *
 * 쿼리의 `message` 는 화면에 쓰지 않는다 — 누구나 링크로 가짜 안내문을 띄울 수 있었다
 * (2026-12-13 보안 점검). 오류 코드별로 정해 둔 문구만 보여 준다.
 */
/** 토스페이먼츠 결제창 실패 코드 → 안내 문구. 없는 코드는 DEFAULT_MESSAGE. */
export const PAYMENT_FAIL_MESSAGES: Readonly<Record<string, string>> = {
  PAY_PROCESS_CANCELED: '결제를 취소했습니다.',
  PAY_PROCESS_ABORTED: '결제가 중간에 중단되었습니다. 다시 시도해 주세요.',
  REJECT_CARD_COMPANY: '카드사에서 결제를 거절했습니다. 카드사에 문의하시거나 다른 결제 수단으로 시도해 주세요.',
};
export const DEFAULT_PAYMENT_FAIL_MESSAGE = '결제 처리 중 문제가 발생했습니다.';

/** 화면에 보여 줄 오류 코드 — 영문 대문자·숫자·밑줄만, 아니면 UNKNOWN_ERROR. */
export function safePaymentErrorCode(raw: string | null): string {
  return raw && /^[A-Z0-9_]{1,64}$/.test(raw) ? raw : 'UNKNOWN_ERROR';
}

/** 오류 코드 → 안내 문구. 모르는 코드는 기본 문구. */
export function paymentFailMessage(code: string): string {
  return Object.hasOwn(PAYMENT_FAIL_MESSAGES, code) ? PAYMENT_FAIL_MESSAGES[code] : DEFAULT_PAYMENT_FAIL_MESSAGE;
}
