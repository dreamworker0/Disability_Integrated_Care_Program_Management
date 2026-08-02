import { describe, it, expect, vi, beforeEach } from 'vitest';

/**
 * ADR-0003 으로 useVoucherUpload 의 직접 쿼리를 도메인 계층으로 옮긴 함수들의 계약 검증.
 *
 * 이 화면은 로그인·실데이터가 필요해 mock E2E 로는 닿지 않고, 훅 자체도 Firestore 를
 * 직접 부르지 않게 됐으므로 도메인 함수 쪽에서 계약을 고정한다.
 */
const mockDelete = vi.fn();
const mockCommit = vi.fn().mockResolvedValue(undefined);
const mockGetDocs = vi.fn();

vi.mock('firebase/firestore', () => ({
  collection: vi.fn(() => 'col-ref'),
  doc: vi.fn((_db: unknown, _col: string, id: string) => ({ id })),
  getDocs: (...args: unknown[]) => mockGetDocs(...args),
  writeBatch: vi.fn(() => ({ delete: mockDelete, commit: mockCommit })),
  query: vi.fn((...args: unknown[]) => args),
  where: vi.fn((f: string, _op: string, v: unknown) => ({ f, v })),
  serverTimestamp: vi.fn(() => 'ts'),
  Timestamp: class {},
}));
vi.mock('../../../lib/firebase', () => ({ db: {} }));
vi.mock('../../../lib/logger', () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));

import {
  getVoucherPaymentStats,
  deleteVoucherPaymentsByIds,
  getVoucherHours,
} from '../../../lib/firestore/voucherPayments';

const docsOf = (rows: unknown[]) => ({ size: rows.length, docs: rows.map((data) => ({ data: () => data })) });

describe('getVoucherPaymentStats', () => {
  beforeEach(() => vi.clearAllMocks());

  it('승인일시 최소·최대와 고유 대상자 수를 집계한다', async () => {
    mockGetDocs.mockResolvedValue(
      docsOf([
        { approvedAt: '2026-03-05 10:00:00', beneficiaryName: '홍길동' },
        { approvedAt: '2026-01-02 09:00:00', beneficiaryName: '이순신' },
        { approvedAt: '2026-05-30 18:00:00', beneficiaryName: '홍길동' },
      ])
    );

    const stats = await getVoucherPaymentStats('org-1');

    expect(stats.startDate).toBe('2026-01-02 09:00:00');
    expect(stats.endDate).toBe('2026-05-30 18:00:00');
    expect(stats.totalCount).toBe(3);
    expect(stats.uniqueBeneficiaries).toBe(2); // 홍길동 중복 제거
  });

  it('문서가 없으면 날짜를 - 로 돌려준다', async () => {
    mockGetDocs.mockResolvedValue(docsOf([]));

    const stats = await getVoucherPaymentStats('org-1');

    expect(stats).toEqual({ startDate: '-', endDate: '-', totalCount: 0, uniqueBeneficiaries: 0 });
  });

  it('approvedAt·beneficiaryName 이 문자열이 아니거나 비어 있으면 집계에서 제외한다', async () => {
    // Firestore 문서에는 무엇이든 들어올 수 있다 — as 캐스트 없이 런타임 타입을 확인하는지 검증
    mockGetDocs.mockResolvedValue(
      docsOf([
        { approvedAt: 12345, beneficiaryName: '홍길동' },   // 숫자 → 날짜 집계 제외
        { approvedAt: '', beneficiaryName: '' },             // 빈 문자열 → 양쪽 제외
        { approvedAt: '2026-02-01 00:00:00' },               // 이름 없음
        { beneficiaryName: null },                           // null
      ])
    );

    const stats = await getVoucherPaymentStats('org-1');

    expect(stats.startDate).toBe('2026-02-01 00:00:00');
    expect(stats.endDate).toBe('2026-02-01 00:00:00');
    expect(stats.totalCount).toBe(4); // 전체 건수는 문서 수 그대로
    expect(stats.uniqueBeneficiaries).toBe(1);
  });
});

describe('deleteVoucherPaymentsByIds', () => {
  beforeEach(() => vi.clearAllMocks());

  it('id 마다 delete 를 걸고 삭제 건수를 돌려준다', async () => {
    const count = await deleteVoucherPaymentsByIds(['a', 'b', 'c']);

    expect(count).toBe(3);
    expect(mockDelete).toHaveBeenCalledTimes(3);
    expect(mockDelete).toHaveBeenCalledWith({ id: 'a' });
    expect(mockCommit).toHaveBeenCalledTimes(1);
  });

  it('청크 상한(250)을 넘으면 배치를 나눠 커밋한다', async () => {
    const ids = Array.from({ length: 251 }, (_, i) => `id-${i}`);

    const count = await deleteVoucherPaymentsByIds(ids);

    expect(count).toBe(251);
    expect(mockCommit).toHaveBeenCalledTimes(2);
  });

  it('빈 배열이면 커밋하지 않는다', async () => {
    const count = await deleteVoucherPaymentsByIds([]);

    expect(count).toBe(0);
    expect(mockCommit).not.toHaveBeenCalled();
  });
});

describe('getVoucherHours', () => {
  // 저장 형상이 두 갈래인 것을 UI 가 몰라도 되게 흡수하는 함수 (ADR-0003)
  it('정본 형상(totalMinutes, 분)을 시간으로 환산한다', () => {
    expect(getVoucherHours({ totalMinutes: 270, usedHours: undefined })).toBe(4.5);
  });

  it('파서 형상(usedHours, 시간)은 그대로 시간으로 쓴다', () => {
    expect(getVoucherHours({ totalMinutes: 0, usedHours: 4.5 })).toBe(4.5);
  });

  it('totalMinutes 가 있으면 그것을 우선한다', () => {
    expect(getVoucherHours({ totalMinutes: 60, usedHours: 99 })).toBe(1);
  });

  it('둘 다 없으면 0', () => {
    expect(getVoucherHours({ totalMinutes: 0, usedHours: undefined })).toBe(0);
  });
});
