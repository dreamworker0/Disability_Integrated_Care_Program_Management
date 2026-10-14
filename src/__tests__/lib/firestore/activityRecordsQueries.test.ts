import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

/**
 * activityRecordsQueries 의 읽기 계약 검증.
 *
 * 핵심은 조직 격리(AGENTS_SHARED.md §4) — 모든 쿼리가 `orgId == 요청 기관` 필터를 걸고,
 * 단건 조회는 규칙이 회귀해도 다른 기관 문서를 돌려주지 않는지 코드 레벨에서 고정한다.
 * 월 델타 동기화(monthlySync)는 별도 테스트가 있으므로 여기서는 mock 으로 대체하고
 * 「어떤 옵션으로 위임하는지 + 표시 순서 재정렬」만 본다.
 */
type Constraint =
  | { type: 'where'; f: string; op: string; v: unknown }
  | { type: 'orderBy'; f: string; dir?: string }
  | { type: 'limit'; n: number }
  | { type: 'startAfter'; cursor: unknown };
type FakeQuery = { col: string; constraints: Constraint[] };

const mockGetDocs = vi.fn();
const mockGetDocsFromCache = vi.fn();
const mockGetDoc = vi.fn();
const mockGetCount = vi.fn();

vi.mock('firebase/firestore', () => ({
  collection: vi.fn((_db: unknown, col: string) => ({ col })),
  doc: vi.fn((_db: unknown, col: string, id: string) => ({ col, id })),
  getDocs: (...args: unknown[]) => mockGetDocs(...args),
  getDocsFromCache: (...args: unknown[]) => mockGetDocsFromCache(...args),
  getDoc: (...args: unknown[]) => mockGetDoc(...args),
  getCountFromServer: (...args: unknown[]) => mockGetCount(...args),
  query: vi.fn((ref: { col: string }, ...constraints: Constraint[]) => ({ col: ref.col, constraints })),
  where: vi.fn((f: string, op: string, v: unknown) => ({ type: 'where', f, op, v })),
  orderBy: vi.fn((f: string, dir?: string) => ({ type: 'orderBy', f, dir })),
  limit: vi.fn((n: number) => ({ type: 'limit', n })),
  startAfter: vi.fn((cursor: unknown) => ({ type: 'startAfter', cursor })),
  Timestamp: class {},
}));
vi.mock('../../../lib/firebase', () => ({ db: {} }));
const mockWarn = vi.fn();
vi.mock('../../../lib/logger', () => ({
  logger: { info: vi.fn(), warn: (...args: unknown[]) => mockWarn(...args), error: vi.fn() },
}));

const mockSyncMonth = vi.fn();
const mockPeekMonthCache = vi.fn();
vi.mock('../../../lib/firestore/monthlySync', () => ({
  syncMonth: (...args: unknown[]) => mockSyncMonth(...args),
  peekMonthCache: (...args: unknown[]) => mockPeekMonthCache(...args),
}));

import {
  getActivityRecordsByMonth,
  getMonthlyMyActivityRecords,
  getActivityRecordsByBeneficiary,
  getActivityRecordById,
  getTodayActivityCount,
  getRecentActivityRecords,
  getActivityRecordsByBeneficiariesAndDate,
  getPendingReviewRecords,
  getTodayActivities,
  getActivityRecordsPaginated,
} from '../../../lib/firestore/activityRecordsQueries';
import { ActivityRecordSchema, type ActivityRecord } from '../../../types/activityRecord';
import { localCache } from '../../../lib/localCache';
import type { QueryDocumentSnapshot } from 'firebase/firestore';

const ORG = 'org-1';

/** 스키마 기본값 위에 필요한 필드만 덮어쓴 정본 형상 레코드 */
const rec = (over: Partial<ActivityRecord>): ActivityRecord =>
  ActivityRecordSchema.parse({ orgId: ORG, ...over });

type Row = { id: string } & Record<string, unknown>;
const snapOf = (rows: Row[]) => ({
  docs: rows.map(({ id, ...data }) => ({ id, data: () => data })),
});

/** n 번째 getDocs/getDocsFromCache/getCountFromServer 호출에 넘어간 쿼리 */
const queryOf = (fn: ReturnType<typeof vi.fn>, call = 0) => fn.mock.calls[call][0] as FakeQuery;
const wheres = (q: FakeQuery) =>
  q.constraints.filter((c): c is Extract<Constraint, { type: 'where' }> => c.type === 'where').map(({ f, op, v }) => [f, op, v]);
const orders = (q: FakeQuery) =>
  q.constraints.filter((c): c is Extract<Constraint, { type: 'orderBy' }> => c.type === 'orderBy').map(({ f, dir }) => [f, dir]);
const limitOf = (q: FakeQuery) =>
  q.constraints.find((c): c is Extract<Constraint, { type: 'limit' }> => c.type === 'limit')?.n;

/** 조직 격리 계약: activityRecords 컬렉션 + orgId 등가 필터 */
const expectOrgScoped = (q: FakeQuery, orgId = ORG) => {
  expect(q.col).toBe('activityRecords');
  expect(wheres(q)).toContainEqual(['orgId', '==', orgId]);
};

beforeEach(() => {
  vi.clearAllMocks();
  mockGetDocs.mockResolvedValue(snapOf([]));
});

describe('getActivityRecordsByMonth', () => {
  beforeEach(() => {
    // 실제 localCache 를 쓰므로 테스트 간 캐시 오염을 막는다
    localCache.invalidate(`activityRecords_${ORG}_2026-06`);
  });

  it('서버 경로는 syncMonth 에 컬렉션·기관·월·스키마를 넘기고 결과를 (날짜, 이용자명) 순으로 재정렬한다', async () => {
    // syncMonth 는 (date, id) 순으로 돌려준다 — 같은 날짜 안에서 이름순이 아님
    mockSyncMonth.mockResolvedValue([
      rec({ id: 'a', date: '2026-06-02', beneficiaryName: '홍길동' }),
      rec({ id: 'b', date: '2026-06-01', beneficiaryName: '이순신' }),
      rec({ id: 'c', date: '2026-06-02', beneficiaryName: '강감찬' }),
    ]);

    const result = await getActivityRecordsByMonth(ORG, '2026-06');

    expect(mockSyncMonth).toHaveBeenCalledWith(
      expect.objectContaining({ col: 'activityRecords', orgId: ORG, yearMonth: '2026-06', schema: ActivityRecordSchema })
    );
    expect(result.map((r) => r.id)).toEqual(['b', 'c', 'a']);
    expect(mockGetDocs).not.toHaveBeenCalled();
  });

  it('서버 경로 결과는 기관·월 키로 캐시돼 재호출 시 다시 동기화하지 않는다', async () => {
    mockSyncMonth.mockResolvedValue([rec({ id: 'a', date: '2026-06-01' })]);

    await getActivityRecordsByMonth(ORG, '2026-06');
    await getActivityRecordsByMonth(ORG, '2026-06');

    expect(mockSyncMonth).toHaveBeenCalledTimes(1);
  });

  it('fromCache 이면 월 델타 캐시 히트 시 서버·SDK 캐시를 건드리지 않고 표시 순서로 돌려준다', async () => {
    mockPeekMonthCache.mockResolvedValue([
      rec({ id: 'x', date: '2026-06-03', beneficiaryName: '나' }),
      rec({ id: 'y', date: '2026-06-03', beneficiaryName: '가' }),
    ]);

    const result = await getActivityRecordsByMonth(ORG, '2026-06', { fromCache: true });

    expect(mockPeekMonthCache).toHaveBeenCalledWith(
      expect.objectContaining({ col: 'activityRecords', orgId: ORG, yearMonth: '2026-06' })
    );
    expect(result.map((r) => r.id)).toEqual(['y', 'x']);
    expect(mockGetDocsFromCache).not.toHaveBeenCalled();
    expect(mockSyncMonth).not.toHaveBeenCalled();
  });

  it('fromCache 이고 델타 캐시 미스면 SDK 캐시에서 기관·월 범위로 읽는다 (서버 미호출)', async () => {
    mockPeekMonthCache.mockResolvedValue(null);
    mockGetDocsFromCache.mockResolvedValue(snapOf([{ id: 'r1', orgId: ORG, date: '2026-06-05' }]));

    const result = await getActivityRecordsByMonth(ORG, '2026-06', { fromCache: true });

    const q = queryOf(mockGetDocsFromCache);
    expectOrgScoped(q);
    expect(wheres(q)).toEqual(
      expect.arrayContaining([
        ['date', '>=', '2026-06-01'],
        ['date', '<=', '2026-06-31'],
      ])
    );
    expect(orders(q)).toEqual([['date', undefined], ['beneficiaryName', undefined]]);
    expect(result).toHaveLength(1);
    expect(result[0].id).toBe('r1');
    expect(mockGetDocs).not.toHaveBeenCalled();
    expect(mockSyncMonth).not.toHaveBeenCalled();
  });
});

describe('기간·대상 조회 쿼리', () => {
  it('getMonthlyMyActivityRecords: 기관 + 작성자 + 월 범위, 최신 날짜순', async () => {
    mockGetDocs.mockResolvedValue(snapOf([{ id: 'm1', orgId: ORG, createdBy: 'u1', date: '2026-02-10' }]));

    const result = await getMonthlyMyActivityRecords(ORG, 'u1', '2026-02');

    const q = queryOf(mockGetDocs);
    expectOrgScoped(q);
    expect(wheres(q)).toEqual(
      expect.arrayContaining([
        ['createdBy', '==', 'u1'],
        ['date', '>=', '2026-02-01'],
        ['date', '<=', '2026-02-31'],
      ])
    );
    expect(orders(q)).toEqual([['date', 'desc']]);
    expect(result.map((r) => r.id)).toEqual(['m1']);
  });

  it('getActivityRecordsByBeneficiary: 기관 + 이용자 + 월 범위, 날짜 오름차순', async () => {
    await getActivityRecordsByBeneficiary(ORG, 'b1', '2026-03');

    const q = queryOf(mockGetDocs);
    expectOrgScoped(q);
    expect(wheres(q)).toEqual(
      expect.arrayContaining([
        ['beneficiaryId', '==', 'b1'],
        ['date', '>=', '2026-03-01'],
        ['date', '<=', '2026-03-31'],
      ])
    );
    expect(orders(q)).toEqual([['date', undefined]]);
  });

  it('getRecentActivityRecords: 기관 범위 최신 생성순, 기본 5건 제한·인자로 조정 가능', async () => {
    await getRecentActivityRecords(ORG);
    await getRecentActivityRecords(ORG, 12);

    const q0 = queryOf(mockGetDocs, 0);
    expectOrgScoped(q0);
    expect(orders(q0)).toEqual([['createdAt', 'desc']]);
    expect(limitOf(q0)).toBe(5);
    expect(limitOf(queryOf(mockGetDocs, 1))).toBe(12);
  });

  it('getPendingReviewRecords: 기관 범위의 pending_review 만, 최신순 50건 상한', async () => {
    mockGetDocs.mockResolvedValue(snapOf([{ id: 'p1', orgId: ORG, status: 'pending_review' }]));

    const result = await getPendingReviewRecords(ORG);

    const q = queryOf(mockGetDocs);
    expectOrgScoped(q);
    expect(wheres(q)).toContainEqual(['status', '==', 'pending_review']);
    expect(orders(q)).toEqual([['createdAt', 'desc']]);
    expect(limitOf(q)).toBe(50);
    expect(result[0].status).toBe('pending_review');
  });
});

describe('오늘 기준 조회 (로컬 날짜)', () => {
  beforeEach(() => {
    // 월·일 한 자리 수 → 0 패딩 계약을 함께 확인한다
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 0, 5, 9, 30));
  });
  afterEach(() => vi.useRealTimers());

  it('getTodayActivityCount: 기관 + 오늘 날짜(YYYY-MM-DD) 집계 쿼리의 count 를 돌려준다', async () => {
    mockGetCount.mockResolvedValue({ data: () => ({ count: 7 }) });

    const count = await getTodayActivityCount(ORG);

    const q = queryOf(mockGetCount);
    expectOrgScoped(q);
    expect(wheres(q)).toContainEqual(['date', '==', '2026-01-05']);
    expect(count).toBe(7);
    expect(mockGetDocs).not.toHaveBeenCalled(); // 문서 본문을 읽지 않는 집계 쿼리
  });

  it('getTodayActivities: 기관 + 오늘 날짜, 최신 생성순', async () => {
    await getTodayActivities(ORG);

    const q = queryOf(mockGetDocs);
    expectOrgScoped(q);
    expect(wheres(q)).toContainEqual(['date', '==', '2026-01-05']);
    expect(orders(q)).toEqual([['createdAt', 'desc']]);
  });
});

describe('getActivityRecordById', () => {
  it('같은 기관 문서면 파싱해 돌려준다', async () => {
    mockGetDoc.mockResolvedValue({
      id: 'r1',
      exists: () => true,
      data: () => ({ orgId: ORG, beneficiaryName: '홍길동', date: '2026-06-01' }),
    });

    const result = await getActivityRecordById(ORG, 'r1');

    expect(mockGetDoc).toHaveBeenCalledWith({ col: 'activityRecords', id: 'r1' });
    expect(result).toMatchObject({ id: 'r1', orgId: ORG, beneficiaryName: '홍길동' });
  });

  it('문서가 없으면 null', async () => {
    mockGetDoc.mockResolvedValue({ id: 'r1', exists: () => false, data: () => undefined });

    expect(await getActivityRecordById(ORG, 'r1')).toBeNull();
  });

  it('다른 기관 문서면 규칙이 통과시켜도 null 을 돌려주고 격리 경고를 남긴다', async () => {
    mockGetDoc.mockResolvedValue({
      id: 'r1',
      exists: () => true,
      data: () => ({ orgId: 'org-other', beneficiaryName: '타기관' }),
    });

    const result = await getActivityRecordById(ORG, 'r1');

    expect(result).toBeNull();
    expect(mockWarn).toHaveBeenCalledWith(expect.stringContaining('[org-isolation]'));
  });

  it('orgId 필드가 없거나 깨진 문서도 요청 기관과 다르므로 돌려주지 않는다', async () => {
    // 스키마 폴백으로 orgId 가 '' 가 되어도 「빈 값 = 통과」로 새지 않아야 한다
    mockGetDoc.mockResolvedValue({ id: 'r1', exists: () => true, data: () => ({ orgId: 123 }) });

    expect(await getActivityRecordById(ORG, 'r1')).toBeNull();
  });
});

describe('getActivityRecordsByBeneficiariesAndDate', () => {
  // 빈 배열·청크 횟수는 src/__tests__/lib/activityRecords.test.ts 가 다룬다 — 여기서는 청크 내용과 필터
  it('10명 단위로 in 청크를 나누고 각 청크에 기관·날짜 필터를 건 뒤 결과를 합친다', async () => {
    const ids = Array.from({ length: 12 }, (_, i) => `b${i}`);
    mockGetDocs
      .mockResolvedValueOnce(snapOf([{ id: 'r-a', orgId: ORG, beneficiaryId: 'b0' }]))
      .mockResolvedValueOnce(snapOf([{ id: 'r-b', orgId: ORG, beneficiaryId: 'b11' }]));

    const result = await getActivityRecordsByBeneficiariesAndDate(ORG, ids, '2026-06-01');

    const q0 = queryOf(mockGetDocs, 0);
    const q1 = queryOf(mockGetDocs, 1);
    for (const q of [q0, q1]) {
      expectOrgScoped(q);
      expect(wheres(q)).toContainEqual(['date', '==', '2026-06-01']);
      expect(orders(q)).toEqual([['createdAt', 'asc']]);
    }
    expect(wheres(q0)).toContainEqual(['beneficiaryId', 'in', ids.slice(0, 10)]);
    expect(wheres(q1)).toContainEqual(['beneficiaryId', 'in', ids.slice(10)]);
    expect(result.map((r) => r.id)).toEqual(['r-a', 'r-b']);
  });
});

describe('getActivityRecordsPaginated', () => {
  it('첫 페이지는 커서 없이 기관·월 필터 + 최신순 + pageSize, 마지막 문서를 다음 커서로 돌려준다', async () => {
    mockGetDocs.mockResolvedValue(
      snapOf([
        { id: 'p1', orgId: ORG, yearMonth: '2026-06' },
        { id: 'p2', orgId: ORG, yearMonth: '2026-06' },
      ])
    );

    const { records, lastVisible } = await getActivityRecordsPaginated(ORG, '2026-06', 2, null);

    const q = queryOf(mockGetDocs);
    expectOrgScoped(q);
    expect(wheres(q)).toContainEqual(['yearMonth', '==', '2026-06']);
    expect(orders(q)).toEqual([['createdAt', 'desc']]);
    expect(limitOf(q)).toBe(2);
    expect(q.constraints.some((c) => c.type === 'startAfter')).toBe(false);
    expect(records.map((r) => r.id)).toEqual(['p1', 'p2']);
    expect(lastVisible?.id).toBe('p2');
  });

  it('다음 페이지는 전달된 커서 뒤부터 같은 기관 필터로 읽는다', async () => {
    const cursor = { id: 'p2' } as unknown as QueryDocumentSnapshot;

    await getActivityRecordsPaginated(ORG, '2026-06', 2, cursor);

    const q = queryOf(mockGetDocs);
    expectOrgScoped(q);
    expect(q.constraints).toContainEqual({ type: 'startAfter', cursor });
    expect(limitOf(q)).toBe(2);
  });

  it('결과가 비면 lastVisible 은 null (더 불러올 페이지 없음)', async () => {
    const { records, lastVisible } = await getActivityRecordsPaginated(ORG, '2026-06', 2, null);

    expect(records).toEqual([]);
    expect(lastVisible).toBeNull();
  });
});

describe('문서 파싱 폴백 (AI_RULES.md)', () => {
  it('타입이 깨진 필드는 스키마 기본값으로 대체되고 조회는 실패하지 않는다', async () => {
    mockGetDocs.mockResolvedValue(
      snapOf([
        {
          id: 'bad',
          orgId: ORG,
          beneficiaryName: 123,      // 숫자 → ''
          date: null,                // null → ''
          paymentApproved: 'yes',    // 문자열 → false
          status: 'unknown-status',  // enum 밖 → null
        },
      ])
    );

    const [r] = await getRecentActivityRecords(ORG);

    expect(r).toMatchObject({
      id: 'bad',
      orgId: ORG,
      beneficiaryName: '',
      date: '',
      paymentApproved: false,
      status: null,
    });
  });
});
