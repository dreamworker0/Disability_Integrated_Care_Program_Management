import { describe, it, expect, vi, beforeEach } from 'vitest';

/**
 * 월별 반 매칭(classMatchings) 도메인 함수의 계약 검증.
 *
 * classMatchings 는 기관 격리 필드가 `orgId` 가 아니라 **`organizationId`** 인 소수 컬렉션이다
 * (CLAUDE.md "Multi-tenant data isolation"). staffIds 가 직원이 볼 이용자를 정하므로
 * 다른 기관 문서가 섞이거나 다른 기관 ID 로 저장되면 곧바로 노출 범위가 틀어진다.
 */
const mockGetDocs = vi.fn();
const mockDeleteDoc = vi.fn().mockResolvedValue(undefined);
const mockBatchSet = vi.fn();
const mockBatchCommit = vi.fn().mockResolvedValue(undefined);
const mockTxUpdate = vi.fn();
const mockTxDelete = vi.fn();
const mockTxSet = vi.fn();
const mockRunTransaction = vi.fn(
  async (_db: unknown, fn: (tx: unknown) => Promise<void>) =>
    fn({ update: mockTxUpdate, delete: mockTxDelete, set: mockTxSet })
);
let autoIdSeq = 0;

vi.mock('firebase/firestore', () => ({
  collection: vi.fn((_db: unknown, name: string) => ({ collection: name })),
  // doc(collectionRef) → 자동 ID, doc(db, col, id) → 경로 지정
  doc: vi.fn((...args: unknown[]) =>
    args.length === 1
      ? { id: `auto-${++autoIdSeq}` }
      : { col: args[1], id: args[2] }
  ),
  getDocs: (...args: unknown[]) => mockGetDocs(...args),
  deleteDoc: (...args: unknown[]) => mockDeleteDoc(...args),
  runTransaction: (db: unknown, fn: (tx: unknown) => Promise<void>) => mockRunTransaction(db, fn),
  writeBatch: vi.fn(() => ({ set: mockBatchSet, commit: mockBatchCommit })),
  query: vi.fn((...args: unknown[]) => args),
  where: vi.fn((f: string, op: string, v: unknown) => ({ f, op, v })),
  serverTimestamp: vi.fn(() => 'server-ts'),
  Timestamp: class {},
}));
vi.mock('../../../lib/firebase', () => ({ db: {} }));
vi.mock('../../../lib/logger', () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));
vi.mock('../../../lib/sentry', () => ({ captureError: vi.fn() }));

import { query, where } from 'firebase/firestore';
import {
  isEmptyNewMatching,
  getClassMatchings,
  saveClassMatchings,
  saveClassMatchingsAndGroups,
  deleteClassMatching,
} from '../../../lib/firestore/classMatchings';
import { localCache } from '../../../lib/localCache';
import { ClassMatchingSchema, type ClassMatching } from '../../../types/classMatching';

const match = (overrides: Partial<ClassMatching> = {}): ClassMatching => ({
  id: 'temp-123-b1-abc',
  organizationId: 'org1',
  yearMonth: '2026-08',
  group: '',
  beneficiaryId: 'b1',
  staffId: '',
  ...overrides,
});

const snapOf = (rows: { id: string; data: Record<string, unknown> }[]) => ({
  docs: rows.map((r) => ({ id: r.id, data: () => r.data })),
});

beforeEach(() => {
  vi.clearAllMocks();
  localCache.clear();
  autoIdSeq = 0;
  mockBatchCommit.mockResolvedValue(undefined);
  mockDeleteDoc.mockResolvedValue(undefined);
});

describe('isEmptyNewMatching — 껍데기 매칭 판별', () => {
  it('반별 매칭 화면이 미배정 이용자에게 만들어 두는 임시 항목은 저장 대상이 아니다', () => {
    expect(isEmptyNewMatching(match())).toBe(true);
    // handleSaveAll 은 temp- ID 를 빈 문자열로 바꿔 넘긴다 — 그 형태도 신규로 본다.
    expect(isEmptyNewMatching(match({ id: '' }))).toBe(true);
  });

  it('내용이 하나라도 있으면 신규여도 저장한다', () => {
    expect(isEmptyNewMatching(match({ group: 'A반' }))).toBe(false);
    expect(isEmptyNewMatching(match({ staffId: 's1' }))).toBe(false);
    expect(isEmptyNewMatching(match({ staffIds: ['s1'] }))).toBe(false);
    expect(isEmptyNewMatching(match({ staffNameOverride: '홍퇴사' }))).toBe(false);
    expect(isEmptyNewMatching(match({ reasonForReducedHours: '병원 진료' }))).toBe(false);
  });

  it('공백만 든 문자열은 내용으로 보지 않는다', () => {
    expect(isEmptyNewMatching(match({ staffNameOverride: '   ' }))).toBe(true);
    expect(isEmptyNewMatching(match({ reasonForReducedHours: '  ' }))).toBe(true);
  });

  // 이 구분이 없으면 "반에서 빼기"가 저장되지 않는다 — 기존 문서는 비어도 기록해야
  // 미배정 처리가 서버에 반영된다.
  it('이미 존재하는 문서는 비어 있어도 저장 대상이다 (미배정 처리 반영)', () => {
    expect(isEmptyNewMatching(match({ id: 'real-doc-id' }))).toBe(false);
    expect(isEmptyNewMatching(match({ id: 'real-doc-id', group: '', staffId: '' }))).toBe(false);
  });

  it('staffIds 가 빈 배열이면 내용 없음으로 본다', () => {
    expect(isEmptyNewMatching(match({ staffIds: [] }))).toBe(true);
  });
});

describe('getClassMatchings — 기관·월 범위 조회', () => {
  it('organizationId(orgId 아님)와 yearMonth 로 동시에 필터한다', async () => {
    mockGetDocs.mockResolvedValue(snapOf([]));

    await getClassMatchings('org1', '2026-08');

    expect(where).toHaveBeenCalledWith('organizationId', '==', 'org1');
    expect(where).toHaveBeenCalledWith('yearMonth', '==', '2026-08');
    expect(where).not.toHaveBeenCalledWith('orgId', expect.anything(), expect.anything());
    expect(where).toHaveBeenCalledTimes(2);
    // 두 조건이 같은 쿼리에 들어간다 (한쪽만 걸린 쿼리가 실행되지 않는다)
    const queryArgs = vi.mocked(query).mock.calls[0];
    expect(queryArgs[0]).toEqual({ collection: 'classMatchings' });
    expect(queryArgs.slice(1)).toEqual([
      { f: 'organizationId', op: '==', v: 'org1' },
      { f: 'yearMonth', op: '==', v: '2026-08' },
    ]);
    expect(mockGetDocs).toHaveBeenCalledWith(queryArgs);
  });

  it('문서 ID 를 id 로 붙여 스키마대로 돌려준다', async () => {
    mockGetDocs.mockResolvedValue(
      snapOf([
        {
          id: 'm1',
          data: {
            organizationId: 'org1', yearMonth: '2026-08', group: 'A반',
            beneficiaryId: 'b1', staffId: 's1', staffIds: ['s1', 's2'],
          },
        },
      ])
    );

    const result = await getClassMatchings('org1', '2026-08');

    expect(result).toEqual([
      {
        id: 'm1', organizationId: 'org1', yearMonth: '2026-08', group: 'A반',
        beneficiaryId: 'b1', staffId: 's1', staffIds: ['s1', 's2'],
      },
    ]);
  });

  it('오염된 문서도 크래시 없이 빈 값으로 폴백한다 (safeParse + .catch)', async () => {
    mockGetDocs.mockResolvedValue(
      snapOf([
        {
          id: 'bad',
          data: {
            organizationId: 'org1', yearMonth: 202608, group: null,
            beneficiaryId: { x: 1 }, staffIds: 's1', staffNameOverride: 42,
          },
        },
        { id: 'empty', data: {} },
      ])
    );

    const result = await getClassMatchings('org1', '2026-08');

    expect(result).toHaveLength(2);
    expect(result[0]).toMatchObject({
      id: 'bad', organizationId: 'org1', yearMonth: '', group: '', beneficiaryId: '', staffId: '',
    });
    expect(result[0].staffIds).toBeUndefined();
    expect(result[0].staffNameOverride).toBeUndefined();
    expect(result[1]).toMatchObject({
      id: 'empty', organizationId: '', yearMonth: '', group: '', beneficiaryId: '', staffId: '',
    });
  });

  it('같은 기관·월은 캐시해 다시 읽지 않고, 다른 월·다른 기관은 따로 조회한다', async () => {
    mockGetDocs.mockResolvedValue(snapOf([]));

    await getClassMatchings('org1', '2026-08');
    await getClassMatchings('org1', '2026-08');
    expect(mockGetDocs).toHaveBeenCalledTimes(1);

    // 반별 매칭 화면은 이번 달·지난달을 함께 읽는다 — 캐시 키가 섞이면 지난달 배정이 이번 달로 보인다
    await getClassMatchings('org1', '2026-07');
    await getClassMatchings('org2', '2026-08');
    expect(mockGetDocs).toHaveBeenCalledTimes(3);
  });

  it('조회 실패는 삼키지 않고 호출자에게 전파하며, 실패 결과를 캐시하지 않는다', async () => {
    mockGetDocs.mockRejectedValueOnce(new Error('permission-denied'));
    await expect(getClassMatchings('org1', '2026-08')).rejects.toThrow('permission-denied');

    mockGetDocs.mockResolvedValueOnce(snapOf([{ id: 'm1', data: { organizationId: 'org1' } }]));
    const result = await getClassMatchings('org1', '2026-08');
    expect(result.map((m) => m.id)).toEqual(['m1']);
  });
});

describe('saveClassMatchings — 일괄 upsert (퇴사자 재배정 경로)', () => {
  it('organizationId 는 페이로드가 아니라 함수 인자로 강제한다 (교차 기관 오염 방지)', async () => {
    await saveClassMatchings('org1', [
      match({ id: 'm1', organizationId: 'org-evil', group: 'A반', staffIds: ['s2'], staffId: 's2' }),
    ]);

    expect(mockBatchSet).toHaveBeenCalledTimes(1);
    const [ref, payload] = mockBatchSet.mock.calls[0];
    expect(ref).toEqual({ col: 'classMatchings', id: 'm1' });
    expect(payload).toMatchObject({
      id: 'm1', organizationId: 'org1', group: 'A반', staffIds: ['s2'], staffId: 's2',
    });
    expect(mockBatchCommit).toHaveBeenCalledTimes(1);
  });

  it('ID 가 없는 항목은 자동 ID 를 발급해 그 ID 로 저장한다', async () => {
    await saveClassMatchings('org1', [match({ id: '', group: 'B반' })]);

    const [ref, payload] = mockBatchSet.mock.calls[0];
    expect(ref).toEqual({ col: 'classMatchings', id: 'auto-1' });
    expect(payload.id).toBe('auto-1');
  });

  it('여러 항목을 한 배치로 묶어 한 번만 커밋한다', async () => {
    await saveClassMatchings('org1', [
      match({ id: 'm1', group: 'A반' }),
      match({ id: 'm2', group: 'B반' }),
    ]);

    expect(mockBatchSet).toHaveBeenCalledTimes(2);
    expect(mockBatchCommit).toHaveBeenCalledTimes(1);
  });

  it('저장 후 해당 기관의 매칭 캐시만 비워 다음 조회가 서버를 다시 읽는다', async () => {
    mockGetDocs.mockResolvedValue(snapOf([]));
    await getClassMatchings('org1', '2026-08');
    await getClassMatchings('org2', '2026-08');
    expect(mockGetDocs).toHaveBeenCalledTimes(2);

    await saveClassMatchings('org1', [match({ id: 'm1', group: 'A반' })]);

    await getClassMatchings('org1', '2026-08');
    expect(mockGetDocs).toHaveBeenCalledTimes(3);
    // 다른 기관 캐시는 건드리지 않는다
    await getClassMatchings('org2', '2026-08');
    expect(mockGetDocs).toHaveBeenCalledTimes(3);
  });

  it('커밋이 실패하면 에러를 전파하고 캐시를 비우지 않는다', async () => {
    mockGetDocs.mockResolvedValue(snapOf([]));
    await getClassMatchings('org1', '2026-08');
    mockBatchCommit.mockRejectedValueOnce(new Error('commit failed'));

    await expect(
      saveClassMatchings('org1', [match({ id: 'm1', group: 'A반' })])
    ).rejects.toThrow('commit failed');

    await getClassMatchings('org1', '2026-08');
    expect(mockGetDocs).toHaveBeenCalledTimes(1);
  });
});

// 회귀: 저장된 선택 필드가 오염돼 있으면 스키마의 .optional().catch(undefined) 가 키는 남기고 값만
// undefined 로 만든다. 그 매칭을 그대로 다시 저장하면 Firestore 가 undefined 값을 거부해 배치 전체가 실패했다.
describe('오염된 선택 필드가 있는 매칭 재저장', () => {
  const corrupted = () => ClassMatchingSchema.parse({
    id: 'm1', organizationId: 'org1', yearMonth: '2026-08', group: 'A반', beneficiaryId: 'b1', staffId: 's1',
    staffNameOverride: 123, reasonForReducedHours: { bad: true }, authorName: [], createdAt: 7,
  });
  const undefinedKeysOf = (payload: Record<string, unknown>) =>
    Object.entries(payload).filter(([, v]) => v === undefined).map(([k]) => k);

  it('전제: 파싱 결과에 값이 undefined 인 키가 남는다', () => {
    expect(undefinedKeysOf(corrupted())).toEqual(
      expect.arrayContaining(['staffNameOverride', 'reasonForReducedHours', 'authorName', 'createdAt'])
    );
  });

  it('saveClassMatchings 는 undefined 값을 빼고 저장한다', async () => {
    await saveClassMatchings('org1', [corrupted()]);

    const payload = mockBatchSet.mock.calls[0][1] as Record<string, unknown>;
    expect(undefinedKeysOf(payload)).toEqual([]);
    expect(payload).toMatchObject({ id: 'm1', organizationId: 'org1', group: 'A반', staffId: 's1' });
  });

  it('saveClassMatchingsAndGroups 도 undefined 값을 빼고 저장한다', async () => {
    await saveClassMatchingsAndGroups('org1', [corrupted()], [], ['A반'], []);

    const payload = mockTxSet.mock.calls[0][1] as Record<string, unknown>;
    expect(undefinedKeysOf(payload)).toEqual([]);
    expect(payload).toMatchObject({ id: 'm1', organizationId: 'org1', group: 'A반' });
  });
});

describe('saveClassMatchingsAndGroups — 반 목록 + 매칭 원자적 저장', () => {
  it('기관 문서의 반 목록·반 이력을 updatedAt 과 함께 갱신한다', async () => {
    const history = [{ yearMonth: '2026-08', groups: ['A반', 'B반'] }];

    await saveClassMatchingsAndGroups('org1', [], [], ['A반', 'B반'], history);

    expect(mockRunTransaction).toHaveBeenCalledTimes(1);
    expect(mockTxUpdate).toHaveBeenCalledWith(
      { col: 'organizations', id: 'org1' },
      { beneficiaryGroups: ['A반', 'B반'], groupHistory: history, updatedAt: 'server-ts' }
    );
  });

  it('삭제 대상 매칭 문서를 같은 트랜잭션에서 지운다', async () => {
    await saveClassMatchingsAndGroups('org1', [], ['d1', 'd2'], [], []);

    expect(mockTxDelete).toHaveBeenCalledTimes(2);
    expect(mockTxDelete).toHaveBeenCalledWith({ col: 'classMatchings', id: 'd1' });
    expect(mockTxDelete).toHaveBeenCalledWith({ col: 'classMatchings', id: 'd2' });
  });

  it('내용 없는 신규(temp-·빈 ID) 매칭은 문서를 만들지 않는다 (빈 반별 매칭 저장 차단)', async () => {
    await saveClassMatchingsAndGroups(
      'org1',
      [match({ id: 'temp-1' }), match({ id: '', beneficiaryId: 'b2' }), match({ id: '', staffIds: [] })],
      [],
      ['A반'],
      []
    );

    expect(mockTxSet).not.toHaveBeenCalled();
    // 반 목록 갱신은 그대로 이뤄진다
    expect(mockTxUpdate).toHaveBeenCalledTimes(1);
  });

  it('기존 문서는 비어 있어도 같은 ID 로 저장한다 (반에서 빼기 반영)', async () => {
    await saveClassMatchingsAndGroups('org1', [match({ id: 'real-1', group: '', staffId: '' })], [], [], []);

    expect(mockTxSet).toHaveBeenCalledTimes(1);
    const [ref, payload] = mockTxSet.mock.calls[0];
    expect(ref).toEqual({ col: 'classMatchings', id: 'real-1' });
    expect(payload).toMatchObject({ id: 'real-1', group: '', staffId: '', organizationId: 'org1' });
  });

  it('내용 있는 신규 매칭은 temp- ID 를 버리고 자동 ID 로 저장한다', async () => {
    await saveClassMatchingsAndGroups(
      'org1',
      [
        match({ id: 'temp-9', group: 'A반', staffIds: ['s1'], staffId: 's1' }),
        match({ id: '', beneficiaryId: 'b2', group: 'B반' }),
      ],
      [],
      [],
      []
    );

    expect(mockTxSet).toHaveBeenCalledTimes(2);
    const [ref1, p1] = mockTxSet.mock.calls[0];
    const [ref2, p2] = mockTxSet.mock.calls[1];
    expect(ref1).toEqual({ col: 'classMatchings', id: 'auto-1' });
    expect(p1).toMatchObject({ id: 'auto-1', group: 'A반', staffIds: ['s1'], staffId: 's1' });
    expect(ref2).toEqual({ col: 'classMatchings', id: 'auto-2' });
    expect(p2).toMatchObject({ id: 'auto-2', beneficiaryId: 'b2' });
    // temp- 문자열이 문서 ID 로 새어 나가지 않는다
    for (const [ref] of mockTxSet.mock.calls) expect(String(ref.id)).not.toMatch(/^temp-/);
  });

  it('organizationId 는 페이로드가 아니라 함수 인자로 강제한다', async () => {
    await saveClassMatchingsAndGroups(
      'org1',
      [match({ id: 'real-1', organizationId: 'org-evil', group: 'A반' })],
      [],
      [],
      []
    );

    expect(mockTxSet.mock.calls[0][1].organizationId).toBe('org1');
  });

  it('저장 후 해당 기관의 매칭 캐시(모든 월)를 비운다', async () => {
    mockGetDocs.mockResolvedValue(snapOf([]));
    await getClassMatchings('org1', '2026-08');
    await getClassMatchings('org1', '2026-07');
    expect(mockGetDocs).toHaveBeenCalledTimes(2);

    await saveClassMatchingsAndGroups('org1', [], [], [], []);

    await getClassMatchings('org1', '2026-08');
    await getClassMatchings('org1', '2026-07');
    expect(mockGetDocs).toHaveBeenCalledTimes(4);
  });

  it('트랜잭션이 실패하면 에러를 전파하고 캐시를 비우지 않는다', async () => {
    mockGetDocs.mockResolvedValue(snapOf([]));
    await getClassMatchings('org1', '2026-08');
    mockRunTransaction.mockRejectedValueOnce(new Error('aborted'));

    await expect(saveClassMatchingsAndGroups('org1', [], [], [], [])).rejects.toThrow('aborted');

    await getClassMatchings('org1', '2026-08');
    expect(mockGetDocs).toHaveBeenCalledTimes(1);
  });
});

describe('deleteClassMatching — 단건 삭제', () => {
  it('지정한 매칭 문서를 지우고 매칭 캐시를 비운다', async () => {
    mockGetDocs.mockResolvedValue(snapOf([]));
    await getClassMatchings('org1', '2026-08');

    await deleteClassMatching('m1');

    expect(mockDeleteDoc).toHaveBeenCalledWith({ col: 'classMatchings', id: 'm1' });
    await getClassMatchings('org1', '2026-08');
    expect(mockGetDocs).toHaveBeenCalledTimes(2);
  });

  it('삭제 실패는 전파한다', async () => {
    mockDeleteDoc.mockRejectedValueOnce(new Error('not-found'));
    await expect(deleteClassMatching('m1')).rejects.toThrow('not-found');
  });
});
