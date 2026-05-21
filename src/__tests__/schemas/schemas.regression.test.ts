/**
 * Zod 스키마 회귀 테스트 — AI_RULES.md 의 safeParse/.catch fallback 정책이
 * 실제로 작동하는지 표 기반으로 검증한다.
 *
 * 새 스키마를 추가하면 본 파일에 4종 케이스 (정상 / 누락 / 타입불일치 / fallback) 를 같이 추가하세요.
 */
import { describe, it, expect } from 'vitest';
import {
  BeneficiarySchema,
  userSchema,
  organizationSchema,
  ProgramSchema,
  ActivityRecordSchema,
  ActivityPlanSchema,
} from '@/schemas';

type Case<T> = {
  name: string;
  input: unknown;
  expectSuccess: boolean;
  /** parse 성공 시 fallback 이 정상 적용됐는지 확인 */
  assertParsed?: (parsed: T) => void;
};

const runTable = <T>(schema: { safeParse: (v: unknown) => { success: boolean; data?: T } }, cases: Case<T>[]) => {
  for (const c of cases) {
    it(c.name, () => {
      const result = schema.safeParse(c.input);
      expect(result.success).toBe(c.expectSuccess);
      if (result.success && c.assertParsed && result.data) {
        c.assertParsed(result.data);
      }
    });
  }
};

describe('BeneficiarySchema', () => {
  runTable(BeneficiarySchema, [
    {
      name: '정상 입력은 통과',
      input: {
        id: 'b1',
        orgId: 'o1',
        name: '홍길동',
        birthDate: '2000-01-01',
        gender: '남',
        allottedHours: 132,
        disabilityType: '지체',
        isActive: true,
        createdAt: '2026-01-01',
        updatedAt: '2026-01-01',
      },
      expectSuccess: true,
    },
    {
      name: '필수 필드 타입 불일치도 .catch fallback 으로 통과 (렌더 크래시 방지)',
      input: {
        id: 123,
        orgId: null,
        name: undefined,
        birthDate: 'bad',
        gender: 999,
        allottedHours: 'NaN',
        disabilityType: false,
        isActive: 'yes',
        createdAt: null,
        updatedAt: null,
      },
      expectSuccess: true,
      assertParsed: (b) => {
        expect(b.name).toBe('이름 없음');
        expect(b.gender).toBe('남');
        expect(b.allottedHours).toBe(132);
        expect(b.isActive).toBe(true);
      },
    },
    {
      name: 'null 전체 입력은 실패 (객체 자체 형태 위반)',
      input: null,
      expectSuccess: false,
    },
  ]);
});

describe('userSchema 존재 확인 (스키마 import 회귀)', () => {
  it('userSchema 는 safeParse 가능해야 함', () => {
    expect(typeof userSchema.safeParse).toBe('function');
  });
});

describe('organizationSchema 존재 확인', () => {
  it('organizationSchema 는 safeParse 가능해야 함', () => {
    expect(typeof organizationSchema.safeParse).toBe('function');
  });
});

describe('ProgramSchema 존재 확인', () => {
  it('ProgramSchema 는 safeParse 가능해야 함', () => {
    expect(typeof ProgramSchema.safeParse).toBe('function');
  });
});

describe('ActivityPlanSchema 존재 확인', () => {
  it('ActivityPlanSchema 는 safeParse 가능해야 함', () => {
    expect(typeof ActivityPlanSchema.safeParse).toBe('function');
  });
});

describe('ActivityRecordSchema 존재 확인', () => {
  it('ActivityRecordSchema 는 safeParse 가능해야 함', () => {
    expect(typeof ActivityRecordSchema.safeParse).toBe('function');
  });
});
