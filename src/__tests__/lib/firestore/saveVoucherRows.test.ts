import { describe, it, expect, vi, beforeEach } from 'vitest';

// saveVoucherRows 가 기존 모달 저장 동작(필드 형상·행별 yearMonth·청크 배치)을 보존하는지 검증.
const mockSet = vi.fn();
const mockCommit = vi.fn().mockResolvedValue(undefined);

vi.mock('firebase/firestore', () => ({
  collection: vi.fn(() => 'col-ref'),
  doc: vi.fn(() => ({ id: 'doc-id' })),
  getDocs: vi.fn(),
  writeBatch: vi.fn(() => ({ set: mockSet, commit: mockCommit })),
  query: vi.fn(),
  where: vi.fn(),
  serverTimestamp: vi.fn(() => 'ts'),
  // 스키마 import 체인(common.ts)이 런타임에 참조하는 심볼
  Timestamp: class {},
}));
vi.mock('../../../lib/firebase', () => ({ db: {} }));
vi.mock('../../../utils/voucherParserUtils', () => ({
  // 행별 yearMonth 계산은 여기서 담당 — 폴백을 그대로 돌려줘 호출 여부만 검증한다.
  getRowYearMonth: vi.fn((_row: unknown, fallback: string) => fallback),
}));
vi.mock('../../../lib/logger', () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));

import { saveVoucherRows } from '../../../lib/firestore/voucherPayments';

describe('saveVoucherRows', () => {
  beforeEach(() => vi.clearAllMocks());

  // ADR-0003(2026-08-02) 이후 saveVoucherRows 는 행을 VoucherPaymentRowSchema 로 정규화한다.
  // 이전에는 원본 행을 그대로 펼쳐 저장해, 정본에 없는 키가 그대로 들어가고 필수 필드가 비어 있었다.
  it('행을 정본 형상으로 정규화해 저장한다 (정본 밖 키는 버리고 필수 필드는 기본값으로 채움)', async () => {
    const rows = [{ recipientName: '홍길동', totalMinutes: 270 } as never];
    const count = await saveVoucherRows('org-1', rows, { uploadedBy: 'uid-admin-1', fallbackYearMonth: '2026-06' });

    expect(count).toBe(1);
    expect(mockSet).toHaveBeenCalledTimes(1);
    const [ref, saved] = mockSet.mock.calls[0] as [unknown, Record<string, unknown>];
    expect(ref).toEqual({ id: 'doc-id' });

    // 서버 확정 필드 — 감사 필드는 정본 스키마(uploadedBy=uid + uploadedAt)를 따른다.
    // 2026-08-02 까지는 이름을 uploadedBy 에, 시각을 스키마에 없는 createdAt 에 넣었다.
    expect(saved).toMatchObject({
      orgId: 'org-1',
      yearMonth: '2026-06',
      uploadedBy: 'uid-admin-1',
      uploadedAt: 'ts',
      totalMinutes: 270,
    });
    // 스키마에 없는 createdAt 은 더 이상 쓰지 않는다 (읽을 때 Zod 가 버리던 쓰기 전용 필드)
    expect(saved).not.toHaveProperty('createdAt');
    // 정본에 없는 키는 저장되지 않는다
    expect(saved).not.toHaveProperty('recipientName');
    // 필수 필드는 스키마 기본값으로 채워진다 (이전에는 아예 없었다)
    expect(saved.beneficiaryName).toBe('');
    expect(saved.serviceType).toBe('');
    expect(saved.amount).toBe(0);
    // undefined 값은 들어가지 않는다 — Firestore 는 undefined 쓰기를 거부한다
    // (ignoreUndefinedProperties 미설정)
    expect(Object.values(saved).every((v) => v !== undefined)).toBe(true);

    expect(mockCommit).toHaveBeenCalledTimes(1);
  });

  it('250건 초과 시 청크 배치로 나눠 커밋한다', async () => {
    const rows = Array.from({ length: 300 }, (_, i) => ({ recipientName: `u${i}` } as never));
    const count = await saveVoucherRows('org-1', rows, { uploadedBy: 'x', fallbackYearMonth: '2026-06' });

    expect(count).toBe(300);
    expect(mockSet).toHaveBeenCalledTimes(300);
    // 250 + 50 → 2회 커밋
    expect(mockCommit).toHaveBeenCalledTimes(2);
  });

  it('빈 배열이면 아무것도 커밋하지 않는다', async () => {
    const count = await saveVoucherRows('org-1', [], { uploadedBy: 'x', fallbackYearMonth: '2026-06' });
    expect(count).toBe(0);
    expect(mockCommit).not.toHaveBeenCalled();
  });

  it('행에 orgId 가 주입돼도 서버 orgId 로 덮어써 교차 조직 오염을 막는다', async () => {
    const rows = [{ beneficiaryName: '홍길동', orgId: 'evil-org' } as never];
    await saveVoucherRows('org-1', rows, { uploadedBy: 'x', fallbackYearMonth: '2026-06' });
    const saved = mockSet.mock.calls[0][1];
    expect(saved.orgId).toBe('org-1');
  });
});
