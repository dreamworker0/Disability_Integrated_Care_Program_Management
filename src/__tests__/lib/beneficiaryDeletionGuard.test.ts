import { describe, it, expect, vi, beforeEach } from 'vitest';

/**
 * 삭제 가드의 계약을 고정한다.
 *
 * 여기서 지키려는 것은 문구가 아니라 **순서와 실패 방향**이다.
 *  - 확인하지 못했으면 통과가 아니라 차단이어야 한다 (fail-closed)
 *  - 참조 정리가 부모 삭제보다 먼저여야 한다 (중간에 실패해도 되돌릴 수 있게)
 * 이 둘이 깨지면 되돌릴 수 없는 고아가 생기므로, 리팩터링으로 순서가 뒤집히면 실패해야 한다.
 */

const mockGetDocs = vi.fn();
const mockGetDoc = vi.fn();
const mockGetCountFromServer = vi.fn();

/** 커밋된 배치들의 연산 목록 — 순서 검증에 쓴다. */
let commits: string[][] = [];

function makeBatch() {
  const ops: string[] = [];
  return {
    delete: (ref: { __doc: string }) => { ops.push(`delete:${ref.__doc}`); },
    update: (ref: { __doc: string }) => { ops.push(`update:${ref.__doc}`); },
    commit: async () => { commits.push([...ops]); },
  };
}

vi.mock('firebase/firestore', () => ({
  collection: (_db: unknown, name: string) => ({ __col: name }),
  doc: (_db: unknown, ...path: string[]) => ({ __doc: path.join('/') }),
  query: (col: { __col: string }, ...constraints: unknown[]) => ({ __col: col.__col, constraints }),
  where: (field: string, op: string, value: unknown) => ({ field, op, value }),
  orderBy: vi.fn(),
  getDocs: (...args: unknown[]) => mockGetDocs(...args),
  getDoc: (...args: unknown[]) => mockGetDoc(...args),
  getCountFromServer: (...args: unknown[]) => mockGetCountFromServer(...args),
  writeBatch: () => makeBatch(),
  arrayRemove: (value: unknown) => ({ __arrayRemove: value }),
  serverTimestamp: () => 'mocked-server-timestamp',
  deleteField: () => 'mocked-delete-field',
  // schemas/common.ts 가 z.instanceof(Timestamp) 를 쓰므로 클래스 형태여야 한다.
  Timestamp: class {
    toDate() { return new Date(); }
    static now() { return new this(); }
    static fromDate(d: Date) { void d; return new this(); }
  },
  addDoc: vi.fn(),
  updateDoc: vi.fn(),
  deleteDoc: vi.fn(),
}));

vi.mock('../../lib/firebase', () => ({ db: {} }));
vi.mock('../../lib/logger', () => ({ logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() } }));

import {
  BeneficiaryDeletionError,
  assertBeneficiaryDeletable,
  clearBeneficiaryReferences,
  findBlockingReferences,
  formatBlockingMessage,
} from '../../lib/firestore/beneficiaryDeletionGuard';
import { deleteBeneficiary } from '../../lib/firestore/beneficiaries';
import { localCache } from '../../lib/localCache';

/** getDocs 응답 조립기 — 컬렉션 이름별로 다른 결과를 주기 위한 것. */
function makeDoc(path: string, data: Record<string, unknown>) {
  return { id: path.split('/').pop(), ref: { __doc: path }, data: () => data };
}
function emptySnap() {
  return { docs: [], size: 0 };
}
function snapOf(docs: ReturnType<typeof makeDoc>[]) {
  return { docs, size: docs.length };
}

/** 모든 참조 조회가 비어 있는 기본 상태 (지울 것도, 막을 것도 없음). */
function setUpCleanOrg() {
  mockGetCountFromServer.mockResolvedValue({ data: () => ({ count: 0 }) });
  mockGetDocs.mockResolvedValue(emptySnap());
  mockGetDoc.mockResolvedValue({
    exists: () => true,
    id: 'ben-1',
    data: () => ({ orgId: 'org-1', name: '홍길동' }),
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  commits = [];
  localCache.clear();
});

describe('formatBlockingMessage', () => {
  it('무엇이 몇 건 걸렸는지와 대안을 함께 알려준다', () => {
    const message = formatBlockingMessage([{ label: '활동기록', count: 18 }], '홍길동');
    expect(message).toContain('홍길동');
    expect(message).toContain('활동기록 18건');
    expect(message).toContain('종결일자');
  });

  it('여러 참조를 모두 나열한다 — 하나만 보여주면 지우고 또 막힌다', () => {
    const message = formatBlockingMessage([
      { label: '활동기록', count: 3 },
      { label: '활동계획(이용자별)', count: 2 },
    ]);
    expect(message).toContain('활동기록 3건');
    expect(message).toContain('활동계획(이용자별) 2건');
  });

  it('이름을 모르면 이름 자리를 비우지 않고 일반 표현을 쓴다', () => {
    expect(formatBlockingMessage([{ label: '활동기록', count: 1 }])).toContain('이 이용자');
  });
});

describe('findBlockingReferences — fail-closed', () => {
  it('보존 대상이 없으면 빈 배열', async () => {
    mockGetCountFromServer.mockResolvedValue({ data: () => ({ count: 0 }) });
    await expect(findBlockingReferences('org-1', 'ben-1')).resolves.toEqual([]);
  });

  it('걸린 참조만 건수와 함께 돌려준다', async () => {
    mockGetCountFromServer
      .mockResolvedValueOnce({ data: () => ({ count: 5 }) })   // 활동기록
      .mockResolvedValueOnce({ data: () => ({ count: 0 }) })   // 활동계획(이용자별)
      .mockResolvedValueOnce({ data: () => ({ count: 2 }) });  // 활동계획(실적 입력 경로)

    const blocking = await findBlockingReferences('org-1', 'ben-1');
    expect(blocking).toEqual([
      { label: '활동기록', count: 5 },
      { label: '활동계획(실적 입력 경로)', count: 2 },
    ]);
  });

  it('집계에 실패하면 "0건"이 아니라 예외다 — 못 본 곳에 1000건이 있을 수 있다', async () => {
    mockGetCountFromServer.mockRejectedValue(new Error('network'));
    await expect(findBlockingReferences('org-1', 'ben-1')).rejects.toMatchObject({
      name: 'BeneficiaryDeletionError',
      reason: 'check-failed',
    });
  });

  it('일부만 성공해도 전체를 실패로 본다', async () => {
    mockGetCountFromServer
      .mockResolvedValueOnce({ data: () => ({ count: 0 }) })
      .mockRejectedValueOnce(new Error('permission-denied'));
    await expect(findBlockingReferences('org-1', 'ben-1')).rejects.toMatchObject({ reason: 'check-failed' });
  });

  it('기관 격리 필터를 걸고 조회한다 — 없으면 rules 가 막고, 다른 기관 건수를 셀 수도 있다', async () => {
    mockGetCountFromServer.mockResolvedValue({ data: () => ({ count: 0 }) });
    await findBlockingReferences('org-1', 'ben-1');

    const q = mockGetCountFromServer.mock.calls[0][0];
    expect(q.constraints).toEqual(
      expect.arrayContaining([{ field: 'orgId', op: '==', value: 'org-1' }]),
    );
  });
});

describe('assertBeneficiaryDeletable', () => {
  it('보존 대상이 없으면 조용히 통과한다', async () => {
    mockGetCountFromServer.mockResolvedValue({ data: () => ({ count: 0 }) });
    await expect(assertBeneficiaryDeletable('org-1', 'ben-1', '홍길동')).resolves.toBeUndefined();
  });

  it('보존 대상이 있으면 건수를 담아 차단한다', async () => {
    mockGetCountFromServer.mockResolvedValue({ data: () => ({ count: 4 }) });
    await expect(assertBeneficiaryDeletable('org-1', 'ben-1', '홍길동')).rejects.toMatchObject({
      reason: 'blocked',
    });
  });
});

describe('clearBeneficiaryReferences', () => {
  it('cascade 대상은 지우고 unlink 대상은 참조만 뗀다', async () => {
    mockGetDocs.mockImplementation((q: { __col: string }) => {
      if (q.__col === 'classMatchings') {
        return Promise.resolve(snapOf([makeDoc('classMatchings/cm-1', {})]));
      }
      if (q.__col === 'beneficiaryMonthlyActivities') {
        return Promise.resolve(snapOf([makeDoc('beneficiaryMonthlyActivities/bma-1', {})]));
      }
      if (q.__col === 'groups') {
        return Promise.resolve(
          snapOf([
            makeDoc('groups/g-1', { beneficiaryIds: ['ben-1', 'ben-2'] }),
            makeDoc('groups/g-2', { beneficiaryIds: ['ben-2'] }), // 대상 아님
          ]),
        );
      }
      return Promise.resolve(emptySnap());
    });

    const summary = await clearBeneficiaryReferences('org-1', 'ben-1');

    expect(summary.deleted['반별 매칭']).toBe(1);
    expect(summary.deleted['당사자 월별 활동정보']).toBe(1);
    expect(summary.unlinked['반 편성']).toBe(1);

    expect(commits).toHaveLength(1);
    expect(commits[0]).toEqual([
      'delete:classMatchings/cm-1',
      'delete:beneficiaryMonthlyActivities/bma-1',
      'update:groups/g-1',
    ]);
  });

  it('배열에 없는 반 문서는 건드리지 않는다', async () => {
    mockGetDocs.mockImplementation((q: { __col: string }) =>
      Promise.resolve(
        q.__col === 'groups' ? snapOf([makeDoc('groups/g-2', { beneficiaryIds: ['ben-2'] })]) : emptySnap(),
      ),
    );

    const summary = await clearBeneficiaryReferences('org-1', 'ben-1');
    expect(summary.unlinked['반 편성']).toBe(0);
    expect(commits).toHaveLength(0);
  });

  it('정리에 실패하면 cleanup-failed 로 던진다 (부모는 아직 살아 있다)', async () => {
    mockGetDocs.mockRejectedValue(new Error('permission-denied'));
    await expect(clearBeneficiaryReferences('org-1', 'ben-1')).rejects.toMatchObject({
      reason: 'cleanup-failed',
    });
  });
});

describe('deleteBeneficiary — 가드가 붙은 삭제 경로', () => {
  it('보존 대상이 있으면 부모를 지우지 않는다', async () => {
    setUpCleanOrg();
    mockGetCountFromServer.mockResolvedValue({ data: () => ({ count: 7 }) });

    await expect(deleteBeneficiary('org-1', 'ben-1')).rejects.toBeInstanceOf(BeneficiaryDeletionError);
    // 커밋이 하나도 없어야 한다 — 참조도, 부모도 건드리지 않았다.
    expect(commits).toHaveLength(0);
  });

  it('확인에 실패하면(fail-closed) 부모를 지우지 않는다', async () => {
    setUpCleanOrg();
    mockGetCountFromServer.mockRejectedValue(new Error('offline'));

    await expect(deleteBeneficiary('org-1', 'ben-1')).rejects.toMatchObject({ reason: 'check-failed' });
    expect(commits).toHaveLength(0);
  });

  it('참조를 부모보다 먼저 정리한다 — 순서가 뒤집히면 중간 실패 시 고아가 남는다', async () => {
    setUpCleanOrg();
    mockGetDocs.mockImplementation((q: { __col: string }) =>
      Promise.resolve(
        q.__col === 'classMatchings' ? snapOf([makeDoc('classMatchings/cm-1', {})]) : emptySnap(),
      ),
    );

    await deleteBeneficiary('org-1', 'ben-1');

    expect(commits).toHaveLength(2);
    expect(commits[0]).toContain('delete:classMatchings/cm-1');
    expect(commits[1]).toContain('delete:beneficiaries/ben-1');
  });

  it('참조 정리가 실패하면 부모 삭제까지 가지 않는다', async () => {
    setUpCleanOrg();
    mockGetDocs.mockRejectedValue(new Error('permission-denied'));

    await expect(deleteBeneficiary('org-1', 'ben-1')).rejects.toMatchObject({ reason: 'cleanup-failed' });
    expect(commits.flat()).not.toContain('delete:beneficiaries/ben-1');
  });

  it('다른 기관의 이용자는 지울 수 없다', async () => {
    setUpCleanOrg();
    mockGetDoc.mockResolvedValue({
      exists: () => true,
      id: 'ben-1',
      data: () => ({ orgId: 'org-2', name: '남의기관' }),
    });

    await expect(deleteBeneficiary('org-1', 'ben-1')).rejects.toMatchObject({ reason: 'check-failed' });
    expect(commits).toHaveLength(0);
  });

  it('문서가 없으면 조용히 성공하지 않고 멈춘다', async () => {
    setUpCleanOrg();
    mockGetDoc.mockResolvedValue({ exists: () => false });

    await expect(deleteBeneficiary('org-1', 'ben-1')).rejects.toMatchObject({ reason: 'check-failed' });
    expect(commits).toHaveLength(0);
  });

  it('삭제에 성공하면 참조 컬렉션 캐시까지 무효화한다 — 안 그러면 화면에 유령이 남는다', async () => {
    setUpCleanOrg();
    const classMatchingCb = vi.fn();
    localCache.subscribe('classMatchings_', classMatchingCb);

    await deleteBeneficiary('org-1', 'ben-1');

    expect(classMatchingCb).toHaveBeenCalled();
  });
});
