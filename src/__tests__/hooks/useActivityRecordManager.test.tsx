/**
 * useActivityRecordManager — 활동기록 관리 화면의 상태·데이터 훅
 *
 * 고정하는 위험도 높은 흐름:
 * - 월 데이터 로드: 로딩 표시, 스냅샷(stale-while-revalidate), 실패 시 토스트, 늦게 도착한 이전 응답 무시
 * - 확인/확인취소 토글: 성공 시 즉시 반영, 실패 시 토스트 + 상태 유지, 결석 기록은 절대 덮어쓰지 않음
 * - 공통 프로그램(일정 삽입): 입력 검증, 분류표 미등록 프로그램은 분류 지정 모달을 먼저 띄움,
 *   겹친 기록 분할 쓰기 + 즉시 반영, 쓰기 실패 시 토스트·모달 유지, 감사 로그 실패는 성공으로 처리
 *
 * 달력 뷰·팝오버·주말 설정 하위 훅과 분할 계산(commonProgramInsert)은 실제 구현을 쓰고,
 * Firestore 경계(lib/firestore/*)와 토스트만 모킹한다.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter } from 'react-router-dom';
import type { ActivityRecord } from '../../types/activityRecord';
import type { ActivityPlan } from '../../types/activityPlan';
import type { Beneficiary } from '../../types/beneficiary';
import type { ClassMatching } from '../../types/classMatching';
import type { Program } from '../../types/program';
import type { User } from '../../types/user';
import type { MonthlyOrgData } from '../../lib/firestore/monthlyOrgData';

// ── 인증: 렌더마다 같은 참조여야 한다 (의존성 배열 → 무한 리렌더 방지) ──
const withOrg = { userData: { uid: 'admin-1', name: '관리자', organizationId: 'org1' } };
const withoutOrg = { userData: { uid: 'admin-1', name: '관리자', organizationId: null } };
let authValue: typeof withOrg | typeof withoutOrg = withOrg;
vi.mock('../../hooks/useAuth', () => ({ useAuth: () => authValue }));

// ── 월 데이터 일괄 페칭 ──
const mockFetchMonthlyOrgData = vi.fn();
const mockPeekMonthlyOrgData = vi.fn();
vi.mock('../../lib/firestore/monthlyOrgData', () => ({
  fetchMonthlyOrgData: (...args: unknown[]) => mockFetchMonthlyOrgData(...args),
  peekMonthlyOrgData: (...args: unknown[]) => mockPeekMonthlyOrgData(...args),
}));

// ── 활동기록 실시간 구독 + CRUD ──
let subscribedRecords: ActivityRecord[] = [];
const mockConfirm = vi.fn();
const mockUnconfirm = vi.fn();
const mockAddRecord = vi.fn();
const mockUpdateRecord = vi.fn();
const mockDeleteRecord = vi.fn();
// 일정 삽입은 applyActivityRecordChangesBatch 한 번으로 원자 커밋한다. 테스트에서는 묶음을 위 개별 목으로
// 풀어 기존 단언(어떤 기록을 어떻게 쓰는지)을 그대로 쓰고, 하나라도 실패하면 전체가 실패한 것으로 돌려준다.
type ChangeUnit = { deletes: string[]; updates: { id: string; data: unknown }[]; creates: unknown[] };
const mockApplyBatch = vi.fn(async (orgId: string, uid: string, units: ChangeUnit[]) => {
  const ids: string[][] = [];
  for (const u of units) {
    for (const id of u.deletes) await mockDeleteRecord(id);
    for (const { id, data } of u.updates) await mockUpdateRecord(id, data);
    const created: string[] = [];
    for (const data of u.creates) created.push(await mockAddRecord(orgId, uid, data));
    ids.push(created);
  }
  return ids;
});
vi.mock('../../lib/firestore/activityRecords', () => ({
  subscribeActivityRecordsByMonth: (_orgId: string, _ym: string, cb: (r: ActivityRecord[]) => void) => {
    cb(subscribedRecords);
    return () => {};
  },
  confirmActivityRecord: (...args: unknown[]) => mockConfirm(...args),
  unconfirmActivityRecord: (...args: unknown[]) => mockUnconfirm(...args),
  addActivityRecord: (...args: unknown[]) => mockAddRecord(...args),
  updateActivityRecord: (...args: unknown[]) => mockUpdateRecord(...args),
  deleteActivityRecord: (...args: unknown[]) => mockDeleteRecord(...args),
  applyActivityRecordChangesBatch: (...args: Parameters<typeof mockApplyBatch>) => mockApplyBatch(...args),
}));

// ── 이용자 목록 (참조 고정) ──
const beneficiaries = [
  { id: 'b1', name: '홍길동', isActive: true },
  { id: 'b2', name: '김철수', isActive: true },
  { id: 'b3', name: '이영희', isActive: true },
] as Beneficiary[];
const beneficiariesValue = { beneficiaries, loading: false };
vi.mock('../../hooks/firestore/useBeneficiaries', () => ({ useBeneficiaries: () => beneficiariesValue }));

vi.mock('../../lib/firestore/scheduleSettings', () => ({ getScheduleSettings: vi.fn(async () => []) }));

const mockAddProgramChangeLog = vi.fn();
vi.mock('../../lib/firestore/programChangeLogs', () => ({
  addProgramChangeLog: (...args: unknown[]) => mockAddProgramChangeLog(...args),
}));

const mockGetPrograms = vi.fn();
vi.mock('../../lib/firestore/programs', () => ({ getPrograms: (...args: unknown[]) => mockGetPrograms(...args) }));

const mockToastSuccess = vi.fn();
const mockToastError = vi.fn();
vi.mock('../../lib/toast', () => ({
  default: {
    success: (...args: unknown[]) => mockToastSuccess(...args),
    error: (...args: unknown[]) => mockToastError(...args),
  },
}));

vi.mock('../../lib/logger', () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }));

import { useActivityRecordManager } from '../../hooks/useActivityRecordManager';

// ── 픽스처 ──
const DATE = '2026-03-10';

const rec = (r: Partial<ActivityRecord>) => ({
  orgId: 'org1', date: DATE, status: 'pending_review', programCategory: '', ...r,
}) as ActivityRecord;

const plan = (p: Partial<ActivityPlan>) => ({ orgId: 'org1', date: DATE, ...p }) as ActivityPlan;

const classMatchings = [
  { id: 'm1', beneficiaryId: 'b1', group: 'A반' },
  { id: 'm2', beneficiaryId: 'b2', group: 'A반' },
  { id: 'm3', beneficiaryId: 'b3', group: 'B반' },
] as ClassMatching[];

const serverData = (over: Partial<MonthlyOrgData> = {}): MonthlyOrgData => ({
  plans: [],
  templates: [],
  monthlyActivities: [],
  classMatchings,
  organization: null,
  members: [],
  holidays: {},
  programs: [{ id: 'p1', subCategory: '미술' }] as Program[],
  ...over,
});

const wrapper = ({ children }: { children: ReactNode }) => (
  <MemoryRouter initialEntries={['/admin/activity-records?month=2026-03']}>{children}</MemoryRouter>
);

/** 첫 로드가 끝난 훅 */
async function renderReady(data: MonthlyOrgData = serverData()) {
  mockFetchMonthlyOrgData.mockResolvedValueOnce(data);
  const view = renderHook(() => useActivityRecordManager(), { wrapper });
  await waitFor(() => expect(view.result.current.loading).toBe(false));
  await waitFor(() => expect(view.result.current.classMatchings).toHaveLength(data.classMatchings?.length ?? 0));
  return view;
}

function deferred<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

beforeEach(() => {
  vi.clearAllMocks();
  authValue = withOrg;
  subscribedRecords = [];
  mockPeekMonthlyOrgData.mockReturnValue(null);
  mockAddProgramChangeLog.mockResolvedValue('log-1');
  mockConfirm.mockResolvedValue(undefined);
  mockUnconfirm.mockResolvedValue(undefined);
  mockUpdateRecord.mockResolvedValue(undefined);
  mockDeleteRecord.mockResolvedValue(undefined);
  let seq = 0;
  mockAddRecord.mockImplementation(async () => `new-${++seq}`);
});

// ───────────────────────────────────────────────────────────
describe('월 데이터 로드', () => {
  it('URL 의 달로 기관 데이터를 불러오고, 기록은 실시간 구독이 맡으므로 일괄 페칭에서 뺀다', async () => {
    await renderReady();

    expect(mockFetchMonthlyOrgData).toHaveBeenCalledTimes(1);
    const [orgId, ym, opts] = mockFetchMonthlyOrgData.mock.calls[0];
    expect(orgId).toBe('org1');
    expect(ym).toBe('2026-03');
    expect(opts.records).toBeFalsy();
    expect(opts).toMatchObject({ plans: true, classMatchings: true, programs: true });
  });

  it('스냅샷이 없으면 로딩을 표시했다가, 받은 데이터를 반영하고 로딩을 끈다', async () => {
    const d = deferred<MonthlyOrgData>();
    mockFetchMonthlyOrgData.mockReturnValueOnce(d.promise);
    const { result } = renderHook(() => useActivityRecordManager(), { wrapper });

    await waitFor(() => expect(result.current.loading).toBe(true));

    await act(async () => {
      d.resolve(serverData({
        members: [
          { uid: 'e1', name: '재직' } as User,
          { uid: 'e2', name: '비활성', disabledAt: '2026-01-01' } as unknown as User,
        ],
        holidays: { '2026-03-01': '삼일절' },
        plans: [
          plan({ id: 'p-late', startTime: '13:00', timeSlot: '오후1' }),
          plan({ id: 'p-b', startTime: '09:00', timeSlot: '오전' }),
          plan({ id: 'p-a', startTime: '09:00', timeSlot: '오전송영' }),
        ],
      }));
    });

    expect(result.current.loading).toBe(false);
    // 비활성(disabledAt) 직원은 빠진다
    expect(result.current.employees.map(e => e.uid)).toEqual(['e1']);
    expect(result.current.holidays).toEqual({ '2026-03-01': '삼일절' });
    // 시작 시각 → 시간대 이름 순으로 정렬된다
    expect(result.current.plans.map(p => p.id)).toEqual(['p-b', 'p-a', 'p-late']);
  });

  it('스냅샷이 있으면 스피너 없이 즉시 그리고, 서버 응답이 오면 덮어쓴다', async () => {
    mockPeekMonthlyOrgData.mockReturnValue(serverData({ holidays: { '2026-03-01': '스냅샷' } }));
    const d = deferred<MonthlyOrgData>();
    mockFetchMonthlyOrgData.mockReturnValueOnce(d.promise);

    const { result } = renderHook(() => useActivityRecordManager(), { wrapper });

    await waitFor(() => expect(result.current.holidays).toEqual({ '2026-03-01': '스냅샷' }));
    expect(result.current.loading).toBe(false);

    await act(async () => { d.resolve(serverData({ holidays: { '2026-03-01': '서버' } })); });
    expect(result.current.holidays).toEqual({ '2026-03-01': '서버' });
  });

  it('로드가 실패하면 오류 토스트를 띄우고 로딩을 끈다 (화면은 빈 상태로 유지)', async () => {
    mockFetchMonthlyOrgData.mockRejectedValueOnce(Object.assign(new Error('denied'), { code: 'permission-denied' }));

    const { result } = renderHook(() => useActivityRecordManager(), { wrapper });

    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(mockToastError).toHaveBeenCalledWith('데이터를 불러오지 못했습니다.');
    expect(result.current.plans).toEqual([]);
    expect(result.current.classMatchings).toEqual([]);
  });

  it('늦게 도착한 이전 응답은 최신 상태를 덮어쓰지 않는다 (실패도 토스트를 띄우지 않는다)', async () => {
    const first = deferred<MonthlyOrgData>();
    mockFetchMonthlyOrgData.mockReturnValueOnce(first.promise);
    const { result } = renderHook(() => useActivityRecordManager(), { wrapper });
    await waitFor(() => expect(mockFetchMonthlyOrgData).toHaveBeenCalledTimes(1));

    // 외부(일괄 업로드 onSuccess 등)에서 다시 불러온 최신 응답이 먼저 도착
    mockFetchMonthlyOrgData.mockResolvedValueOnce(serverData({ holidays: { latest: '최신' } }));
    await act(async () => { await result.current.fetchData(); });
    expect(result.current.holidays).toEqual({ latest: '최신' });
    expect(result.current.loading).toBe(false);

    // 이전 요청이 뒤늦게 실패해도 토스트를 띄우거나 로딩을 다시 켜지 않는다
    await act(async () => { first.reject(new Error('stale failure')); });
    expect(result.current.holidays).toEqual({ latest: '최신' });
    expect(result.current.loading).toBe(false);
    expect(mockToastError).not.toHaveBeenCalled();
  });

  it('늦게 도착한 이전 성공 응답도 최신 상태를 덮어쓰지 않는다', async () => {
    const first = deferred<MonthlyOrgData>();
    mockFetchMonthlyOrgData.mockReturnValueOnce(first.promise);
    const { result } = renderHook(() => useActivityRecordManager(), { wrapper });
    await waitFor(() => expect(mockFetchMonthlyOrgData).toHaveBeenCalledTimes(1));

    mockFetchMonthlyOrgData.mockResolvedValueOnce(serverData({ holidays: { latest: '최신' } }));
    await act(async () => { await result.current.fetchData(); });

    await act(async () => { first.resolve(serverData({ holidays: { stale: '이전 응답' } })); });
    expect(result.current.holidays).toEqual({ latest: '최신' });
  });

  it('외부 재조회(fetchData)는 mutation 이전 스냅샷을 다시 그리지 않는다', async () => {
    const { result } = await renderReady(serverData({ holidays: { v: '서버1' } }));

    // 이제 스냅샷은 mutation 이전 데이터라고 가정
    mockPeekMonthlyOrgData.mockReturnValue(serverData({ holidays: { v: '옛 스냅샷' } }));
    const d = deferred<MonthlyOrgData>();
    mockFetchMonthlyOrgData.mockReturnValueOnce(d.promise);

    let pending!: Promise<void>;
    act(() => { pending = result.current.fetchData(); });
    expect(result.current.holidays).toEqual({ v: '서버1' });

    await act(async () => { d.resolve(serverData({ holidays: { v: '서버2' } })); await pending; });
    expect(result.current.holidays).toEqual({ v: '서버2' });
  });

  it('기관이 없는 사용자는 페칭하지 않는다', async () => {
    authValue = withoutOrg;
    const { result } = renderHook(() => useActivityRecordManager(), { wrapper });

    await act(async () => { await result.current.fetchData(); });

    expect(mockFetchMonthlyOrgData).not.toHaveBeenCalled();
    expect(result.current.loading).toBe(false);
  });
});

// ───────────────────────────────────────────────────────────
describe('확인/확인취소 토글', () => {
  beforeEach(() => {
    subscribedRecords = [
      rec({ id: 'r-pending', beneficiaryId: 'b1', status: 'pending_review' }),
      rec({ id: 'r-done', beneficiaryId: 'b2', status: 'completed' }),
      rec({ id: 'r-absent', beneficiaryId: 'b3', status: 'absent' }),
    ];
  });

  const statusOf = (records: ActivityRecord[], id: string) => records.find(r => r.id === id)?.status;

  it('확인 대기 기록을 확인 처리하고 즉시 반영한다', async () => {
    const { result } = await renderReady();
    expect(result.current.pendingReviewCount).toBe(1);

    await act(async () => { await result.current.handlePopoverToggleConfirm('r-pending', 'pending_review'); });

    expect(mockConfirm).toHaveBeenCalledWith('r-pending');
    expect(statusOf(result.current.records, 'r-pending')).toBe('completed');
    expect(result.current.pendingReviewCount).toBe(0);
    expect(mockToastSuccess).toHaveBeenCalledWith('확인 처리되었습니다.');
  });

  it('확인된 기록은 확인 취소해 확인 대기로 되돌린다', async () => {
    const { result } = await renderReady();

    await act(async () => { await result.current.handlePopoverToggleConfirm('r-done', 'completed'); });

    expect(mockUnconfirm).toHaveBeenCalledWith('r-done');
    expect(mockConfirm).not.toHaveBeenCalled();
    expect(statusOf(result.current.records, 'r-done')).toBe('pending_review');
    expect(mockToastSuccess).toHaveBeenCalledWith('확인이 취소되었습니다.');
  });

  it('저장이 실패하면 오류 토스트를 띄우고 상태를 바꾸지 않는다', async () => {
    mockConfirm.mockRejectedValueOnce(Object.assign(new Error('denied'), { code: 'permission-denied' }));
    const { result } = await renderReady();

    await act(async () => { await result.current.handlePopoverToggleConfirm('r-pending', 'pending_review'); });

    expect(mockToastError).toHaveBeenCalledWith('상태 변경에 실패했습니다.');
    expect(mockToastSuccess).not.toHaveBeenCalled();
    expect(statusOf(result.current.records, 'r-pending')).toBe('pending_review');
  });

  it.each([
    ['호출자가 absent 를 넘긴 경우', 'absent'],
    ['호출자가 다른 상태를 넘겨도 실제 기록이 결석인 경우', 'pending_review'],
  ])('결석 기록은 확인 처리하지 않는다 — %s', async (_name, passedStatus) => {
    const { result } = await renderReady();

    await act(async () => { await result.current.handlePopoverToggleConfirm('r-absent', passedStatus); });

    expect(mockConfirm).not.toHaveBeenCalled();
    expect(mockUnconfirm).not.toHaveBeenCalled();
    expect(statusOf(result.current.records, 'r-absent')).toBe('absent');
  });
});

// ───────────────────────────────────────────────────────────
describe('공통 프로그램(일정 삽입)', () => {
  const params = {
    date: DATE, group: 'A반', startTime: '10:00', endTime: '11:00', program: '미술', reason: '외부 강사',
  };

  beforeEach(() => {
    // b1: 09~12 산책 기록이 삽입 창(10~11)과 겹친다 → 분할. b2: 그 날 기록 없음 → 신규 생성.
    subscribedRecords = [
      rec({ id: 'r1', beneficiaryId: 'b1', timeSlot: '오전', startTime: '09:00', endTime: '12:00', programCategory: '산책' }),
    ];
  });

  it.each([
    ['시작이 종료보다 늦음', { startTime: '12:00', endTime: '11:00' }],
    ['시작 = 종료', { startTime: '10:00', endTime: '10:00' }],
    ['프로그램명이 공백', { program: '   ' }],
    ['시간 미입력', { startTime: '' }],
  ])('입력이 잘못되면(%s) 쓰지 않고 안내한다', async (_name, over) => {
    const { result } = await renderReady();

    await act(async () => { await result.current.handleCommonProgramSubmit({ ...params, ...over }); });

    expect(mockToastError).toHaveBeenCalledWith('시작·종료 시간과 프로그램명을 올바르게 입력하세요.');
    expect(mockAddRecord).not.toHaveBeenCalled();
    expect(mockUpdateRecord).not.toHaveBeenCalled();
    expect(mockDeleteRecord).not.toHaveBeenCalled();
  });

  it('반 구성원이 없으면 쓰지 않고 안내한다', async () => {
    const { result } = await renderReady();

    await act(async () => { await result.current.handleCommonProgramSubmit({ ...params, group: '없는반' }); });

    expect(mockToastError).toHaveBeenCalledWith('반 구성원이 없습니다.');
    expect(mockAddRecord).not.toHaveBeenCalled();
  });

  it('미리보기는 반 구성원별로 분할/신규 여부를 이름순으로 보여준다', async () => {
    const { result } = await renderReady();

    const preview = result.current.getCommonProgramInsertPreview('A반', DATE, '10:00', '11:00', '미술');

    expect(preview.map(p => [p.name, p.kind])).toEqual([['김철수', 'create'], ['홍길동', 'split']]);
    expect(result.current.getCommonProgramInsertPreview('A반', DATE, '11:00', '10:00', '미술')).toEqual([]);
  });

  it('겹친 기록을 쪼개 쓰고, 화면에 즉시 반영하고, 감사 로그를 남긴 뒤 모달을 닫는다', async () => {
    const { result } = await renderReady();
    act(() => result.current.setIsCommonProgramModalOpen(true));

    await act(async () => { await result.current.handleCommonProgramSubmit(params); });

    // b1 의 09~12 기록은 앞 잔여(09~10)로 줄이고, 뒤 잔여(11~12)는 새로 만든다
    expect(mockUpdateRecord).toHaveBeenCalledTimes(1);
    expect(mockUpdateRecord).toHaveBeenCalledWith('r1', expect.objectContaining({
      startTime: '09:00', endTime: '10:00', programCategory: '산책', timeSlot: '오전',
    }));
    expect(mockDeleteRecord).not.toHaveBeenCalled();
    const created = mockAddRecord.mock.calls.map(([orgId, uid, data]) =>
      [orgId, uid, data.beneficiaryId, data.startTime, data.endTime, data.programCategory]);
    expect(created).toEqual(expect.arrayContaining([
      ['org1', 'admin-1', 'b1', '10:00', '11:00', '미술'],
      ['org1', 'admin-1', 'b1', '11:00', '12:00', '산책'],
      ['org1', 'admin-1', 'b2', '10:00', '11:00', '미술'],
    ]));
    expect(created).toHaveLength(3);

    // 실시간 스냅샷을 기다리지 않고 바로 반영된다
    const r1 = result.current.records.find(r => r.id === 'r1');
    expect([r1?.startTime, r1?.endTime]).toEqual(['09:00', '10:00']);
    expect(result.current.records).toHaveLength(4);

    expect(mockAddProgramChangeLog).toHaveBeenCalledWith('org1', expect.objectContaining({
      date: DATE, yearMonth: '2026-03', group: 'A반', newProgram: '미술', affectedCount: 2, changedByUid: 'admin-1',
    }));
    expect(mockToastSuccess).toHaveBeenCalledWith('2명에게 10:00~11:00 미술 일정을 적용했습니다.');
    expect(result.current.isCommonProgramModalOpen).toBe(false);
  });

  it('모든 구성원의 삭제·수정·생성을 한 번의 원자 배치로 보낸다(일부만 반영되지 않게)', async () => {
    const { result } = await renderReady();

    await act(async () => { await result.current.handleCommonProgramSubmit(params); });

    expect(mockApplyBatch).toHaveBeenCalledTimes(1);
    const [orgId, uid, units] = mockApplyBatch.mock.calls[0];
    expect([orgId, uid]).toEqual(['org1', 'admin-1']);
    // 구성원(b1·b2)마다 한 묶음
    expect(units).toHaveLength(2);
    expect(units.flatMap(u => u.creates)).toHaveLength(3);
  });

  it('창에 완전히 포함된 기록은 지우고 삽입 블록이 대체한다', async () => {
    subscribedRecords = [
      rec({ id: 'r-in', beneficiaryId: 'b1', timeSlot: '오전', startTime: '10:00', endTime: '11:00', programCategory: '산책' }),
    ];
    const { result } = await renderReady();

    await act(async () => { await result.current.handleCommonProgramSubmit(params); });

    expect(mockDeleteRecord).toHaveBeenCalledWith('r-in');
    expect(result.current.records.find(r => r.id === 'r-in')).toBeUndefined();
  });

  it('쓰기가 실패하면 오류 토스트를 띄우고, 모달을 열어 두고, 화면 기록·감사 로그를 건드리지 않는다', async () => {
    mockUpdateRecord.mockRejectedValueOnce(Object.assign(new Error('denied'), { code: 'permission-denied' }));
    const { result } = await renderReady();
    act(() => result.current.setIsCommonProgramModalOpen(true));
    const before = result.current.records;

    await act(async () => { await result.current.handleCommonProgramSubmit(params); });

    expect(mockToastError).toHaveBeenCalledWith('일정 적용에 실패했습니다.');
    expect(mockToastSuccess).not.toHaveBeenCalled();
    expect(result.current.isCommonProgramModalOpen).toBe(true);
    expect(result.current.records).toBe(before);
    expect(mockAddProgramChangeLog).not.toHaveBeenCalled();
  });

  it('감사 로그 기록이 실패해도 변경은 성공으로 안내한다', async () => {
    mockAddProgramChangeLog.mockRejectedValueOnce(new Error('log failed'));
    const { result } = await renderReady();
    act(() => result.current.setIsCommonProgramModalOpen(true));

    await act(async () => { await result.current.handleCommonProgramSubmit(params); });

    expect(mockToastSuccess).toHaveBeenCalledTimes(1);
    expect(mockToastError).not.toHaveBeenCalled();
    expect(result.current.isCommonProgramModalOpen).toBe(false);
  });

  it('분류표에 없는 프로그램이면 쓰기 전에 분류 지정 모달을 먼저 띄우고, 지정 후 콜백으로 적용한다', async () => {
    const { result } = await renderReady();

    await act(async () => { await result.current.handleCommonProgramSubmit({ ...params, program: ' 도예 ' }); });

    expect(mockAddRecord).not.toHaveBeenCalled();
    expect(mockUpdateRecord).not.toHaveBeenCalled();
    expect(result.current.newProgramModalOpen).toBe(true);
    expect(result.current.pendingNewPrograms.map(p => p.subCategory)).toEqual(['도예']);
    expect(result.current.submitCallback).toBeTypeOf('function');

    await act(async () => { await result.current.submitCallback?.(); });

    expect(mockAddRecord).toHaveBeenCalled();
    expect(mockAddRecord.mock.calls.every(([, , data]) => data.status === 'completed')).toBe(true);
    expect(mockToastSuccess).toHaveBeenCalledWith('2명에게 10:00~11:00 도예 일정을 적용했습니다.');
  });

  it('신규 프로그램 등록 뒤에는 분류표를 다시 읽어 같은 프로그램을 더 이상 미등록으로 보지 않는다', async () => {
    const { result } = await renderReady();
    mockGetPrograms.mockResolvedValueOnce([{ id: 'p1', subCategory: '미술' }, { id: 'p2', subCategory: '도예' }]);

    await act(async () => { result.current.handleNewProgramSuccess(); });
    await waitFor(() => expect(mockGetPrograms).toHaveBeenCalledWith('org1'));

    await act(async () => { await result.current.handleCommonProgramSubmit({ ...params, program: '도예' }); });

    expect(result.current.newProgramModalOpen).toBe(false);
    expect(mockAddRecord).toHaveBeenCalled();
  });
});
