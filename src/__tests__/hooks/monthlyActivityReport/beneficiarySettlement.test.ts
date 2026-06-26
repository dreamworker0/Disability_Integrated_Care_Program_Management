/**
 * computeVoucherAmount / aggregateBeneficiarySettlement 단위 테스트 —
 * 통계 화면의 "당사자별 누적 환산시간/총금액" 집계 코어.
 *
 * 검증 포인트:
 *  - 금액 부호 규칙이 computeVoucherHours 와 동일(정상/소급 +, 취소 −, 인정결제 −)
 *  - amount 의 저장 부호와 무관(Math.abs 후 결제구분 부호 적용)
 *  - 당사자별 그룹핑(이름 공백 정규화), 취소 행으로 net 차감, 총금액 내림차순 정렬
 */
import { describe, it, expect } from 'vitest';
import {
  computeVoucherAmount,
  computeVoucherHours,
  aggregateBeneficiarySettlement,
} from '../../../hooks/monthlyActivityReport/monthlyReportCalculations';
import type { VoucherPayment } from '../../../types/voucherPayment';

/** 테스트에 필요한 필드만 채운 최소 바우처 객체 */
const v = (over: Partial<VoucherPayment>): VoucherPayment =>
  ({
    beneficiaryName: '홍길동',
    paymentType: '정상결제',
    serviceType: '바우처',
    amount: 100000,
    totalMinutes: 480, // 8h
    ...over,
  } as VoucherPayment);

describe('computeVoucherAmount — 결제구분/사업유형 부호', () => {
  it('정상결제·소급결제는 금액을 더한다', () => {
    expect(computeVoucherAmount(v({ paymentType: '정상결제', amount: 100000 }))).toBe(100000);
    expect(computeVoucherAmount(v({ paymentType: '소급결제', amount: 50000 }))).toBe(50000);
  });

  it('승인취소·매입취소는 금액을 차감한다', () => {
    expect(computeVoucherAmount(v({ paymentType: '승인취소', amount: 100000 }))).toBe(-100000);
    expect(computeVoucherAmount(v({ paymentType: '매입취소', amount: 30000 }))).toBe(-30000);
  });

  it('인정결제(사업유형)는 차감 부호로 적용되며 computeVoucherHours 와 동일한 규칙을 따른다', () => {
    // 정상결제 + 인정결제 = +base − base = 0 (시간 계산과 동일하게 자기상쇄)
    const selfCancel = v({ paymentType: '정상결제', serviceType: '인정결제', amount: 100000, totalMinutes: 480 });
    expect(computeVoucherAmount(selfCancel)).toBe(0);
    expect(computeVoucherHours(selfCancel)).toBe(0);
    // 더하지 않는 결제구분 + 인정결제 = 순수 차감
    const pureDeduct = v({ paymentType: '', serviceType: '인정결제', amount: 100000 });
    expect(computeVoucherAmount(pureDeduct)).toBe(-100000);
  });

  it('금액 부호 규칙이 computeVoucherHours 의 시간 부호와 일치한다', () => {
    const rows = [
      v({ paymentType: '정상결제', amount: 100000, totalMinutes: 480 }),
      v({ paymentType: '승인취소', amount: 100000, totalMinutes: 480 }),
      v({ paymentType: '소급결제', amount: 50000, totalMinutes: 240 }),
    ];
    rows.forEach(r => {
      expect(Math.sign(computeVoucherAmount(r))).toBe(Math.sign(computeVoucherHours(r)));
    });
  });

  it('amount 의 저장 부호와 무관하게 결제구분으로 부호를 정한다 (Math.abs)', () => {
    expect(computeVoucherAmount(v({ paymentType: '승인취소', amount: -100000 }))).toBe(-100000);
    expect(computeVoucherAmount(v({ paymentType: '정상결제', amount: -100000 }))).toBe(100000);
  });

  it('알 수 없는 결제구분은 0 (집계에 영향 없음)', () => {
    expect(computeVoucherAmount(v({ paymentType: '', amount: 100000 }))).toBe(0);
  });
});

describe('aggregateBeneficiarySettlement — 당사자별 누적', () => {
  it('동일 당사자의 여러 행을 합산한다', () => {
    const result = aggregateBeneficiarySettlement([
      v({ beneficiaryName: '홍길동', amount: 100000, totalMinutes: 480 }),
      v({ beneficiaryName: '홍길동', amount: 50000, totalMinutes: 240 }),
    ]);
    expect(result).toHaveLength(1);
    expect(result[0].beneficiaryName).toBe('홍길동');
    expect(result[0].totalAmount).toBe(150000);
    expect(result[0].convertedHours).toBe(12); // 8h + 4h
  });

  it('이름의 공백 차이를 같은 당사자로 묶는다', () => {
    const result = aggregateBeneficiarySettlement([
      v({ beneficiaryName: '홍 길동', amount: 100000 }),
      v({ beneficiaryName: '홍길동', amount: 100000 }),
    ]);
    expect(result).toHaveLength(1);
    expect(result[0].totalAmount).toBe(200000);
  });

  it('취소 행은 누적에서 차감되어 net 으로 표시된다', () => {
    const result = aggregateBeneficiarySettlement([
      v({ beneficiaryName: '김철수', paymentType: '정상결제', amount: 100000, totalMinutes: 480 }),
      v({ beneficiaryName: '김철수', paymentType: '승인취소', amount: 100000, totalMinutes: 480 }),
    ]);
    expect(result[0].totalAmount).toBe(0);
    expect(result[0].convertedHours).toBe(0);
  });

  it('누적 총금액 내림차순으로 정렬한다', () => {
    const result = aggregateBeneficiarySettlement([
      v({ beneficiaryName: '적은사람', amount: 30000 }),
      v({ beneficiaryName: '많은사람', amount: 200000 }),
      v({ beneficiaryName: '중간사람', amount: 100000 }),
    ]);
    expect(result.map(r => r.beneficiaryName)).toEqual(['많은사람', '중간사람', '적은사람']);
  });

  it('이름이 빈 행은 무시한다', () => {
    const result = aggregateBeneficiarySettlement([
      v({ beneficiaryName: '', amount: 100000 }),
      v({ beneficiaryName: '   ', amount: 100000 }),
      v({ beneficiaryName: '홍길동', amount: 100000 }),
    ]);
    expect(result).toHaveLength(1);
    expect(result[0].beneficiaryName).toBe('홍길동');
  });

  it('환산시간은 소수 1자리로 반올림한다', () => {
    const result = aggregateBeneficiarySettlement([
      v({ beneficiaryName: '홍길동', totalMinutes: 25 }), // 25/60 = 0.4166...h
    ]);
    expect(result[0].convertedHours).toBe(0.4);
  });
});
