import { describe, it, expect, vi, beforeEach } from 'vitest';

/**
 * activityPlans 도메인 CRUD 의 계약 검증.
 *
 * - 모든 조회/교체 쿼리는 where('orgId','==',orgId) 로 기관 격리된다 (AGENTS_SHARED.md §4).
 * - 신규 쓰기는 orgId·createdBy·serverTimestamp 를 붙이고, 업데이트는 orgId 를 건드리지 않는다.
 * - 새 입력 경로는 이용자 단위 문서만 만든다 (ADR-0002).
 * - 깨진 문서는 Zod safeParse 폴백으로 렌더를 깨지 않는다 (AI_RULES.md).
 * monthlySync / batchReplace / monthCache 는 목으로 대체해 이 모듈이 넘기는 인자만 본다.
 */
const mockGetDocs = vi.fn();
const mockGetDocsFromCache = vi.fn();
const mockAddDoc = vi.fn();
const mockUpdateDoc = vi.fn();
const mockDeleteDoc = vi.fn();

interface FakeBatch {
  delete: ReturnType<typeof vi.fn>;
  set: ReturnType<typeof vi.fn>;
  commit: ReturnType<typeof vi.fn>;
}
const batches: FakeBatch[] = [];
let newRefSeq = 0;

vi.mock('firebase/firestore', () => ({
  collection: vi.fn((_db: unknown, name: string) => ({ col: name })),
  // doc(collectionRef) → 자동 ID 신규 ref, doc(db, col, id) → 기존 ref
  doc: vi.fn((...args: unknown[]) =>
    args.length === 1 ? { id: `new-${++newRefSeq}` } : { col: args[1], id: args[2] }
  ),
  getDocs: (...args: unknown[]) => mockGetDocs(...args),
  getDocsFromCache: (...args: unknown[]) => mockGetDocsFromCache(...args),
  addDoc: (...args: unknown[]) => mockAddDoc(...args),
  updateDoc: (...args: unknown[]) => mockUpdateDoc(...args),
  deleteDoc: (...args: unknown[]) => mockDeleteDoc(...args),
  writeBatch: vi.fn(() => {
    const b: FakeBatch = { delete: vi.fn(), set: vi.fn(), commit: vi.fn().mockResolvedValue(undefined) };
    batches.push(b);
    return b;
  }),
  query: vi.fn((...args: unknown[]) => args),
  where: vi.fn((f: string, op: string, v: unknown) => ({ f, op, v })),
  orderBy: vi.fn((f: string) => ({ orderBy: f })),
  serverTimestamp: vi.fn(() => 'ts'),
  Timestamp: class {},
}));
vi.mock('../../../lib/firebase', () => ({ db: {} }));
vi.mock('../../../lib/logger', () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));

const mockSyncMonth = vi.fn();
const mockPeekMonthCache = vi.fn();
vi.mock('../../../lib/firestore/monthlySync', () => ({
  syncMonth: (...args: unknown[]) => mockSyncMonth(...args),
  peekMonthCache: (...args: unknown[]) => mockPeekMonthCache(...args),
}));

const mockReplaceByKeyPairsBatch = vi.fn();
vi.mock('../../../lib/firestore/batchReplace', () => ({
  replaceByKeyPairsBatch: (...args: unknown[]) => mockReplaceByKeyPairsBatch(...args),
}));

const mockRemoveIds = vi.fn();
const mockRemoveIdEverywhere = vi.fn();
const mockDropMonths = vi.fn();
vi.mock('../../../lib/monthCache', () => ({
  removeIds: (...args: unknown[]) => mockRemoveIds(...args),
  removeIdEverywhere: (...args: unknown[]) => mockRemoveIdEverywhere(...args),
  dropMonths: (...args: unknown[]) => mockDropMonths(...args),
}));

import {
  getActivityPlansByMonth,
  getActivityPlansByDate,
  getActivityPlansByDateAndGroup,
  addActivityPlan,
  updateActivityPlan,
  deleteActivityPlan,
  replaceGroupActivityPlansBatch,
  uploadExcelActivityPlansBatch,
  upsertCommonSlotActivityPlansBatch,
} from '../../../lib/firestore/activityPlans';
import { ActivityPlanSchema, type ActivityPlanFormData } from '../../../types/activityPlan';
import { logger } from '../../../lib/logger';

type Row = { id: string; data: Record<string, unknown> };
const snapOf = (rows: Row[]) => ({
  docs: rows.map((r) => ({ id: r.id, ref: { id: r.id }, data: () => r.data })),
});

/** query(...) 목이 돌려준 인자 배열에서 where 제약만 뽑는다 */
const wheresOf = (q: unknown) =>
  (q as unknown[]).filter((c): c is { f: string; op: string; v: unknown } =>
    !!c && typeof c === 'object' && 'f' in c);

const form = (o: Partial<ActivityPlanFormData> = {}): ActivityPlanFormData => ({
  date: '2026-10-05',
  group: 'A반',
  timeSlot: '오전',
  program: '미술교실',
  beneficiaryId: 'ben-1',
  ...o,
});

beforeEach(() => {
  vi.clearAllMocks();
  batches.length = 0;
  newRefSeq = 0;
});

describe('getActivityPlansByMonth', () => {
  it('서버 경로는 syncMonth 에 activityPlans 컬렉션·orgId·월·스키마를 넘긴다', async () => {
    const plans = [{ id: 'p1', date: '2026-10-01' }];
    mockSyncMonth.mockResolvedValue(plans);

    const result = await getActivityPlansByMonth('org-1', '2026-10');

    expect(result).toBe(plans);
    expect(mockSyncMonth).toHaveBeenCalledWith(
      expect.objectContaining({ col: 'activityPlans', orgId: 'org-1', yearMonth: '2026-10', schema: ActivityPlanSchema })
    );
    // syncMonth 가 서버 문서를 파싱할 fromDoc 도 함께 넘긴다
    const { fromDoc } = mockSyncMonth.mock.calls[0][0] as { fromDoc: (id: string, d: Record<string, unknown>) => unknown };
    expect(fromDoc('p9', { orgId: 'org-1', date: '2026-10-02' })).toMatchObject({ id: 'p9', date: '2026-10-02' });
    expect(mockPeekMonthCache).not.toHaveBeenCalled();
    expect(mockGetDocsFromCache).not.toHaveBeenCalled();
  });

  it('fromCache 이고 월 델타 캐시가 히트하면 그대로 돌려주고 Firestore 캐시는 읽지 않는다', async () => {
    const cached = [{ id: 'c1', date: '2026-10-03' }];
    mockPeekMonthCache.mockResolvedValue(cached);

    const result = await getActivityPlansByMonth('org-1', '2026-10', { fromCache: true });

    expect(result).toBe(cached);
    expect(mockPeekMonthCache).toHaveBeenCalledWith({
      col: 'activityPlans', orgId: 'org-1', yearMonth: '2026-10', schema: ActivityPlanSchema,
    });
    expect(mockGetDocsFromCache).not.toHaveBeenCalled();
    expect(mockSyncMonth).not.toHaveBeenCalled();
  });

  it('월 캐시 미스면 SDK 캐시를 orgId·월 범위로 조회하고 서버(syncMonth)는 타지 않는다', async () => {
    mockPeekMonthCache.mockResolvedValue(null);
    mockGetDocsFromCache.mockResolvedValue(snapOf([{ id: 'd1', data: { orgId: 'org-1', date: '2026-10-07' } }]));

    const result = await getActivityPlansByMonth('org-1', '2026-10', { fromCache: true });

    const q = mockGetDocsFromCache.mock.calls[0][0] as unknown[];
    expect(q[0]).toEqual({ col: 'activityPlans' });
    expect(wheresOf(q)).toEqual([
      { f: 'orgId', op: '==', v: 'org-1' },
      { f: 'date', op: '>=', v: '2026-10-01' },
      { f: 'date', op: '<=', v: '2026-10-31' },
    ]);
    expect(q).toContainEqual({ orderBy: 'date' });
    expect(result).toEqual([expect.objectContaining({ id: 'd1', orgId: 'org-1', date: '2026-10-07' })]);
    expect(mockSyncMonth).not.toHaveBeenCalled();
  });
});

describe('getActivityPlansByDate / getActivityPlansByDateAndGroup', () => {
  it('날짜 조회는 orgId + date 로만 필터한다', async () => {
    mockGetDocs.mockResolvedValue(snapOf([]));

    await getActivityPlansByDate('org-1', '2026-10-05');

    const q = mockGetDocs.mock.calls[0][0] as unknown[];
    expect(q[0]).toEqual({ col: 'activityPlans' });
    expect(wheresOf(q)).toEqual([
      { f: 'orgId', op: '==', v: 'org-1' },
      { f: 'date', op: '==', v: '2026-10-05' },
    ]);
  });

  it('날짜+반 조회는 orgId + date + group 으로 필터한다', async () => {
    mockGetDocs.mockResolvedValue(snapOf([]));

    await getActivityPlansByDateAndGroup('org-1', '2026-10-05', 'A반');

    expect(wheresOf(mockGetDocs.mock.calls[0][0])).toEqual([
      { f: 'orgId', op: '==', v: 'org-1' },
      { f: 'date', op: '==', v: '2026-10-05' },
      { f: 'group', op: '==', v: 'A반' },
    ]);
  });

  it('문서 id 를 결과에 싣고, 타입이 깨진 필드는 스키마 폴백값으로 바꾼다', async () => {
    mockGetDocs.mockResolvedValue(snapOf([
      { id: 'ok', data: { orgId: 'org-1', date: '2026-10-05', program: '미술교실', status: 'completed' } },
      // 필드 타입이 전부 엉망이어도 throw 하지 않고 필드별 .catch 폴백으로 흡수한다
      { id: 'bad', data: { orgId: 42, date: null, program: 7, status: 'weird', createdAt: { nope: true } } },
    ]));

    const result = await getActivityPlansByDate('org-1', '2026-10-05');

    expect(result[0]).toMatchObject({ id: 'ok', program: '미술교실', status: 'completed' });
    expect(result[1]).toMatchObject({ id: 'bad', orgId: '', date: '', program: null, status: 'planned', createdAt: '' });
  });

  it('Timestamp 형태의 createdAt 은 ISO 문자열로 변환한다', async () => {
    const iso = '2026-10-05T01:02:03.000Z';
    mockGetDocs.mockResolvedValue(snapOf([
      { id: 'p1', data: { orgId: 'org-1', date: '2026-10-05', createdAt: { toDate: () => new Date(iso) } } },
    ]));

    const [plan] = await getActivityPlansByDateAndGroup('org-1', '2026-10-05', 'A반');

    expect(plan.createdAt).toBe(iso);
  });
});

describe('addActivityPlan', () => {
  it('orgId·createdBy·서버 타임스탬프를 붙여 activityPlans 에 추가하고 새 id 를 돌려준다', async () => {
    mockAddDoc.mockResolvedValue({ id: 'new-plan' });

    const id = await addActivityPlan('org-1', 'uid-1', form());

    expect(id).toBe('new-plan');
    const [colRef, payload] = mockAddDoc.mock.calls[0] as [unknown, Record<string, unknown>];
    expect(colRef).toEqual({ col: 'activityPlans' });
    expect(payload).toMatchObject({
      date: '2026-10-05', group: 'A반', program: '미술교실', beneficiaryId: 'ben-1',
      orgId: 'org-1', createdBy: 'uid-1', createdAt: 'ts', updatedAt: 'ts',
    });
  });

  it('폼 데이터에 orgId/createdBy 가 섞여 와도 인자로 받은 값이 이긴다', async () => {
    mockAddDoc.mockResolvedValue({ id: 'x' });
    // 폼 스키마는 orgId·createdBy 를 omit 하므로 strip 된 뒤 인자 값으로 채워진다 — 다른 기관으로 쓰기 불가
    const spoofed = { ...form(), orgId: 'other-org', createdBy: 'attacker' } as ActivityPlanFormData;

    await addActivityPlan('org-1', 'uid-1', spoofed);

    expect(mockAddDoc.mock.calls[0][1]).toMatchObject({ orgId: 'org-1', createdBy: 'uid-1' });
  });

  it('addDoc 이 실패하면 에러를 그대로 전파한다', async () => {
    mockAddDoc.mockRejectedValue(new Error('permission-denied'));

    await expect(addActivityPlan('org-1', 'uid-1', form())).rejects.toThrow('permission-denied');
  });
});

describe('updateActivityPlan', () => {
  it('넘긴 필드와 updatedAt 만 쓰고 다른 필드·orgId 는 건드리지 않는다', async () => {
    await updateActivityPlan('p1', { program: '음악교실' });

    const [ref, payload] = mockUpdateDoc.mock.calls[0] as [unknown, Record<string, unknown>];
    expect(ref).toEqual({ col: 'activityPlans', id: 'p1' });
    // partial 파싱이 빠진 필드를 null 로 채우면 기존 값이 지워진다 — 정확히 이 두 키여야 한다
    expect(payload).toEqual({ program: '음악교실', updatedAt: 'ts' });
  });

  it('orgId 를 끼워 넣어도 업데이트 페이로드에서 제거된다', async () => {
    await updateActivityPlan('p1', { note: '메모', orgId: 'other-org' } as Partial<ActivityPlanFormData>);

    expect(mockUpdateDoc.mock.calls[0][1]).toEqual({ note: '메모', updatedAt: 'ts' });
  });
});

describe('deleteActivityPlan', () => {
  it('문서를 삭제한 뒤 모든 캐시 월에서 그 id 를 제거한다', async () => {
    await deleteActivityPlan('p1');

    expect(mockDeleteDoc).toHaveBeenCalledWith({ col: 'activityPlans', id: 'p1' });
    expect(mockRemoveIdEverywhere).toHaveBeenCalledWith('activityPlans', 'p1');
    expect(mockDeleteDoc.mock.invocationCallOrder[0]).toBeLessThan(mockRemoveIdEverywhere.mock.invocationCallOrder[0]);
  });

  it('삭제가 실패하면 캐시를 건드리지 않고 에러를 전파한다', async () => {
    mockDeleteDoc.mockRejectedValue(new Error('permission-denied'));

    await expect(deleteActivityPlan('p1')).rejects.toThrow('permission-denied');
    expect(mockRemoveIdEverywhere).not.toHaveBeenCalled();
  });
});

describe('replaceGroupActivityPlansBatch', () => {
  it('같은 기관·날짜·반의 기존 계획을 지우고 새 계획을 한 배치로 쓴다', async () => {
    mockGetDocs.mockResolvedValue(snapOf([
      { id: 'old-1', data: {} },
      { id: 'old-2', data: {} },
    ]));

    await replaceGroupActivityPlansBatch(
      'org-1', '2026-10-05', 'A반',
      [form({ program: '미술' }), form({ program: '음악', timeSlot: '오후' })],
      'uid-1'
    );

    expect(wheresOf(mockGetDocs.mock.calls[0][0])).toEqual([
      { f: 'orgId', op: '==', v: 'org-1' },
      { f: 'date', op: '==', v: '2026-10-05' },
      { f: 'group', op: '==', v: 'A반' },
    ]);
    expect(batches).toHaveLength(1);
    const [b] = batches;
    expect(b.delete.mock.calls.map((c) => c[0])).toEqual([{ id: 'old-1' }, { id: 'old-2' }]);
    expect(b.set).toHaveBeenCalledTimes(2);
    expect(b.set.mock.calls[0][1]).toMatchObject({ program: '미술', orgId: 'org-1', createdBy: 'uid-1', createdAt: 'ts', updatedAt: 'ts' });
    expect(b.set.mock.calls[1][1]).toMatchObject({ program: '음악', timeSlot: '오후', orgId: 'org-1' });
    expect(b.commit).toHaveBeenCalledTimes(1);
    // 커밋 후 그 월 캐시에서 삭제분만 제거
    expect(mockRemoveIds).toHaveBeenCalledWith('activityPlans', 'org-1', '2026-10', ['old-1', 'old-2']);
  });

  it('커밋이 실패하면 캐시를 건드리지 않고 에러를 전파한다', async () => {
    mockGetDocs.mockResolvedValue(snapOf([{ id: 'old-1', data: {} }]));
    const { writeBatch } = await import('firebase/firestore');
    vi.mocked(writeBatch).mockImplementationOnce(() => {
      const b: FakeBatch = { delete: vi.fn(), set: vi.fn(), commit: vi.fn().mockRejectedValue(new Error('boom')) };
      batches.push(b);
      return b as unknown as ReturnType<typeof writeBatch>;
    });

    await expect(replaceGroupActivityPlansBatch('org-1', '2026-10-05', 'A반', [form()], 'uid-1')).rejects.toThrow('boom');
    expect(mockRemoveIds).not.toHaveBeenCalled();
  });
});

describe('uploadExcelActivityPlansBatch', () => {
  type ReplaceOpts = {
    keyFields: [string, string];
    keyOf: (p: ActivityPlanFormData) => [string, string] | null;
    buildDoc: (p: ActivityPlanFormData) => Record<string, unknown> | null;
  };
  const replaceCall = () =>
    mockReplaceByKeyPairsBatch.mock.calls[0] as [string, string, ActivityPlanFormData[], ReplaceOpts];

  it('activityPlans·orgId 로 (날짜, 반) 키 교체를 위임한다', async () => {
    const plans = [form()];

    await uploadExcelActivityPlansBatch('org-1', 'uid-1', plans);

    const [col, orgId, items, opts] = replaceCall();
    expect(col).toBe('activityPlans');
    expect(orgId).toBe('org-1');
    expect(items).toBe(plans);
    expect(opts.keyFields).toEqual(['date', 'group']);
  });

  it('keyOf 는 날짜·반이 모두 있을 때만 교체 키를 만든다 (없으면 기존 문서 유지)', async () => {
    await uploadExcelActivityPlansBatch('org-1', 'uid-1', [form()]);
    const { keyOf } = replaceCall()[3];

    expect(keyOf(form())).toEqual(['2026-10-05', 'A반']);
    expect(keyOf(form({ group: null }))).toBeNull();
    expect(keyOf(form({ date: '' }))).toBeNull();
  });

  it('buildDoc 은 orgId·createdBy·타임스탬프를 붙이고 엑셀 전용 dailyPlanTemplateLabel 은 저장하지 않는다', async () => {
    await uploadExcelActivityPlansBatch('org-1', 'uid-1', [form()]);
    const { buildDoc } = replaceCall()[3];

    const built = buildDoc(form({ dailyPlanTemplateLabel: '기본형' }));

    expect(built).toMatchObject({
      date: '2026-10-05', group: 'A반', beneficiaryId: 'ben-1',
      orgId: 'org-1', createdBy: 'uid-1', createdAt: 'ts', updatedAt: 'ts',
    });
    expect(built).not.toHaveProperty('dailyPlanTemplateLabel');
  });

  it('beneficiaryId 가 없는 행은 저장하지 않는다 — 반 공통 문서를 만들지 않음 (ADR-0002)', async () => {
    await uploadExcelActivityPlansBatch('org-1', 'uid-1', [form()]);
    const { buildDoc } = replaceCall()[3];

    expect(buildDoc(form({ beneficiaryId: null }))).toBeNull();
    expect(logger.warn).toHaveBeenCalledTimes(1);
  });

  it('업로드에 포함된 월(유효한 YYYY-MM 만, 중복 제거)의 캐시를 통째로 폐기한다', async () => {
    await uploadExcelActivityPlansBatch('org-1', 'uid-1', [
      form({ date: '2026-10-05' }),
      form({ date: '2026-10-20' }),
      form({ date: '2026-11-01' }),
      form({ date: '' }),
    ]);

    expect(mockDropMonths).toHaveBeenCalledWith('activityPlans', 'org-1', ['2026-10', '2026-11']);
    expect(mockReplaceByKeyPairsBatch.mock.invocationCallOrder[0]).toBeLessThan(mockDropMonths.mock.invocationCallOrder[0]);
  });

  it('교체 배치가 실패해도 캐시를 폐기하고(앞 배치는 이미 반영됐을 수 있다) 에러를 전파한다', async () => {
    mockReplaceByKeyPairsBatch.mockRejectedValueOnce(new Error('commit failed'));

    await expect(uploadExcelActivityPlansBatch('org-1', 'uid-1', [form()])).rejects.toThrow('commit failed');
    expect(mockDropMonths).toHaveBeenCalledTimes(1);
  });

  it('실패 후 캐시 폐기마저 실패해도 원래 오류를 전파한다', async () => {
    mockReplaceByKeyPairsBatch.mockRejectedValueOnce(new Error('commit failed'));
    mockDropMonths.mockRejectedValueOnce(new Error('idb failed'));

    await expect(uploadExcelActivityPlansBatch('org-1', 'uid-1', [form()])).rejects.toThrow('commit failed');
  });
});

describe('upsertCommonSlotActivityPlansBatch', () => {
  const matchings = [
    { group: 'A반', beneficiaryId: 'ben-1' },
    { group: 'B반', beneficiaryId: 'ben-2' },
  ];

  it('시간대가 비어 있으면 아무것도 읽거나 쓰지 않는다', async () => {
    await upsertCommonSlotActivityPlansBatch('org-1', '2026-10-05', [], '미술', 'uid-1', matchings);

    expect(mockGetDocs).not.toHaveBeenCalled();
    expect(batches).toHaveLength(0);
    expect(mockRemoveIds).not.toHaveBeenCalled();
  });

  it('기관·날짜로 조회해 선택 시간대 × 대상 이용자 문서만 지운다', async () => {
    mockGetDocs.mockResolvedValue(snapOf([
      { id: 'hit', data: { timeSlot: '오전', beneficiaryId: 'ben-1' } },
      { id: 'other-slot', data: { timeSlot: '오후', beneficiaryId: 'ben-1' } },
      { id: 'other-ben', data: { timeSlot: '오전', beneficiaryId: 'ben-9' } },
      { id: 'no-ben', data: { timeSlot: '오전' } }, // 레거시 반 공통 문서는 대상 아님
    ]));

    await upsertCommonSlotActivityPlansBatch('org-1', '2026-10-05', ['오전'], '미술', 'uid-1', matchings);

    expect(wheresOf(mockGetDocs.mock.calls[0][0])).toEqual([
      { f: 'orgId', op: '==', v: 'org-1' },
      { f: 'date', op: '==', v: '2026-10-05' },
    ]);
    expect(batches[0].delete.mock.calls.map((c) => c[0])).toEqual([{ id: 'hit' }]);
    expect(mockRemoveIds).toHaveBeenCalledWith('activityPlans', 'org-1', '2026-10', ['hit']);
  });

  it('이용자 × 시간대마다 이용자 단위 문서를 만들고 분류는 값이 있을 때만 싣는다', async () => {
    mockGetDocs.mockResolvedValue(snapOf([]));

    await upsertCommonSlotActivityPlansBatch(
      'org-1', '2026-10-05', ['오전', '오후'], '미술', 'uid-1', matchings,
      { programMainCategory: '여가', programMidCategory: null }
    );

    const sets = batches[0].set.mock.calls.map((c) => c[1] as Record<string, unknown>);
    expect(sets).toHaveLength(4);
    expect(sets.map((s) => [s.beneficiaryId, s.group, s.timeSlot])).toEqual([
      ['ben-1', 'A반', '오전'], ['ben-1', 'A반', '오후'],
      ['ben-2', 'B반', '오전'], ['ben-2', 'B반', '오후'],
    ]);
    expect(sets[0]).toEqual({
      orgId: 'org-1', date: '2026-10-05', group: 'A반', timeSlot: '오전', program: '미술',
      programMainCategory: '여가', beneficiaryId: 'ben-1',
      createdBy: 'uid-1', createdAt: 'ts', updatedAt: 'ts',
    });
    // null 인 중분류는 키 자체를 싣지 않는다
    expect(sets.every((s) => !('programMidCategory' in s))).toBe(true);
    expect(batches[0].commit).toHaveBeenCalledTimes(1);
  });

  it('분류 인자가 없으면 분류 필드를 싣지 않는다', async () => {
    mockGetDocs.mockResolvedValue(snapOf([]));

    await upsertCommonSlotActivityPlansBatch('org-1', '2026-10-05', ['오전'], '미술', 'uid-1', [matchings[0]]);

    const payload = batches[0].set.mock.calls[0][1] as Record<string, unknown>;
    expect(payload).not.toHaveProperty('programMainCategory');
    expect(payload).not.toHaveProperty('programMidCategory');
  });

  it('작업이 450건을 넘으면 배치를 나눠 커밋한다 (Firestore 500 상한 회피)', async () => {
    mockGetDocs.mockResolvedValue(snapOf([]));
    const many = Array.from({ length: 451 }, (_, i) => ({ group: 'A반', beneficiaryId: `ben-${i}` }));

    await upsertCommonSlotActivityPlansBatch('org-1', '2026-10-05', ['오전'], '미술', 'uid-1', many);

    expect(batches).toHaveLength(2);
    expect(batches[0].set).toHaveBeenCalledTimes(450);
    expect(batches[1].set).toHaveBeenCalledTimes(1);
    expect(batches.every((b) => b.commit.mock.calls.length === 1)).toBe(true);
  });

  // 300명 × 기존 문서 1건 → (삭제 1 + 생성 1) × 300 = 600건 → 배치 2개
  const replaceAll = () => {
    const many = Array.from({ length: 300 }, (_, i) => ({ group: 'A반', beneficiaryId: `ben-${i}` }));
    mockGetDocs.mockResolvedValue(snapOf(many.map((m, i) => ({ id: `old-${i}`, data: { timeSlot: '오전', beneficiaryId: m.beneficiaryId } }))));
    return many;
  };
  const deletedIdsOf = (b: FakeBatch) => b.delete.mock.calls.map((c) => (c[0] as { id: string }).id);
  const setBensOf = (b: FakeBatch) => b.set.mock.calls.map((c) => (c[1] as { beneficiaryId: string }).beneficiaryId);

  // 회귀: 삭제를 전부 앞에 몰아 450건씩 잘라, 한 이용자의 삭제와 생성이 다른 배치로 갈라졌다
  it('배치를 나눠도 이용자 × 시간대의 삭제와 생성은 같은 배치에 들어간다', async () => {
    const many = replaceAll();

    await upsertCommonSlotActivityPlansBatch('org-1', '2026-10-05', ['오전'], '미술', 'uid-1', many);

    expect(batches).toHaveLength(2);
    for (const b of batches) {
      const deletedBens = deletedIdsOf(b).map((id) => `ben-${id.slice('old-'.length)}`).sort();
      expect(deletedBens).toEqual(setBensOf(b).sort());
      expect(b.delete.mock.calls.length + b.set.mock.calls.length).toBeLessThanOrEqual(450);
    }
    expect(mockRemoveIds).toHaveBeenCalledWith('activityPlans', 'org-1', '2026-10', expect.arrayContaining(['old-0', 'old-299']));
  });

  // 회귀: 뒤 배치가 실패하면 삭제만 반영돼 계획이 사라졌다 — 이제는 각 칸이 옛 계획이거나 새 계획이다
  it('뒤 배치 커밋이 실패하면 오류를 전파하고, 커밋된 앞 배치의 삭제분만 캐시에서 지운다', async () => {
    const many = replaceAll();
    const boom = new Error('commit failed');
    const { writeBatch } = await import('firebase/firestore');
    const fakeBatch = (commit: ReturnType<typeof vi.fn>) => () => {
      const b: FakeBatch = { delete: vi.fn(), set: vi.fn(), commit };
      batches.push(b);
      return b as unknown as ReturnType<typeof writeBatch>;
    };
    vi.mocked(writeBatch)
      .mockImplementationOnce(fakeBatch(vi.fn().mockResolvedValue(undefined)))
      .mockImplementationOnce(fakeBatch(vi.fn().mockRejectedValue(boom)));

    await expect(
      upsertCommonSlotActivityPlansBatch('org-1', '2026-10-05', ['오전'], '미술', 'uid-1', many)
    ).rejects.toBe(boom);

    expect(mockRemoveIds).toHaveBeenCalledTimes(1);
    expect([...mockRemoveIds.mock.calls[0][3]].sort()).toEqual(deletedIdsOf(batches[0]).sort());
    // 앞 배치에서 지워진 이용자는 같은 배치에서 새 계획이 생겼다
    expect(setBensOf(batches[0]).length).toBe(deletedIdsOf(batches[0]).length);
  });
});
