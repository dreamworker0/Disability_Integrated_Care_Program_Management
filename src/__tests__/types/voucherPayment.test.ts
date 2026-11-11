import { describe, it, expect } from 'vitest';
import { VoucherPaymentSchema, VoucherPaymentRowSchema } from '../../types/voucherPayment';

// 선택 문자열 필드(businessType·retroReason·remarks)에 비문자열 값이 들어와도 스키마 전체가
// 실패하지 않고 그 필드만 null 로 떨어져야 한다 — 전체 실패는 읽기에서 금액·시간 0 문서,
// 업로드에서 행 제외로 이어졌다.
describe('VoucherPaymentSchema 선택 필드 폴백', () => {
  const base = {
    id: 'v1',
    orgId: 'org-1',
    seq: 1,
    approvedAt: '2026-10-01 10:00:00',
    serviceType: '통합돌봄',
    beneficiaryName: '홍길동',
    amount: 15000,
    totalMinutes: 120,
  };

  it.each(['businessType', 'retroReason', 'remarks'] as const)('%s 가 숫자여도 문서가 살아남는다', (field) => {
    const parsed = VoucherPaymentSchema.safeParse({ ...base, [field]: 123 });
    expect(parsed.success).toBe(true);
    if (!parsed.success) return;
    expect(parsed.data[field]).toBeNull();
    expect(parsed.data.amount).toBe(15000);
    expect(parsed.data.totalMinutes).toBe(120);
  });

  it('업로드 행 스키마도 비문자열 비고 때문에 행을 버리지 않는다', () => {
    const parsed = VoucherPaymentRowSchema.safeParse({ ...base, remarks: { rich: true } });
    expect(parsed.success).toBe(true);
  });

  it('정상 문자열 값과 값 없음은 그대로 보존한다', () => {
    const parsed = VoucherPaymentSchema.safeParse({ ...base, businessType: '사업A', retroReason: '누락', remarks: '비고' });
    expect(parsed.success && parsed.data).toMatchObject({ businessType: '사업A', retroReason: '누락', remarks: '비고' });
    const empty = VoucherPaymentSchema.safeParse(base);
    expect(empty.success && empty.data.businessType).toBeUndefined();
  });
});
