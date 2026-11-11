import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { FirestoreDataConverter, QueryDocumentSnapshot } from 'firebase/firestore';

/**
 * src/lib/firestore/users.ts 계약 검증.
 *
 * - users 컬렉션의 기관 격리 필드는 `orgId` 가 아니라 `organizationId` 다
 *   (AGENTS_SHARED.md §4 / coding-conventions §3.3). 쿼리가 다른 필드로 걸리면
 *   rules 에서 permission-denied 가 나거나, 더 나쁘게는 다른 기관 데이터가 섞인다.
 * - 조회는 Zod 컨버터(createZodConverter(userSchema))를 거쳐야 하며, 깨진 문서가 와도
 *   예외 없이 폴백값으로 렌더 가능한 객체를 돌려줘야 한다(AI_RULES.md).
 * - 쓰기는 organizationMembers_ 캐시를 무효화해야 같은 탭의 직원 목록이 즉시 갱신된다.
 * - 실패 시 captureError 로 보고한 뒤 원래 에러를 그대로 다시 던진다(삼키지 않고,
 *   signOut 같은 부수효과도 일으키지 않는다).
 */

type Converter = FirestoreDataConverter<unknown>;

interface RefStub {
  kind: 'doc' | 'collection';
  path: string;
  converter?: Converter;
  withConverter: (c: Converter) => RefStub;
}

const makeRef = (kind: RefStub['kind'], path: string): RefStub => {
  const ref: RefStub = {
    kind,
    path,
    withConverter: (c: Converter) => ({ ...ref, converter: c }),
  };
  return ref;
};

const mockGetDoc = vi.fn();
const mockGetDocs = vi.fn();
const mockSetDoc = vi.fn();
const mockUpdateDoc = vi.fn();
const mockDeleteDoc = vi.fn();
const mockGetCountFromServer = vi.fn();
const mockBatchUpdate = vi.fn();
const mockBatchCommit = vi.fn();

vi.mock('firebase/firestore', () => ({
  writeBatch: vi.fn(() => ({ update: mockBatchUpdate, commit: mockBatchCommit })),
  doc: vi.fn((_db: unknown, col: string, id: string) => makeRef('doc', `${col}/${id}`)),
  collection: vi.fn((_db: unknown, col: string) => makeRef('collection', col)),
  getDoc: (...args: unknown[]) => mockGetDoc(...args),
  getDocs: (...args: unknown[]) => mockGetDocs(...args),
  setDoc: (...args: unknown[]) => mockSetDoc(...args),
  updateDoc: (...args: unknown[]) => mockUpdateDoc(...args),
  deleteDoc: (...args: unknown[]) => mockDeleteDoc(...args),
  getCountFromServer: (...args: unknown[]) => mockGetCountFromServer(...args),
  query: vi.fn((ref: unknown, ...constraints: unknown[]) => ({ ref, constraints })),
  where: vi.fn((field: string, op: string, value: unknown) => ({ field, op, value })),
  serverTimestamp: vi.fn(() => '__serverTimestamp__'),
  Timestamp: class {},
}));
vi.mock('../../../lib/firebase', () => ({ db: {} }));
vi.mock('../../../lib/logger', () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));
vi.mock('../../../lib/sentry', () => ({ captureError: vi.fn() }));
vi.mock('../../../lib/sentryLazy', () => ({ withSentry: vi.fn() }));

import {
  getUser,
  createUser,
  leaveOrganization,
  updateUser,
  getOrganizationMembers,
  getOrgMemberCounts,
  getOrganizationMembersByRole,
  updateUsersDepartment,
  invalidateOrganizationMembersCache,
} from '../../../lib/firestore/users';
import { captureError } from '../../../lib/sentry';
import { localCache } from '../../../lib/localCache';

const mockCaptureError = vi.mocked(captureError);

/** 원시 Firestore 문서를 흉내 낸 스냅샷 — 컨버터의 fromFirestore 에 그대로 넘긴다 */
const rawSnap = (id: string, data: Record<string, unknown>) =>
  ({ id, data: () => data, ref: { path: `users/${id}` } }) as unknown as QueryDocumentSnapshot;

/** 실제 Firestore 처럼 ref 에 걸린 컨버터를 적용해 getDocs 결과를 만든다 */
const queryResult = (q: unknown, rows: Array<{ id: string; data: Record<string, unknown> }>) => {
  const { ref } = q as { ref: RefStub };
  return {
    docs: rows.map(({ id, data }) => ({
      id,
      data: () => (ref.converter ? ref.converter.fromFirestore(rawSnap(id, data)) : data),
    })),
  };
};

const lastQuery = () => {
  const q = mockGetDocs.mock.calls.at(-1)?.[0] as { ref: RefStub; constraints: unknown[] };
  return q;
};

beforeEach(() => {
  vi.clearAllMocks();
  localCache.clear();
});

describe('getUser', () => {
  it('users/{uid} 문서를 Zod 컨버터로 읽어 반환한다', async () => {
    mockGetDoc.mockImplementation(async (ref: RefStub) => ({
      exists: () => true,
      data: () =>
        ref.converter!.fromFirestore(
          rawSnap('u1', { name: '홍길동', email: 'a@b.c', role: 'admin', organizationId: 'org-1' })
        ),
    }));

    const user = await getUser('u1');

    const ref = mockGetDoc.mock.calls[0][0] as RefStub;
    expect(ref.path).toBe('users/u1');
    expect(ref.converter).toBeDefined(); // 컨버터 없이 원시 데이터를 바인딩하지 않는다
    expect(user).toMatchObject({ id: 'u1', name: '홍길동', role: 'admin', organizationId: 'org-1' });
  });

  it('문서가 없으면 null 을 반환한다', async () => {
    mockGetDoc.mockResolvedValue({ exists: () => false, data: () => undefined });

    await expect(getUser('ghost')).resolves.toBeNull();
  });

  it('필드 타입이 깨진 문서도 예외 없이 폴백값으로 채워 반환한다', async () => {
    mockGetDoc.mockImplementation(async (ref: RefStub) => ({
      exists: () => true,
      data: () =>
        ref.converter!.fromFirestore(
          rawSnap('u2', { name: 42, email: null, role: 'hacker', organizationId: 7, status: 'weird' })
        ),
    }));

    const user = await getUser('u2');

    // 알 수 없는 role 은 권한이 가장 낮은 employee 로 떨어져야 한다(권한 상승 방지)
    expect(user).toMatchObject({
      id: 'u2',
      name: '-',
      email: '',
      role: 'employee',
      organizationId: null,
      status: 'active',
    });
  });

  it('permission-denied 등 실패는 captureError 로 보고하고 그대로 다시 던진다', async () => {
    const err = Object.assign(new Error('denied'), { code: 'permission-denied' });
    mockGetDoc.mockRejectedValue(err);

    await expect(getUser('u1')).rejects.toBe(err);
    expect(mockCaptureError).toHaveBeenCalledWith(err, { context: 'getUser', uid: 'u1' });
  });
});

describe('createUser', () => {
  it('전달한 필드에 서버 타임스탬프 createdAt 을 더해 users/{uid} 에 setDoc 한다', async () => {
    mockSetDoc.mockResolvedValue(undefined);

    await createUser('u1', { name: '홍길동', role: 'employee', organizationId: 'org-1' });

    const [ref, payload] = mockSetDoc.mock.calls[0] as [RefStub, Record<string, unknown>];
    expect(ref.path).toBe('users/u1');
    expect(payload).toEqual({
      name: '홍길동',
      role: 'employee',
      organizationId: 'org-1',
      createdAt: '__serverTimestamp__',
    });
  });

  it('호출자가 createdAt 을 넘겨도 서버 타임스탬프로 덮어쓴다', async () => {
    mockSetDoc.mockResolvedValue(undefined);

    await createUser('u1', { createdAt: new Date('2000-01-01') } as unknown as Parameters<typeof createUser>[1]);

    const payload = mockSetDoc.mock.calls[0][1] as Record<string, unknown>;
    expect(payload.createdAt).toBe('__serverTimestamp__');
  });

  it('실패 시 uid·data 를 함께 보고하고 다시 던진다', async () => {
    const err = new Error('write failed');
    mockSetDoc.mockRejectedValue(err);
    const data = { name: '홍길동' };

    await expect(createUser('u1', data)).rejects.toBe(err);
    expect(mockCaptureError).toHaveBeenCalledWith(err, { context: 'createUser', uid: 'u1', data });
  });
});

describe('leaveOrganization', () => {
  it('users/{uid} 문서를 삭제하고 organizationMembers_ 캐시를 무효화한다', async () => {
    mockDeleteDoc.mockResolvedValue(undefined);
    const invalidate = vi.spyOn(localCache, 'invalidatePrefix');

    await leaveOrganization('u1');

    expect((mockDeleteDoc.mock.calls[0][0] as RefStub).path).toBe('users/u1');
    expect(invalidate).toHaveBeenCalledWith('organizationMembers_');
    invalidate.mockRestore();
  });

  it('삭제 실패 시 캐시를 건드리지 않고 보고 후 다시 던진다', async () => {
    const err = new Error('denied');
    mockDeleteDoc.mockRejectedValue(err);
    const invalidate = vi.spyOn(localCache, 'invalidatePrefix');

    await expect(leaveOrganization('u1')).rejects.toBe(err);
    expect(invalidate).not.toHaveBeenCalled();
    expect(mockCaptureError).toHaveBeenCalledWith(err, { context: 'leaveOrganization', uid: 'u1' });
    invalidate.mockRestore();
  });
});

describe('updateUser', () => {
  it('넘긴 필드만 그대로 updateDoc 하고(createdAt 등 추가 없음) 캐시를 무효화한다', async () => {
    mockUpdateDoc.mockResolvedValue(undefined);
    const invalidate = vi.spyOn(localCache, 'invalidatePrefix');

    await updateUser('u1', { phone: '010-0000-0000', position: '팀장' });

    const [ref, payload] = mockUpdateDoc.mock.calls[0] as [RefStub, Record<string, unknown>];
    expect(ref.path).toBe('users/u1');
    expect(ref.converter).toBeUndefined(); // 부분 업데이트라 컨버터를 씌우지 않는다
    expect(payload).toEqual({ phone: '010-0000-0000', position: '팀장' });
    expect(invalidate).toHaveBeenCalledWith('organizationMembers_');
    invalidate.mockRestore();
  });

  it('클라이언트 측 role·organizationId 가드는 없다 — 넘기면 그대로 기록된다(보안 경계는 firestore.rules)', async () => {
    // 이 함수는 필드 화이트리스트를 두지 않는다. role/organizationId 변경 차단은
    // firestore.rules(orgFieldUnchanged 등)의 책임이며, 여기서는 현 동작을 고정해 둔다.
    mockUpdateDoc.mockResolvedValue(undefined);

    await updateUser('u1', { role: 'admin', organizationId: 'org-2' });

    expect(mockUpdateDoc.mock.calls[0][1]).toEqual({ role: 'admin', organizationId: 'org-2' });
  });

  it('갱신 후 직원 목록 캐시가 비워져 다음 조회가 서버를 다시 읽는다', async () => {
    mockGetDocs.mockImplementation(async (q: unknown) =>
      queryResult(q, [{ id: 'u1', data: { name: '이전', organizationId: 'org-1' } }])
    );
    await getOrganizationMembers('org-1');
    await getOrganizationMembers('org-1');
    expect(mockGetDocs).toHaveBeenCalledTimes(1); // TTL 내 캐시 히트

    mockUpdateDoc.mockResolvedValue(undefined);
    await updateUser('u1', { name: '이후' });

    mockGetDocs.mockImplementation(async (q: unknown) =>
      queryResult(q, [{ id: 'u1', data: { name: '이후', organizationId: 'org-1' } }])
    );
    const members = await getOrganizationMembers('org-1');
    expect(mockGetDocs).toHaveBeenCalledTimes(2);
    expect(members[0].name).toBe('이후');
  });

  it('갱신 실패 시 캐시를 무효화하지 않고 보고 후 다시 던진다', async () => {
    const err = Object.assign(new Error('denied'), { code: 'permission-denied' });
    mockUpdateDoc.mockRejectedValue(err);
    const invalidate = vi.spyOn(localCache, 'invalidatePrefix');
    const data = { name: 'x' };

    await expect(updateUser('u1', data)).rejects.toBe(err);
    expect(invalidate).not.toHaveBeenCalled();
    expect(mockCaptureError).toHaveBeenCalledWith(err, { context: 'updateUser', uid: 'u1', data });
    invalidate.mockRestore();
  });
});

describe('updateUsersDepartment', () => {
  it('대상 직원의 department 를 배치로 바꾸고 직원 목록 캐시를 무효화한다', async () => {
    mockBatchCommit.mockResolvedValue(undefined);
    const invalidate = vi.spyOn(localCache, 'invalidatePrefix');

    await updateUsersDepartment(['u1', 'u2'], '새부서');

    expect(mockBatchUpdate.mock.calls.map(([ref, data]) => [(ref as RefStub).path, data])).toEqual([
      ['users/u1', { department: '새부서' }],
      ['users/u2', { department: '새부서' }],
    ]);
    expect(mockBatchCommit).toHaveBeenCalledTimes(1);
    expect(invalidate).toHaveBeenCalledWith('organizationMembers_');
    invalidate.mockRestore();
  });

  it('대상이 없으면 빈 배치를 커밋하지 않는다(invalid-argument 방지)', async () => {
    await updateUsersDepartment([], '새부서');
    expect(mockBatchCommit).not.toHaveBeenCalled();
  });

  it('450명 단위로 나눠 커밋한다', async () => {
    mockBatchCommit.mockResolvedValue(undefined);
    const uids = Array.from({ length: 451 }, (_, i) => `u${i}`);
    await updateUsersDepartment(uids, 'A');
    expect(mockBatchCommit).toHaveBeenCalledTimes(2);
    expect(mockBatchUpdate).toHaveBeenCalledTimes(451);
  });

  it('커밋이 실패해도 캐시는 무효화하고, 보고 후 다시 던진다', async () => {
    const err = new Error('denied');
    mockBatchCommit.mockRejectedValue(err);
    const invalidate = vi.spyOn(localCache, 'invalidatePrefix');

    await expect(updateUsersDepartment(['u1'], 'A')).rejects.toBe(err);
    expect(invalidate).toHaveBeenCalledWith('organizationMembers_');
    expect(mockCaptureError).toHaveBeenCalledWith(err, { context: 'updateUsersDepartment', count: 1 });
    invalidate.mockRestore();
  });
});

describe('invalidateOrganizationMembersCache', () => {
  it('캐시된 직원 목록을 버려 다음 조회가 서버를 다시 읽는다', async () => {
    mockGetDocs.mockImplementation(async (q: unknown) =>
      queryResult(q, [{ id: 'u1', data: { name: 'A', organizationId: 'org-1' } }])
    );
    await getOrganizationMembers('org-1');
    invalidateOrganizationMembersCache();
    await getOrganizationMembers('org-1');
    expect(mockGetDocs).toHaveBeenCalledTimes(2);
  });
});

describe('getOrganizationMembers', () => {
  it("users 를 where('organizationId', '==', orgId) 로만 조회하고 컨버터를 적용한다", async () => {
    mockGetDocs.mockImplementation(async (q: unknown) =>
      queryResult(q, [
        { id: 'u1', data: { name: '홍길동', role: 'admin', organizationId: 'org-1' } },
        { id: 'u2', data: { name: '이순신', role: 'employee', organizationId: 'org-1' } },
      ])
    );

    const members = await getOrganizationMembers('org-1');

    const q = lastQuery();
    expect(q.ref.path).toBe('users');
    expect(q.ref.converter).toBeDefined();
    expect(q.constraints).toEqual([{ field: 'organizationId', op: '==', value: 'org-1' }]);
    expect(members.map((m) => m.id)).toEqual(['u1', 'u2']);
    expect(members[1]).toMatchObject({ name: '이순신', role: 'employee' });
  });

  it('깨진 멤버 문서가 섞여도 목록 전체가 실패하지 않는다', async () => {
    mockGetDocs.mockImplementation(async (q: unknown) =>
      queryResult(q, [
        { id: 'ok', data: { name: '정상', email: 'ok@x', role: 'employee', organizationId: 'org-1' } },
        { id: 'bad', data: { name: null, role: 123, createdAt: 'not-a-date' } },
      ])
    );

    const members = await getOrganizationMembers('org-1');

    expect(members).toHaveLength(2);
    expect(members[1]).toMatchObject({ id: 'bad', name: '-', role: 'employee', createdAt: undefined });
  });

  it('같은 기관은 TTL 안에서 캐시를 재사용하고, 기관이 다르면 별도로 조회한다', async () => {
    mockGetDocs.mockImplementation(async (q: unknown) => queryResult(q, []));

    await getOrganizationMembers('org-1');
    await getOrganizationMembers('org-1');
    await getOrganizationMembers('org-2');

    expect(mockGetDocs).toHaveBeenCalledTimes(2);
    const orgValues = mockGetDocs.mock.calls.map(
      ([q]) => ((q as { constraints: Array<{ value: unknown }> }).constraints[0].value)
    );
    expect(orgValues).toEqual(['org-1', 'org-2']);
  });

  it('조회 실패는 보고 후 다시 던지고, 실패 결과를 캐시하지 않는다', async () => {
    const err = new Error('unavailable');
    mockGetDocs.mockRejectedValueOnce(err);

    await expect(getOrganizationMembers('org-1')).rejects.toBe(err);
    expect(mockCaptureError).toHaveBeenCalledWith(err, { context: 'getOrganizationMembers', orgId: 'org-1' });

    mockGetDocs.mockImplementation(async (q: unknown) =>
      queryResult(q, [{ id: 'u1', data: { name: '홍길동', organizationId: 'org-1' } }])
    );
    await expect(getOrganizationMembers('org-1')).resolves.toHaveLength(1);
  });
});

describe('getOrgMemberCounts', () => {
  it("organizationId 로 필터한 count 집계를 { [orgId]: count } 로 돌려준다", async () => {
    mockGetCountFromServer.mockResolvedValue({ data: () => ({ count: 5 }) });

    const result = await getOrgMemberCounts('org-1');

    expect(result).toEqual({ 'org-1': 5 });
    const q = mockGetCountFromServer.mock.calls[0][0] as { ref: RefStub; constraints: unknown[] };
    expect(q.ref.path).toBe('users');
    expect(q.constraints).toEqual([{ field: 'organizationId', op: '==', value: 'org-1' }]);
  });

  it('실패 시 보고 후 다시 던진다', async () => {
    const err = new Error('quota');
    mockGetCountFromServer.mockRejectedValue(err);

    await expect(getOrgMemberCounts('org-1')).rejects.toBe(err);
    expect(mockCaptureError).toHaveBeenCalledWith(err, {
      context: 'getOrgMemberCounts',
      organizationId: 'org-1',
    });
  });
});

describe('getOrganizationMembersByRole', () => {
  it('organizationId 와 role 두 조건으로 조회하고 각 항목에 문서 id 를 붙인다', async () => {
    mockGetDocs.mockImplementation(async (q: unknown) =>
      queryResult(q, [{ id: 'a1', data: { name: '관리자', role: 'admin', organizationId: 'org-1' } }])
    );

    const admins = await getOrganizationMembersByRole('org-1', 'admin');

    const q = lastQuery();
    expect(q.ref.path).toBe('users');
    expect(q.ref.converter).toBeDefined();
    expect(q.constraints).toEqual([
      { field: 'organizationId', op: '==', value: 'org-1' },
      { field: 'role', op: '==', value: 'admin' },
    ]);
    expect(admins).toEqual([expect.objectContaining({ id: 'a1', name: '관리자', role: 'admin' })]);
  });

  it('데이터 안의 id 필드보다 문서 id 를 우선한다', async () => {
    mockGetDocs.mockImplementation(async (q: unknown) =>
      queryResult(q, [{ id: 'real-id', data: { id: 'spoofed', name: 'x', role: 'admin', organizationId: 'org-1' } }])
    );

    const [member] = await getOrganizationMembersByRole('org-1', 'admin');

    expect(member.id).toBe('real-id');
  });

  it('캐시를 쓰지 않아 호출마다 서버를 조회한다', async () => {
    mockGetDocs.mockImplementation(async (q: unknown) => queryResult(q, []));

    await getOrganizationMembersByRole('org-1', 'admin');
    await getOrganizationMembersByRole('org-1', 'admin');

    expect(mockGetDocs).toHaveBeenCalledTimes(2);
  });

  it('실패 시 orgId·role 을 함께 보고하고 다시 던진다', async () => {
    const err = new Error('index missing');
    mockGetDocs.mockRejectedValue(err);

    await expect(getOrganizationMembersByRole('org-1', 'employee')).rejects.toBe(err);
    expect(mockCaptureError).toHaveBeenCalledWith(err, {
      context: 'getOrganizationMembersByRole',
      orgId: 'org-1',
      role: 'employee',
    });
  });
});
