import { describe, it, expect } from 'vitest';
import { isPaymentOpen, PAYMENT_LAUNCH_AT } from '../../config/paymentLaunch';
import { FAQ_ITEMS } from '../../lib/faqData';

describe('paymentLaunch — 유료화 시작 시각', () => {
  it('2028-01-01 00:00 한국 시간이다', () => {
    expect(PAYMENT_LAUNCH_AT.toISOString()).toBe('2027-12-31T15:00:00.000Z');
  });

  it('무료 기간(2027년 말까지)에는 결제를 열지 않는다', () => {
    expect(isPaymentOpen(new Date('2026-12-10T12:00:00+09:00'))).toBe(false);
    expect(isPaymentOpen(new Date('2027-12-31T23:59:59+09:00'))).toBe(false);
  });

  it('2028년 1월 1일 0시(한국 시간)부터 연다', () => {
    expect(isPaymentOpen(new Date('2028-01-01T00:00:00+09:00'))).toBe(true);
    expect(isPaymentOpen(new Date('2028-03-01T09:00:00+09:00'))).toBe(true);
  });

  it('FAQ 요금 안내가 같은 날짜를 말한다 — 날짜를 바꾸면 문구도 함께 고친다', () => {
    const pricing = FAQ_ITEMS.find((f) => f.id === 'pricing');
    const text = pricing?.answer.join('\n') ?? '';
    expect(text).toContain('2027년 12월 31일까지는 무료');
    expect(text).toContain('2028년 1월부터');
  });
});
