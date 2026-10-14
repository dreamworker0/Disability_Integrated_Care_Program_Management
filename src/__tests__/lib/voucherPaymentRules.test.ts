import { describe, it, expect } from 'vitest';
import {
  isCancelledPayment,
  selectNewByFingerprint,
  voucherPaymentFingerprint,
  voucherSignedMinutes,
} from '../../lib/voucherPaymentRules';

// 업로드 중복 차단·진단 스크립트가 공유하는 판정 (ADR-0009).
describe('voucherPaymentRules', () => {
  const base = {
    approvedAt: '2026-06-02 17:00:00', paymentType: '정상결제', serviceType: '주간활동서비스',
    businessType: '', beneficiaryName: '홍길동', headcount: '1인', staffName: '김제공',
    amount: 61500, totalMinutes: 330, startTime: '06-02 09:30', endTime: '06-02 15:00',
    paymentMethod: '전용단말기', retroReason: '',
  };

  it('승인취소·매입취소만 취소로 본다', () => {
    expect(isCancelledPayment('승인취소')).toBe(true);
    expect(isCancelledPayment('매입취소')).toBe(true);
    expect(isCancelledPayment(' 승인취소 ')).toBe(true);
    expect(isCancelledPayment('정상결제')).toBe(false);
    expect(isCancelledPayment(undefined)).toBe(false);
  });

  it('분은 totalMinutes 우선, 없으면 구버전 usedHours(시간)를 분으로', () => {
    expect(voucherSignedMinutes({ totalMinutes: 330 })).toBe(330);
    expect(voucherSignedMinutes({ totalMinutes: 0, usedHours: 5.5 })).toBe(330);
    expect(voucherSignedMinutes({ totalMinutes: 0, usedHours: 10 / 60 })).toBe(10);
  });

  it('지문은 순번·업로드 메타·orgId·yearMonth 를 무시한다', () => {
    const a = voucherPaymentFingerprint({ ...base, seq: 1, uploadedBy: 'u1', uploadedAt: 'x', createdAt: 'y', id: 'd1' });
    const b = voucherPaymentFingerprint({ ...base, seq: 99, uploadedBy: 'u2', uploadedAt: 'z', orgId: 'o', yearMonth: '2026-06' });
    expect(a).toBe(b);
  });

  it('지문은 결제 내용이 다르면 다르다', () => {
    const a = voucherPaymentFingerprint(base);
    for (const over of [
      { paymentType: '승인취소' }, { amount: 61501 }, { totalMinutes: 300 }, { startTime: '06-02 09:31' },
      { beneficiaryName: '홍길순' }, { staffName: '이제공' }, { approvedAt: '2026-06-02 17:00:01' },
    ]) {
      expect(voucherPaymentFingerprint({ ...base, ...over })).not.toBe(a);
    }
  });

  it('레거시 필드명 문서와 정본 문서의 지문이 같다', () => {
    const { headcount, staffName, retroReason, totalMinutes, ...rest } = base;
    const legacy = {
      ...rest, targetPersonnel: headcount, providerName: staffName,
      retroactiveReason: retroReason, usedHours: totalMinutes / 60,
    };
    expect(voucherPaymentFingerprint(legacy)).toBe(voucherPaymentFingerprint(base));
  });

  it('null·undefined·공백·문자열 숫자를 같은 기준으로 정규화한다', () => {
    expect(voucherPaymentFingerprint({ ...base, retroReason: null })).toBe(voucherPaymentFingerprint({ ...base, retroReason: '' }));
    expect(voucherPaymentFingerprint({ ...base, beneficiaryName: ' 홍길동 ' })).toBe(voucherPaymentFingerprint(base));
    expect(voucherPaymentFingerprint({ ...base, amount: '61500' })).toBe(voucherPaymentFingerprint(base));
  });

  describe('selectNewByFingerprint — 개수 기준', () => {
    const id = (s: string) => s;
    it('저장된 개수만큼만 중복으로 본다', () => {
      expect(selectNewByFingerprint(['a'], ['a', 'a', 'b'], id)).toEqual({ fresh: ['a', 'b'], duplicates: 1 });
      expect(selectNewByFingerprint(['a', 'a'], ['a', 'a', 'a'], id)).toEqual({ fresh: ['a'], duplicates: 2 });
    });
    it('저장된 것이 없으면 전부 새 결제', () => {
      expect(selectNewByFingerprint([], ['a', 'a'], id)).toEqual({ fresh: ['a', 'a'], duplicates: 0 });
    });
    it('전부 저장돼 있으면 새 결제 0', () => {
      expect(selectNewByFingerprint(['a', 'b'], ['b', 'a'], id)).toEqual({ fresh: [], duplicates: 2 });
    });
  });
});
