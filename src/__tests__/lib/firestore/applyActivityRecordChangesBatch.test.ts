import { describe, it, expect, vi, beforeEach } from 'vitest';

// 커밋된 배치마다 [종류, 문서 id] 를 기록한다
type Op = { kind: 'delete' | 'update' | 'set'; id: string; data?: Record<string, unknown> };
const batches: Op[][] = [];
let pending: Op[] = [];
let failOnCommit: number | null = null;
let newId = 0;

vi.mock('firebase/firestore', async (importOriginal) => ({
  // 스키마가 쓰는 Timestamp 등은 실제 모듈 것을 쓰고, 쓰기 경로만 가짜로 바꾼다
  ...(await importOriginal<typeof import('firebase/firestore')>()),
  collection: vi.fn(() => 'col'),
  doc: vi.fn((_db: unknown, _col?: string, id?: string) => ({ id: id ?? `new-${++newId}` })),
  serverTimestamp: vi.fn(() => 'ts'),
  writeBatch: vi.fn(() => ({
    delete: (ref: { id: string }) => pending.push({ kind: 'delete', id: ref.id }),
    update: (ref: { id: string }, data: Record<string, unknown>) => pending.push({ kind: 'update', id: ref.id, data }),
    set: (ref: { id: string }, data: Record<string, unknown>) => pending.push({ kind: 'set', id: ref.id, data }),
    commit: async () => {
      if (failOnCommit === batches.length) { pending = []; throw new Error('commit failed'); }
      batches.push(pending);
      pending = [];
    },
  })),
}));
vi.mock('../../../lib/firebase', () => ({ db: {} }));

const mockRemoveIdEverywhere = vi.fn(async () => undefined);
vi.mock('../../../lib/monthCache', () => ({
  removeIdEverywhere: (...args: unknown[]) => mockRemoveIdEverywhere(...(args as [])),
  dropMonths: vi.fn(async () => undefined),
}));
const mockInvalidate = vi.fn();
vi.mock('../../../lib/localCache', () => ({ localCache: { invalidatePrefix: (p: string) => mockInvalidate(p) } }));

import { applyActivityRecordChangesBatch, type ActivityRecordChangeUnit } from '../../../lib/firestore/activityRecordsMutations';

const record = (beneficiaryId: string, startTime: string, endTime: string) => ({
  date: '2026-03-10', beneficiaryId, beneficiaryName: beneficiaryId, timeSlot: '오전',
  programCategory: '미술', startTime, endTime, status: 'completed' as const,
  supportContent: '', paymentApproved: false, paymentModified: false,
});

beforeEach(() => {
  batches.length = 0;
  pending = [];
  failOnCommit = null;
  newId = 0;
  vi.clearAllMocks();
});

describe('applyActivityRecordChangesBatch — 일정 삽입의 원자 커밋', () => {
  const units: ActivityRecordChangeUnit[] = [
    { deletes: ['old-1'], updates: [{ id: 'r1', data: { startTime: '09:00', endTime: '10:00' } }], creates: [record('b1', '10:00', '11:00')] },
    { deletes: [], updates: [], creates: [record('b2', '10:00', '11:00'), record('b2', '11:00', '12:00')] },
  ];

  it('묶음 합계가 배치 한도 안이면 한 배치로 커밋하고, 생성 id 를 묶음 순서대로 돌려준다', async () => {
    const ids = await applyActivityRecordChangesBatch('org1', 'u1', units);

    expect(batches).toHaveLength(1);
    expect(batches[0].map(o => o.kind).sort()).toEqual(['delete', 'set', 'set', 'set', 'update']);
    expect(ids).toEqual([['new-1'], ['new-2', 'new-3']]);
    const created = batches[0].filter(o => o.kind === 'set');
    expect(created.every(o => o.data?.orgId === 'org1' && o.data?.createdBy === 'u1')).toBe(true);
    expect(batches[0].find(o => o.kind === 'update')?.data).toMatchObject({ startTime: '09:00', updatedAt: 'ts' });
    // 커밋된 삭제분은 월 델타 캐시에서도 지우고, 메모리 캐시를 무효화한다
    expect(mockRemoveIdEverywhere).toHaveBeenCalledWith('activityRecords', 'old-1');
    expect(mockInvalidate).toHaveBeenCalledWith('activityRecords_');
  });

  it('커밋이 실패하면 아무것도 반영되지 않고 오류를 전파한다(캐시는 무효화)', async () => {
    failOnCommit = 0;

    await expect(applyActivityRecordChangesBatch('org1', 'u1', units)).rejects.toThrow('commit failed');
    expect(batches).toHaveLength(0);
    expect(mockRemoveIdEverywhere).not.toHaveBeenCalled();
    expect(mockInvalidate).toHaveBeenCalledWith('activityRecords_');
  });

  it('잘못된 값은 쓰기 전에 스키마 폴백으로 정리돼 저장된다(필드 하나 때문에 묶음 전체가 버려지지 않는다)', async () => {
    const ids = await applyActivityRecordChangesBatch('org1', 'u1', [
      { deletes: [], updates: [], creates: [{ ...record('b3', '10:00', '11:00'), status: 'nope' } as unknown as ActivityRecordChangeUnit['creates'][number]] },
    ]);

    expect(ids).toEqual([['new-1']]);
    expect(batches[0][0].data).toMatchObject({ beneficiaryId: 'b3', status: null });
  });
});
