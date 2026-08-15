import { describe, it, expect } from 'vitest';
import { z } from 'zod';
import {
  BENEFICIARY_REFERENCES,
  NAME_ONLY_REFERENCES,
  blockingReferences,
  cascadeReferences,
  unlinkReferences,
  extractDenormalizedName,
  extractReferencedIds,
} from '../../lib/firestore/beneficiaryReferences';
import { ActivityRecordSchema } from '../../schemas/activityRecord';
import { ActivityPlanSchema } from '../../schemas/activityPlan';
import { ClassMatchingSchema } from '../../types/classMatching';
import { BeneficiaryMonthlyActivitySchema } from '../../types/beneficiaryMonthlyActivity';
import { GroupSchema } from '../../types/group';
import { VoucherPaymentSchema } from '../../types/voucherPayment';

/**
 * 참조 목록이 실제 스키마와 어긋나면 가드·진단·정리가 **동시에** 눈이 먼다.
 * 필드명이 바뀌었는데 목록만 옛 이름을 들고 있으면 "고아 0건" 이라는 조용한 거짓말이 나온다.
 * 그래서 목록이 스키마에서 파생 가능한지를 테스트로 고정한다.
 */
const SCHEMA_BY_COLLECTION: Record<string, z.ZodObject<z.ZodRawShape>> = {
  activityRecords: ActivityRecordSchema,
  activityPlans: ActivityPlanSchema,
  classMatchings: ClassMatchingSchema,
  beneficiaryMonthlyActivities: BeneficiaryMonthlyActivitySchema,
  groups: GroupSchema,
};

describe('beneficiaryReferences — 스키마와의 정합성', () => {
  it('모든 참조의 컬렉션이 알려진 스키마를 갖는다', () => {
    for (const ref of BENEFICIARY_REFERENCES) {
      expect(SCHEMA_BY_COLLECTION[ref.collection], `${ref.collection} 스키마 매핑 누락`).toBeDefined();
    }
  });

  it('참조 필드가 실제 스키마에 존재한다 (필드 rename 시 실패)', () => {
    for (const ref of BENEFICIARY_REFERENCES) {
      const shape = SCHEMA_BY_COLLECTION[ref.collection].shape;
      expect(Object.keys(shape), `${ref.collection}.${ref.field}`).toContain(ref.field);
    }
  });

  it('기관 격리 필드가 실제 스키마에 존재한다 (orgId ↔ organizationId 혼동 방지)', () => {
    for (const ref of BENEFICIARY_REFERENCES) {
      const shape = SCHEMA_BY_COLLECTION[ref.collection].shape;
      expect(Object.keys(shape), `${ref.collection}.${ref.orgField}`).toContain(ref.orgField);
    }
  });

  it('비정규화 이름 필드도 실제 스키마에 존재한다', () => {
    for (const ref of BENEFICIARY_REFERENCES) {
      if (!ref.nameField) continue;
      const shape = SCHEMA_BY_COLLECTION[ref.collection].shape;
      expect(Object.keys(shape), `${ref.collection}.${ref.nameField}`).toContain(ref.nameField);
    }
  });

  it('classMatchings 만 organizationId 를 쓴다 — 이 예외가 사라지면 알아야 한다', () => {
    const byOrgField = new Map(BENEFICIARY_REFERENCES.map(r => [r.collection, r.orgField]));
    expect(byOrgField.get('classMatchings')).toBe('organizationId');
    for (const [collection, orgField] of byOrgField) {
      if (collection === 'classMatchings') continue;
      expect(orgField, `${collection}`).toBe('orgId');
    }
  });

  it('이름으로만 연결되는 곳은 참조 목록에 들어 있지 않다', () => {
    // voucherPayments 를 목록에 넣으면 이름 문자열을 문서 ID 로 오인해 전건을 고아로 신고한다.
    const collections = new Set(BENEFICIARY_REFERENCES.map(r => r.collection));
    for (const nameOnly of NAME_ONLY_REFERENCES) {
      expect(collections.has(nameOnly.collection), `${nameOnly.collection} 오등록`).toBe(false);
      // 그 필드가 실재하는지는 확인해 둔다 (없어진 필드를 근거로 제외하고 있으면 안 되므로)
      expect(Object.keys(VoucherPaymentSchema.shape)).toContain(nameOnly.field);
    }
  });

  it('같은 (컬렉션, 필드) 가 중복 등록되어 있지 않다', () => {
    const keys = BENEFICIARY_REFERENCES.map(r => `${r.collection}.${r.field}`);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('activityPlans 는 두 필드를 모두 등록한다 — clientId 를 빠뜨리면 실적 문서를 통째로 놓친다', () => {
    const planFields = BENEFICIARY_REFERENCES.filter(r => r.collection === 'activityPlans').map(r => r.field);
    expect(planFields).toEqual(expect.arrayContaining(['beneficiaryId', 'clientId']));
  });

  it('정책별 분류가 전체를 빠짐없이 나눈다', () => {
    const total = blockingReferences().length + cascadeReferences().length + unlinkReferences().length;
    expect(total).toBe(BENEFICIARY_REFERENCES.length);
  });

  it('보존 대상(활동기록·활동계획)은 삭제 차단이다', () => {
    const blocking = new Set(blockingReferences().map(r => r.collection));
    expect(blocking).toContain('activityRecords');
    expect(blocking).toContain('activityPlans');
  });
});

describe('extractReferencedIds', () => {
  const single = { field: 'beneficiaryId', shape: 'single' as const };
  const array = { field: 'beneficiaryIds', shape: 'array' as const };

  it('단일 필드에서 ID 를 꺼낸다', () => {
    expect(extractReferencedIds(single, { beneficiaryId: 'ben-1' })).toEqual(['ben-1']);
  });

  it('배열 필드에서 ID 를 모두 꺼낸다', () => {
    expect(extractReferencedIds(array, { beneficiaryIds: ['ben-1', 'ben-2'] })).toEqual(['ben-1', 'ben-2']);
  });

  it('빈 문자열은 ID 로 보지 않는다 — 그러면 참조 없는 문서가 전부 고아로 잡힌다', () => {
    expect(extractReferencedIds(single, { beneficiaryId: '' })).toEqual([]);
    expect(extractReferencedIds(single, { beneficiaryId: '   ' })).toEqual([]);
    expect(extractReferencedIds(array, { beneficiaryIds: ['ben-1', '', '  '] })).toEqual(['ben-1']);
  });

  it('필드 자체가 없거나 문서가 없으면 빈 배열', () => {
    expect(extractReferencedIds(single, {})).toEqual([]);
    expect(extractReferencedIds(single, undefined)).toEqual([]);
    expect(extractReferencedIds(array, {})).toEqual([]);
  });

  it('타입이 오염된 값은 조용히 건너뛴다 (진단이 크래시하면 안 된다)', () => {
    expect(extractReferencedIds(single, { beneficiaryId: 42 })).toEqual([]);
    expect(extractReferencedIds(single, { beneficiaryId: null })).toEqual([]);
    expect(extractReferencedIds(array, { beneficiaryIds: 'ben-1' })).toEqual([]);
    expect(extractReferencedIds(array, { beneficiaryIds: [1, { a: 1 }, 'ben-2'] })).toEqual(['ben-2']);
  });
});

describe('extractDenormalizedName', () => {
  it('비정규화된 이름을 꺼낸다', () => {
    expect(extractDenormalizedName({ nameField: 'beneficiaryName' }, { beneficiaryName: '김철수' })).toBe('김철수');
  });

  it('앞뒤 공백은 정리한다', () => {
    expect(extractDenormalizedName({ nameField: 'beneficiaryName' }, { beneficiaryName: '  김철수 ' })).toBe('김철수');
  });

  it('이름 필드가 없는 참조는 빈 문자열 — 반별 매칭이 이 경우다', () => {
    expect(extractDenormalizedName({ nameField: undefined }, { beneficiaryName: '김철수' })).toBe('');
  });

  it('값이 없거나 문자열이 아니면 빈 문자열', () => {
    expect(extractDenormalizedName({ nameField: 'beneficiaryName' }, {})).toBe('');
    expect(extractDenormalizedName({ nameField: 'beneficiaryName' }, { beneficiaryName: 42 })).toBe('');
    expect(extractDenormalizedName({ nameField: 'beneficiaryName' }, undefined)).toBe('');
  });
});
