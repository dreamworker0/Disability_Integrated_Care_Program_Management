/**
 * createDocParser — Firestore 문서 → 도메인 객체 파서 (AI_RULES Rule 1)
 *
 * 고정하는 동작:
 * - 정상 문서는 그대로 통과하고, id 는 문서 데이터가 아니라 문서 ID(인자)를 따른다.
 * - 필드 하나가 손상돼도 그 필드만 `.catch` 폴백으로 바뀌고 나머지 값은 보존된다.
 * - 스키마 검증 자체가 실패하면 예외 대신 로그를 남기고 폴백 객체를 돌려준다.
 * - 실제 CRUD 모듈이 파서에 넘기는 모든 스키마가 위 폴백 계약(`schema.parse({ id })` 성공)을 지킨다.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { z } from 'zod';

const mockLoggerError = vi.fn();
vi.mock('../../../lib/logger', () => ({
  logger: {
    error: (...args: unknown[]) => mockLoggerError(...args),
    warn: vi.fn(),
    info: vi.fn(),
  },
}));
// preRegistered.ts 가 스키마와 함께 firestore 인스턴스를 import 한다 — 초기화 없이 빈 객체로 대체.
vi.mock('../../../lib/firebase', () => ({ db: {} }));

import { createDocParser } from '../../../lib/firestore/parseDoc';
import { ActivityPlanSchema } from '../../../types/activityPlan';
import { ActivityRecordSchema } from '../../../types/activityRecord';
import { BeneficiarySchema } from '../../../types/beneficiary';
import { BeneficiaryMonthlyActivitySchema } from '../../../types/beneficiaryMonthlyActivity';
import { GroupSchema } from '../../../types/group';
import { paymentSchema } from '../../../schemas/payment';
import { PreRegisteredSchema } from '../../../lib/firestore/preRegistered';
import { ProgramSchema } from '../../../types/program';
import { VoucherPaymentSchema } from '../../../types/voucherPayment';

/** 필드별 .catch 폴백을 갖춘 테스트용 스키마 (실제 도메인 스키마와 같은 작성 방식) */
const SafeSchema = z.object({
  id: z.string().catch(''),
  name: z.string().catch('이름 없음'),
  count: z.number().catch(0),
  tags: z.array(z.string()).catch([]),
});

/** 폴백이 없는 필드를 가진 스키마 — safeParse 실패 경로를 만들기 위해서만 쓴다 */
const StrictFieldSchema = z.object({
  id: z.string().catch(''),
  name: z.string().catch('이름 없음'),
  // 폴백 없이 optional — 손상 값이면 safeParse 가 실패하지만 { id } 만으로는 통과한다
  memo: z.string().optional(),
});

describe('createDocParser', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('정상 문서는 그대로 통과시키고 로그를 남기지 않는다', () => {
    const fromDoc = createDocParser(SafeSchema, 'Safe');
    const parsed = fromDoc('doc-1', { name: '홍길동', count: 3, tags: ['a'] });

    expect(parsed).toEqual({ id: 'doc-1', name: '홍길동', count: 3, tags: ['a'] });
    expect(mockLoggerError).not.toHaveBeenCalled();
  });

  it('문서 데이터의 id 필드보다 문서 ID(인자)를 우선한다', () => {
    const fromDoc = createDocParser(SafeSchema, 'Safe');
    const parsed = fromDoc('real-id', { id: 'stale-id', name: '홍길동' });

    expect(parsed.id).toBe('real-id');
  });

  it('손상된 필드만 .catch 폴백으로 바꾸고 나머지 값은 보존한다', () => {
    const fromDoc = createDocParser(SafeSchema, 'Safe');
    const parsed = fromDoc('doc-1', { name: '홍길동', count: 'NaN', tags: { 0: 'x' } });

    expect(parsed).toEqual({ id: 'doc-1', name: '홍길동', count: 0, tags: [] });
    expect(mockLoggerError).not.toHaveBeenCalled();
  });

  it('필드가 통째로 빠진 문서도 폴백 기본값으로 채운다', () => {
    const fromDoc = createDocParser(SafeSchema, 'Safe');

    expect(fromDoc('doc-1', {})).toEqual({ id: 'doc-1', name: '이름 없음', count: 0, tags: [] });
  });

  it('직렬화할 수 없는 값(BigInt·순환 참조)이 섞여도 예외 없이 폴백한다', () => {
    const fromDoc = createDocParser(SafeSchema, 'Safe');
    const circular: Record<string, unknown> = {};
    circular.self = circular;

    const parsed = fromDoc('doc-1', { name: circular, count: BigInt(9007199254740991) });

    expect(parsed).toEqual({ id: 'doc-1', name: '이름 없음', count: 0, tags: [] });
  });

  it('검증이 실패하면 예외 대신 라벨·ID 로 로그를 남기고 { id } 폴백 객체를 반환한다', () => {
    const fromDoc = createDocParser(StrictFieldSchema, 'Strict');

    const parsed = fromDoc('doc-9', { name: '홍길동', memo: 42 });

    // 손상 문서의 다른 필드(name)도 버리고 스키마 기본값으로 되돌린다 — 부분 신뢰하지 않는다
    expect(parsed).toEqual({ id: 'doc-9', name: '이름 없음' });
    expect(mockLoggerError).toHaveBeenCalledTimes(1);
    expect(mockLoggerError.mock.calls[0][0]).toBe('[Zod Validation Error] Strict ID: doc-9');
  });
});

/**
 * 실제 파서들의 폴백 계약 — createDocParser 는 검증 실패 시 `schema.parse({ id })` 를 부르므로,
 * 그 호출이 던지면 "렌더 크래시 방지"용 파서가 오히려 목록 전체를 깨뜨린다.
 * 새 CRUD 모듈이 createDocParser 를 쓰면 여기에 스키마를 추가한다.
 */
const PARSER_SCHEMAS: [label: string, schema: z.ZodType][] = [
  ['ActivityPlan', ActivityPlanSchema],
  ['ActivityRecord', ActivityRecordSchema],
  ['Beneficiary', BeneficiarySchema],
  ['BeneficiaryMonthlyActivity', BeneficiaryMonthlyActivitySchema],
  ['Group', GroupSchema],
  ['Payment', paymentSchema],
  ['PreRegistered', PreRegisteredSchema],
  ['Program', ProgramSchema],
  ['VoucherPayment', VoucherPaymentSchema],
];

/** 스키마의 모든 최상위 필드를 엉뚱한 타입으로 채운 손상 문서 */
function garbageFor(schema: z.ZodType): Record<string, unknown> {
  const keys = schema instanceof z.ZodObject ? Object.keys(schema.shape) : ['name', 'date', 'status'];
  const weird: unknown[] = [null, 12345, { nested: NaN }, ['x'], true, 'not-a-date'];
  return Object.fromEntries(keys.map((k, i) => [k, weird[i % weird.length]]));
}

describe('실제 CRUD 파서 스키마의 폴백 계약', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it.each(PARSER_SCHEMAS)('%s: { id } 만으로도 파싱된다 (폴백 경로가 던지지 않는다)', (_label, schema) => {
    expect(schema.safeParse({ id: 'only-id' }).success).toBe(true);
  });

  it.each(PARSER_SCHEMAS)('%s: 모든 필드가 손상돼도 파서가 던지지 않고 문서 ID 를 보존한다', (label, schema) => {
    const fromDoc = createDocParser(schema, label);

    const parsed = fromDoc('doc-x', garbageFor(schema)) as { id?: unknown };

    expect(parsed.id).toBe('doc-x');
  });
});
