import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { QueryDocumentSnapshot } from 'firebase/firestore';
import type { Organization } from '../../../types/organization';

/**
 * 기관(organizations) 도메인 함수 계약 검증.
 *
 * - organizations 컬렉션은 문서 ID 가 곧 기관 ID 라 격리 필드가 없고,
 *   users 는 organizationId 로 소속을 가린다(coding-conventions §3.3).
 * - 승인 상태·생명주기 필드(status·deletedAt·approvedAt·rejectedAt …)는 firestore.rules 상
 *   superAdmin 만 쓸 수 있다 — 이 함수들은 superAdmin 화면(useOrgManagement·useOrgApplications)
 *   에서만 불린다는 전제로 쓰기 형상을 고정한다.
 * - 실패 시 이 계층은 토스트를 띄우지 않고 captureError 로 보고한 뒤 그대로 throw 한다
 *   (사용자 안내는 호출 훅의 몫).
 */

type Converter = {
  fromFirestore: (snap: QueryDocumentSnapshot) => unknown;
  toFirestore: (model: unknown) => unknown;
};

const h = vi.hoisted(() => ({
  converters: [] as unknown[],
  getDoc: vi.fn(),
  getDocs: vi.fn(),
  updateDoc: vi.fn(),
  getCountFromServer: vi.fn(),
  batchDelete: vi.fn(),
  batchUpdate: vi.fn(),
  batchCommit: vi.fn(),
  callable: vi.fn(),
  httpsCallable: vi.fn(),
  getFunctions: vi.fn(),
  captureError: vi.fn(),
}));

vi.mock('firebase/firestore', () => {
  const withConverter = function (this: Record<string, unknown>, conv: unknown) {
    h.converters.push(conv);
    return { ...this, converter: conv };
  };
  return {
    collection: vi.fn((_db: unknown, name: string) => ({ col: name, withConverter })),
    doc: vi.fn((_db: unknown, col: string, id: string) => ({ path: `${col}/${id}`, withConverter })),
    getDoc: (...args: unknown[]) => h.getDoc(...args),
    getDocs: (...args: unknown[]) => h.getDocs(...args),
    updateDoc: (...args: unknown[]) => h.updateDoc(...args),
    getCountFromServer: (...args: unknown[]) => h.getCountFromServer(...args),
    writeBatch: vi.fn(() => ({ delete: h.batchDelete, update: h.batchUpdate, commit: h.batchCommit })),
    query: vi.fn((...args: unknown[]) => args),
    where: vi.fn((f: string, op: string, v: unknown) => ({ where: [f, op, v] })),
    orderBy: vi.fn((f: string, dir: string) => ({ orderBy: [f, dir] })),
    limit: vi.fn((n: number) => ({ limit: n })),
    serverTimestamp: vi.fn(() => 'SERVER_TS'),
    Timestamp: class {},
  };
});
vi.mock('firebase/functions', () => ({
  getFunctions: (...args: unknown[]) => h.getFunctions(...args),
  httpsCallable: (...args: unknown[]) => h.httpsCallable(...args),
}));
vi.mock('../../../lib/firebase', () => ({ default: { name: 'app' }, db: {} }));
vi.mock('../../../lib/sentry', () => ({ captureError: (...args: unknown[]) => h.captureError(...args) }));
vi.mock('../../../lib/logger', () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() } }));

import { where } from 'firebase/firestore';
import * as organizationsModule from '../../../lib/firestore/organizations';
import {
  findOrganizationByInviteCode,
  regenerateInviteCode,
  getOrganization,
  updateOrganization,
  deleteOrganization,
  permanentDeleteOrganization,
  restoreOrganization,
  restoredStatusFor,
  withdrawOrganization,
  getPendingOrganizationsCount,
  getApprovedOrganizationsCount,
  getPendingOrganizations,
  getRejectedOrganizations,
  getDeletedOrganizations,
  getWithdrawnOrganizations,
  getApprovedOrganizations,
  approveOrganization,
  rejectOrganization,
  sendOrgRejectionAlimtalk,
} from '../../../lib/firestore/organizations';

/** 모듈 로드 시 만들어진 orgConverter (createZodConverter(organizationSchema)) — 첫 withConverter 호출에서 잡는다. */
const orgConverter = (): Converter => {
  const conv = h.converters[0];
  if (!conv) throw new Error('withConverter 가 아직 호출되지 않았다');
  return conv as Converter;
};

/** 실제 Firestore 처럼 원본 데이터를 converter.fromFirestore 에 통과시키는 스냅샷 */
const rawSnap = (id: string, data: Record<string, unknown>) =>
  ({ id, ref: { path: `organizations/${id}` }, data: () => data }) as unknown as QueryDocumentSnapshot;

const convertedDocs = (rows: Array<{ id: string; data: Record<string, unknown> }>) => ({
  empty: rows.length === 0,
  docs: rows.map((r) => ({ data: () => orgConverter().fromFirestore(rawSnap(r.id, r.data)) })),
});

const boom = new Error('permission-denied');

beforeEach(() => {
  vi.clearAllMocks();
  h.updateDoc.mockResolvedValue(undefined);
  h.batchCommit.mockResolvedValue(undefined);
  h.getFunctions.mockReturnValue('functions-instance');
  h.httpsCallable.mockReturnValue(h.callable);
});

describe('초대 코드는 클라이언트가 만들지 않는다', () => {
  // 예전 generateInviteCode() 는 Math.random 으로 코드를 만들었다 — 예측 가능하고 중복 검사도
  // 없었다. 발급은 서버(functions/src/utils/inviteCode.ts)만 한다. 되살아나지 않게 고정한다.
  it('클라이언트 초대 코드 생성기를 내보내지 않는다', () => {
    expect('generateInviteCode' in organizationsModule).toBe(false);
  });
});

describe('findOrganizationByInviteCode', () => {
  it('초대 코드 + approved 상태로 1건만 조회하고 첫 문서를 돌려준다', async () => {
    h.getDocs.mockImplementation(async () =>
      convertedDocs([{ id: 'org-1', data: { name: '복지관', status: 'approved', inviteCode: 'ABC123', applicantUid: 'u1' } }])
    );

    const org = await findOrganizationByInviteCode('ABC123');

    const q = h.getDocs.mock.calls[0][0] as unknown[];
    expect(q).toContainEqual({ where: ['inviteCode', '==', 'ABC123'] });
    expect(q).toContainEqual({ where: ['status', '==', 'approved'] });
    expect(q).toContainEqual({ limit: 1 });
    expect(org).toMatchObject({ id: 'org-1', name: '복지관', status: 'approved' });
  });

  it('일치하는 기관이 없으면 null', async () => {
    h.getDocs.mockResolvedValue({ empty: true, docs: [] });
    expect(await findOrganizationByInviteCode('NOPE00')).toBeNull();
  });

  it('조회 실패는 captureError 로 보고하고 그대로 던진다', async () => {
    h.getDocs.mockRejectedValue(boom);
    await expect(findOrganizationByInviteCode('X')).rejects.toBe(boom);
    expect(h.captureError).toHaveBeenCalledWith(boom, { context: 'findOrganizationByInviteCode' });
  });
});

describe('regenerateInviteCode', () => {
  it('서버 콜러블(regenerateInviteCode)이 발급한 코드를 돌려주고 문서를 직접 쓰지 않는다', async () => {
    h.callable.mockResolvedValue({ data: { inviteCode: 'K7XQ2M', inviteCodeIssuedAtMs: 1 } });

    const code = await regenerateInviteCode('org-1');

    expect(h.httpsCallable).toHaveBeenCalledWith('functions-instance', 'regenerateInviteCode');
    expect(h.callable).toHaveBeenCalledWith({ orgId: 'org-1' });
    expect(code).toBe('K7XQ2M');
    // firestore.rules 가 admin 의 inviteCode 쓰기를 막는다 — 클라이언트 updateDoc 경로가 남아 있으면 안 된다
    expect(h.updateDoc).not.toHaveBeenCalled();
  });

  it('호출 실패는 orgId 와 함께 보고하고 던진다', async () => {
    h.callable.mockRejectedValue(boom);
    await expect(regenerateInviteCode('org-1')).rejects.toBe(boom);
    expect(h.captureError).toHaveBeenCalledWith(boom, { context: 'regenerateInviteCode', orgId: 'org-1' });
  });
});

describe('getOrganization', () => {
  it('converter 를 거친 기관 문서를 돌려준다', async () => {
    h.getDoc.mockImplementation(async () => ({
      exists: () => true,
      data: () => orgConverter().fromFirestore(rawSnap('org-1', { name: '복지관', status: 'approved', applicantUid: 'u1' })),
    }));

    const org = await getOrganization('org-1');

    expect(h.getDoc.mock.calls[0][0]).toMatchObject({ path: 'organizations/org-1' });
    expect(h.getDoc.mock.calls[0][0]).toHaveProperty('converter');
    expect(org).toMatchObject({ id: 'org-1', name: '복지관', status: 'approved' });
  });

  it('문서가 없으면 null', async () => {
    h.getDoc.mockResolvedValue({ exists: () => false, data: () => undefined });
    expect(await getOrganization('missing')).toBeNull();
  });

  it('필드 타입이 깨진 문서도 렌더가 죽지 않도록 Zod catch 폴백값으로 정규화된다', async () => {
    // AI_RULES: as 캐스트·bare parse 금지 — 손상된 문서가 와도 화면이 안전한 기본값을 받는지 확인
    h.getDoc.mockImplementation(async () => ({
      exists: () => true,
      data: () =>
        orgConverter().fromFirestore(
          rawSnap('org-bad', {
            name: 12345,
            status: 'hacked',
            applicantUid: null,
            lat: '',
            lng: '127.5',
            inviteCode: 999,
            employeeMenuPermissions: { records: 'admin' },
            sealImageDataUrl: 'https://evil.example/seal.png',
          })
        ),
    }));

    const org = await getOrganization('org-bad');

    expect(org).toMatchObject({ id: 'org-bad', name: '', status: 'pending', applicantUid: '' });
    expect(org?.lat).toBeUndefined(); // 빈 문자열이 0(Null Island)로 바뀌지 않는다
    expect(org?.lng).toBe(127.5);
    expect(org?.inviteCode).toBeUndefined();
    expect(org?.employeeMenuPermissions).toBeUndefined();
    expect(org?.sealImageDataUrl).toBeUndefined();
  });

  it('조회 실패는 보고 후 던진다', async () => {
    h.getDoc.mockRejectedValue(boom);
    await expect(getOrganization('org-1')).rejects.toBe(boom);
    expect(h.captureError).toHaveBeenCalledWith(boom, { context: 'getOrganization', orgId: 'org-1' });
  });
});

describe('updateOrganization', () => {
  it('넘긴 부분 필드를 그대로 organizations/{orgId} 에 update 한다', async () => {
    await updateOrganization('org-1', { departments: ['1팀', '2팀'] });

    const [ref, data] = h.updateDoc.mock.calls[0];
    expect(ref).toMatchObject({ path: 'organizations/org-1' });
    expect(data).toEqual({ departments: ['1팀', '2팀'] });
  });

  it('실패 시 orgId·data 를 맥락으로 보고하고 던진다', async () => {
    h.updateDoc.mockRejectedValue(boom);
    await expect(updateOrganization('org-1', { name: 'x' })).rejects.toBe(boom);
    expect(h.captureError).toHaveBeenCalledWith(boom, { context: 'updateOrganization', orgId: 'org-1', data: { name: 'x' } });
  });
});

describe('deleteOrganization (soft delete)', () => {
  it('users 를 organizationId 로 찾아 모두 delete 하고, 기관 문서는 status=deleted + deletedAt 으로 같은 배치에서 커밋한다', async () => {
    const userRefs = [{ path: 'users/u1' }, { path: 'users/u2' }];
    h.getDocs.mockResolvedValue({ docs: userRefs.map((ref) => ({ ref, data: () => ({ role: 'employee' }) })) });

    await deleteOrganization('org-1');

    // users 는 orgId 가 아니라 organizationId 로 격리된다
    expect(where).toHaveBeenCalledWith('organizationId', '==', 'org-1');
    const q = h.getDocs.mock.calls[0][0] as unknown[];
    expect(q[0]).toMatchObject({ col: 'users' });
    expect(q).toContainEqual({ where: ['organizationId', '==', 'org-1'] });

    expect(h.batchDelete).toHaveBeenCalledTimes(2);
    expect(h.batchDelete).toHaveBeenNthCalledWith(1, userRefs[0]);
    expect(h.batchDelete).toHaveBeenNthCalledWith(2, userRefs[1]);

    expect(h.batchUpdate).toHaveBeenCalledTimes(1);
    const [orgRef, patch] = h.batchUpdate.mock.calls[0];
    expect(orgRef).toMatchObject({ path: 'organizations/org-1' });
    // 문서 자체는 지우지 않는다(30일 내 복구 가능)
    expect(patch).toEqual({ status: 'deleted', deletedAt: 'SERVER_TS' });

    expect(h.batchCommit).toHaveBeenCalledTimes(1);
  });

  it('소속으로 잡힌 superAdmin 은 지우지 않고 organizationId 만 끊는다 (플랫폼 권한 보존)', async () => {
    const adminRef = { path: 'users/admin-1' };
    const superRef = { path: 'users/super-1' };
    h.getDocs.mockResolvedValue({
      docs: [
        { ref: adminRef, data: () => ({ role: 'admin' }) },
        { ref: superRef, data: () => ({ role: 'superAdmin' }) },
      ],
    });

    await deleteOrganization('org-1');

    expect(h.batchDelete).toHaveBeenCalledTimes(1);
    expect(h.batchDelete).toHaveBeenCalledWith(adminRef);
    expect(h.batchDelete).not.toHaveBeenCalledWith(superRef);
    expect(h.batchUpdate).toHaveBeenCalledWith(superRef, { organizationId: null });
    expect(h.batchCommit).toHaveBeenCalledTimes(1);
  });

  it('소속 직원이 없어도 기관 문서 soft delete 는 커밋한다', async () => {
    h.getDocs.mockResolvedValue({ docs: [] });

    await deleteOrganization('org-empty');

    expect(h.batchDelete).not.toHaveBeenCalled();
    expect(h.batchUpdate).toHaveBeenCalledTimes(1);
    expect(h.batchCommit).toHaveBeenCalledTimes(1);
  });

  it('커밋 실패는 보고 후 던진다 (부분 삭제 없음 — 배치 단위)', async () => {
    h.getDocs.mockResolvedValue({ docs: [{ ref: { path: 'users/u1' }, data: () => ({ role: 'employee' }) }] });
    h.batchCommit.mockRejectedValue(boom);

    await expect(deleteOrganization('org-1')).rejects.toBe(boom);
    expect(h.captureError).toHaveBeenCalledWith(boom, { context: 'deleteOrganization', orgId: 'org-1' });
  });

  it('직원 조회가 실패하면 배치를 커밋하지 않는다', async () => {
    h.getDocs.mockRejectedValue(boom);

    await expect(deleteOrganization('org-1')).rejects.toBe(boom);
    expect(h.batchCommit).not.toHaveBeenCalled();
  });
});

describe('permanentDeleteOrganization', () => {
  it('서버 purgeOrganization 을 asia-northeast3 · 540초 타임아웃으로 호출한다', async () => {
    h.callable.mockResolvedValue({ data: { success: true } });

    await permanentDeleteOrganization('org-1');

    expect(h.getFunctions).toHaveBeenCalledWith({ name: 'app' }, 'asia-northeast3');
    expect(h.httpsCallable).toHaveBeenCalledWith('functions-instance', 'purgeOrganization', { timeout: 540_000 });
    expect(h.callable).toHaveBeenCalledWith({ orgId: 'org-1' });
    // 클라이언트에서 직접 문서를 지우지 않는다
    expect(h.batchDelete).not.toHaveBeenCalled();
    expect(h.updateDoc).not.toHaveBeenCalled();
  });

  it('호출 실패는 보고 후 던진다', async () => {
    h.callable.mockRejectedValue(boom);
    await expect(permanentDeleteOrganization('org-1')).rejects.toBe(boom);
    expect(h.captureError).toHaveBeenCalledWith(boom, { context: 'permanentDeleteOrganization', orgId: 'org-1' });
  });
});

describe('restoredStatusFor — 복구 시 되돌아갈 상태', () => {
  const ts = {} as NonNullable<Organization['approvedAt']>;

  it('승인 이력이 있으면 approved (반려 이력이 함께 있어도)', () => {
    expect(restoredStatusFor({ approvedAt: ts })).toBe('approved');
    expect(restoredStatusFor({ approvedAt: ts, rejectedAt: ts })).toBe('approved');
  });

  it('반려 이력만 있으면 rejected — 승인된 적 없는 신청을 승인 기관으로 만들지 않는다', () => {
    expect(restoredStatusFor({ rejectedAt: ts })).toBe('rejected');
  });

  it('이력이 없거나 문서가 없으면 pending', () => {
    expect(restoredStatusFor({})).toBe('pending');
    expect(restoredStatusFor(null)).toBe('pending');
  });
});

describe('restoreOrganization', () => {
  const docWith = (data: Record<string, unknown> | null) =>
    h.getDoc.mockResolvedValue({ exists: () => data !== null, data: () => data ?? undefined });

  it('승인된 적 있는 기관은 approved 로 되돌리고 deletedAt·withdrawnAt 을 비운다', async () => {
    docWith({ approvedAt: {} });

    const status = await restoreOrganization('org-1');

    expect(h.getDoc.mock.calls[0][0]).toMatchObject({ path: 'organizations/org-1' });
    const [ref, data] = h.updateDoc.mock.calls[0];
    expect(ref).toMatchObject({ path: 'organizations/org-1' });
    expect(data).toEqual({ status: 'approved', deletedAt: null, withdrawnAt: null });
    expect(status).toBe('approved');
  });

  // 회귀: 반려 신청을 "삭제"(soft delete) 했다가 삭제 목록에서 복구하면 승인일·초대 코드 없이
  // approved 가 됐다. 반려 목록으로 돌아가야 한다.
  it('반려된 신청을 복구하면 rejected 로 되돌린다', async () => {
    docWith({ rejectedAt: {} });

    expect(await restoreOrganization('org-1')).toBe('rejected');
    expect(h.updateDoc.mock.calls[0][1]).toMatchObject({ status: 'rejected' });
  });

  it('실패는 보고 후 던진다', async () => {
    docWith({ approvedAt: {} });
    h.updateDoc.mockRejectedValue(boom);
    await expect(restoreOrganization('org-1')).rejects.toBe(boom);
    expect(h.captureError).toHaveBeenCalledWith(boom, { context: 'restoreOrganization', orgId: 'org-1' });
  });
});

describe('withdrawOrganization', () => {
  it('orgId 없이 사유만 withdrawOrganization 콜러블로 보내고 결과 data 를 돌려준다', async () => {
    h.callable.mockResolvedValue({ data: { success: true, orgId: 'org-1' } });

    const result = await withdrawOrganization('service_end', '사업 종료');

    expect(h.getFunctions).toHaveBeenCalledWith({ name: 'app' }, 'asia-northeast3');
    expect(h.httpsCallable).toHaveBeenCalledWith('functions-instance', 'withdrawOrganization');
    expect(h.callable).toHaveBeenCalledWith({ reason: 'service_end', reasonDetail: '사업 종료' });
    expect(result).toEqual({ success: true, orgId: 'org-1' });
    // status·withdrawnAt 은 admin 이 직접 쓸 수 없는 필드라 클라이언트 쓰기가 없어야 한다
    expect(h.updateDoc).not.toHaveBeenCalled();
  });

  it('실패는 captureError 없이 그대로 전파된다', async () => {
    h.callable.mockRejectedValue(boom);
    await expect(withdrawOrganization('etc')).rejects.toBe(boom);
    expect(h.captureError).not.toHaveBeenCalled();
  });
});

describe('기관 수 카운트', () => {
  it.each([
    ['getPendingOrganizationsCount', getPendingOrganizationsCount, 'pending'],
    ['getApprovedOrganizationsCount', getApprovedOrganizationsCount, 'approved'],
  ] as const)('%s 는 status=%s 로 서버 집계 count 를 돌려준다', async (context, fn, status) => {
    h.getCountFromServer.mockResolvedValue({ data: () => ({ count: 7 }) });

    expect(await fn()).toBe(7);
    const q = h.getCountFromServer.mock.calls[0][0] as unknown[];
    expect(q[0]).toMatchObject({ col: 'organizations' });
    expect(q).toContainEqual({ where: ['status', '==', status] });

    h.getCountFromServer.mockRejectedValue(boom);
    await expect(fn()).rejects.toBe(boom);
    expect(h.captureError).toHaveBeenCalledWith(boom, { context });
  });
});

describe('상태별 기관 목록', () => {
  it.each([
    ['getPendingOrganizations', getPendingOrganizations, 'pending', 'createdAt'],
    ['getRejectedOrganizations', getRejectedOrganizations, 'rejected', 'createdAt'],
    ['getDeletedOrganizations', getDeletedOrganizations, 'deleted', 'deletedAt'],
    ['getWithdrawnOrganizations', getWithdrawnOrganizations, 'withdrawn', 'withdrawnAt'],
    ['getApprovedOrganizations', getApprovedOrganizations, 'approved', 'createdAt'],
  ] as const)('%s 는 status=%s 를 %s 내림차순으로 조회해 converter 결과를 돌려준다', async (context, fn, status, orderField) => {
    h.getDocs.mockImplementation(async () =>
      convertedDocs([
        { id: 'a', data: { name: 'A기관', status, applicantUid: 'u1' } },
        { id: 'b', data: { name: 'B기관', status, applicantUid: 'u2' } },
      ])
    );

    const list = await fn();

    const q = h.getDocs.mock.calls[0][0] as unknown[];
    expect(q[0]).toMatchObject({ col: 'organizations' });
    expect(q[0]).toHaveProperty('converter');
    expect(q).toContainEqual({ where: ['status', '==', status] });
    expect(q).toContainEqual({ orderBy: [orderField, 'desc'] });
    expect(list.map((o) => o.id)).toEqual(['a', 'b']);
    expect(list[0]).toMatchObject({ name: 'A기관', status });

    h.getDocs.mockRejectedValue(boom);
    await expect(fn()).rejects.toBe(boom);
    expect(h.captureError).toHaveBeenCalledWith(boom, { context });
  });

  it('목록 중 손상된 문서가 있어도 나머지와 함께 폴백값으로 돌려준다', async () => {
    h.getDocs.mockImplementation(async () =>
      convertedDocs([
        { id: 'ok', data: { name: '정상기관', status: 'approved', applicantUid: 'u1' } },
        { id: 'bad', data: { name: ['배열'], status: 42, deletedAt: 'not-a-date' } },
      ])
    );

    const list = await getApprovedOrganizations();

    expect(list).toHaveLength(2);
    expect(list[1]).toMatchObject({ id: 'bad', name: '', status: 'pending', applicantUid: '', deletedAt: null });
  });
});

describe('approveOrganization', () => {
  it('승인·코드 발급을 서버 콜러블(approveOrganization)에 맡기고 발급된 코드를 돌려준다', async () => {
    h.callable.mockResolvedValue({ data: { inviteCode: 'K7XQ2M', inviteCodeIssuedAtMs: 1 } });

    const code = await approveOrganization('org-1');

    expect(h.httpsCallable).toHaveBeenCalledWith('functions-instance', 'approveOrganization');
    expect(h.callable).toHaveBeenCalledWith({ orgId: 'org-1' });
    expect(code).toBe('K7XQ2M');
    expect(h.updateDoc).not.toHaveBeenCalled();
  });

  it('실패는 보고 후 던진다', async () => {
    h.callable.mockRejectedValue(boom);
    await expect(approveOrganization('org-1')).rejects.toBe(boom);
    expect(h.captureError).toHaveBeenCalledWith(boom, { context: 'approveOrganization', orgId: 'org-1' });
  });
});

describe('rejectOrganization', () => {
  it('status=rejected 와 반려 사유 코드·상세(trim)를 기록한다 — 알림톡 문구의 재료', async () => {
    await rejectOrganization('org-1', 'document_unclear', '  사본이 흐립니다  ');

    const [ref, data] = h.updateDoc.mock.calls[0];
    expect(ref).toMatchObject({ path: 'organizations/org-1' });
    expect(data).toEqual({
      status: 'rejected',
      rejectedAt: expect.any(Date),
      rejectionReasonCode: 'document_unclear',
      rejectionReasonDetail: '사본이 흐립니다',
    });
  });

  it.each([[undefined], ['   ']])('상세 사유가 %j 이면 빈 문자열로 기록한다', async (detail) => {
    await rejectOrganization('org-1', 'etc', detail);
    expect(h.updateDoc.mock.calls[0][1]).toMatchObject({ rejectionReasonCode: 'etc', rejectionReasonDetail: '' });
  });

  it('실패는 보고 후 던진다 (호출측은 알림톡을 보내지 않아야 한다)', async () => {
    h.updateDoc.mockRejectedValue(boom);
    await expect(rejectOrganization('org-1', 'duplicate')).rejects.toBe(boom);
    expect(h.captureError).toHaveBeenCalledWith(boom, { context: 'rejectOrganization', orgId: 'org-1' });
  });
});

describe('sendOrgRejectionAlimtalk', () => {
  it('orgId 만 sendRejectionAlimtalk 콜러블로 보내고 결과를 그대로 돌려준다', async () => {
    h.callable.mockResolvedValue({ data: { success: false, message: '발송 실패' } });

    const result = await sendOrgRejectionAlimtalk('org-1');

    expect(h.httpsCallable).toHaveBeenCalledWith('functions-instance', 'sendRejectionAlimtalk');
    // 사유는 서버가 문서에서 읽는다 — 다시 넘기지 않는다
    expect(h.callable).toHaveBeenCalledWith({ orgId: 'org-1' });
    // 발송 실패는 예외가 아니라 { success: false } 로 돌아온다
    expect(result).toEqual({ success: false, message: '발송 실패' });
  });
});

describe('orgConverter.toFirestore', () => {
  it('저장 시 id 필드는 문서 본문에서 빠진다', async () => {
    // 모듈 로드 시 converter 가 잡혀 있도록 한 번 조회
    h.getDoc.mockResolvedValue({ exists: () => false });
    await getOrganization('org-1');
    expect(orgConverter().toFirestore({ id: 'org-1', name: '복지관' })).toEqual({ name: '복지관' });
  });
});
