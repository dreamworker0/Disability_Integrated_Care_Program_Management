import { describe, it, expect } from 'vitest';
import {
    DEFAULT_PAYMENT_FAIL_MESSAGE,
    paymentFailMessage,
    safePaymentErrorCode,
} from '../../lib/paymentFailMessage';

describe('결제 실패 안내 문구', () => {
    it('알려진 코드는 정해 둔 문구를 쓴다', () => {
        expect(paymentFailMessage('PAY_PROCESS_CANCELED')).toBe('결제를 취소했습니다.');
    });

    it('모르는 코드·객체 속성 이름은 기본 문구로 떨어진다', () => {
        expect(paymentFailMessage('SOMETHING_ELSE')).toBe(DEFAULT_PAYMENT_FAIL_MESSAGE);
        expect(paymentFailMessage('constructor')).toBe(DEFAULT_PAYMENT_FAIL_MESSAGE);
        expect(paymentFailMessage('__proto__')).toBe(DEFAULT_PAYMENT_FAIL_MESSAGE);
    });

    it('오류 코드는 영문 대문자·숫자·밑줄만 그대로 보여 준다', () => {
        expect(safePaymentErrorCode('REJECT_CARD_COMPANY')).toBe('REJECT_CARD_COMPANY');
        expect(safePaymentErrorCode(null)).toBe('UNKNOWN_ERROR');
        expect(safePaymentErrorCode('계좌로 입금하세요 110-123')).toBe('UNKNOWN_ERROR');
        expect(safePaymentErrorCode('%')).toBe('UNKNOWN_ERROR');
        expect(safePaymentErrorCode('A'.repeat(65))).toBe('UNKNOWN_ERROR');
    });
});
