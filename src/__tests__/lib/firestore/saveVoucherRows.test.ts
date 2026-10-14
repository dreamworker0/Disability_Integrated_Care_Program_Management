import { describe, it, expect, vi, beforeEach } from 'vitest';

// saveVoucherRows 가 기존 모달 저장 동작(필드 형상·행별 yearMonth·청크 배치)을 보존하는지 검증.
const mockSet = vi.fn();
const mockCommit = vi.fn().mockResolvedValue(undefined);
// 저장 전 중복 확인용 기존 문서 조회 — 기본은 저장된 문서 없음
const mockGetDocs = vi.fn();
const noDocs = { docs: [] };

vi.mock('firebase/firestore', () => ({
  collection: vi.fn(() => 'col-ref'),
  doc: vi.fn(() => ({ id: 'doc-id' })),
  getDocs: (...args: unknown[]) => mockGetDocs(...args),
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

import { countVoucherRowDuplicates, saveVoucherRows } from '../../../lib/firestore/voucherPayments';

describe('saveVoucherRows', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetDocs.mockResolvedValue(noDocs);
  });

  // ADR-0003(2026-08-02) 이후 saveVoucherRows 는 행을 VoucherPaymentRowSchema 로 정규화한다.
  // 이전에는 원본 행을 그대로 펼쳐 저장해, 정본에 없는 키가 그대로 들어가고 필수 필드가 비어 있었다.
  it('행을 정본 형상으로 정규화해 저장한다 (정본 밖 키는 버리고 필수 필드는 기본값으로 채움)', async () => {
    const rows = [{ recipientName: '홍길동', totalMinutes: 270 } as never];
    const { saved: count } = await saveVoucherRows('org-1', rows, { uploadedBy: 'uid-admin-1', fallbackYearMonth: '2026-06' });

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
    const { saved: count } = await saveVoucherRows('org-1', rows, { uploadedBy: 'x', fallbackYearMonth: '2026-06' });

    expect(count).toBe(300);
    expect(mockSet).toHaveBeenCalledTimes(300);
    // 250 + 50 → 2회 커밋
    expect(mockCommit).toHaveBeenCalledTimes(2);
  });

  it('빈 배열이면 아무것도 커밋하지 않는다', async () => {
    const { saved: count } = await saveVoucherRows('org-1', [], { uploadedBy: 'x', fallbackYearMonth: '2026-06' });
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

// ADR-0009(2026-10-09): 같은 엑셀(또는 기간이 겹치는 엑셀)을 다시 올리면 결제가 두 벌 저장되던 문제.
// 주간활동 앱에서 한 기관의 한 달 전체가 두 번 들어가 합계가 정확히 두 배가 된 사례가 있었다.
describe('saveVoucherRows — 이미 저장된 결제 건너뛰기', () => {
  const row = (over: Record<string, unknown> = {}) => ({
    seq: 1, approvedAt: '2026-06-02 17:00:00', paymentType: '정상결제', businessType: '',
    serviceType: '주간활동서비스', beneficiaryName: '홍길동', headcount: '1인', staffName: '김제공',
    amount: 61500, totalMinutes: 330, startTime: '06-02 09:30', endTime: '06-02 15:00',
    paymentMethod: '전용단말기', retroReason: '', ...over,
  }) as never;
  /** 저장소에 있는 문서 — 업로드 메타·순번이 달라도 같은 결제다 */
  const stored = (over: Record<string, unknown> = {}) => ({
    data: () => ({
      ...(row() as object), orgId: 'org-1', yearMonth: '2026-06',
      uploadedBy: 'uid-other', uploadedAt: { seconds: 1 }, ...over,
    }),
  });
  const opts = { uploadedBy: 'uid-admin-1', fallbackYearMonth: '2026-06' };

  beforeEach(() => {
    vi.clearAllMocks();
    mockGetDocs.mockResolvedValue(noDocs);
  });

  it('같은 결제가 이미 저장돼 있으면 건너뛴다 — 순번·업로드 메타가 달라도 같은 결제', async () => {
    mockGetDocs.mockResolvedValue({ docs: [stored({ seq: 42 })] });
    const result = await saveVoucherRows('org-1', [row(), row({ approvedAt: '2026-06-03 17:00:00', startTime: '06-03 09:30' })], opts);
    expect(result).toEqual({ saved: 1, skipped: 1 });
    expect(mockSet).toHaveBeenCalledTimes(1);
    expect(mockSet.mock.calls[0][1].approvedAt).toBe('2026-06-03 17:00:00');
  });

  it('개수 기준 — 파일 안에 같은 행 2건, 저장된 것 1건이면 1건만 저장한다', async () => {
    mockGetDocs.mockResolvedValue({ docs: [stored()] });
    const result = await saveVoucherRows('org-1', [row({ seq: 1 }), row({ seq: 2 })], opts);
    expect(result).toEqual({ saved: 1, skipped: 1 });
  });

  it('파일 안의 같은 행 2건은 저장된 것이 없으면 둘 다 저장한다', async () => {
    const result = await saveVoucherRows('org-1', [row({ seq: 1 }), row({ seq: 2 })], opts);
    expect(result).toEqual({ saved: 2, skipped: 0 });
  });

  it('레거시 필드명으로 저장된 문서와도 같은 기준으로 비교한다', async () => {
    // ADR-0003 정규화 이전 형상: providerName/targetPersonnel/retroactiveReason/usedHours(시간)
    mockGetDocs.mockResolvedValue({
      docs: [{
        data: () => ({
          seq: 7, approvedAt: '2026-06-02 17:00:00', paymentType: '정상결제', businessType: '',
          serviceType: '주간활동서비스', beneficiaryName: '홍길동', targetPersonnel: '1인', providerName: '김제공',
          amount: 61500, usedHours: 5.5, startTime: '06-02 09:30', endTime: '06-02 15:00',
          paymentMethod: '전용단말기', retroactiveReason: '', orgId: 'org-1', yearMonth: '2026-06',
          uploadedBy: '관리자', createdAt: '2026-06-03',
        }),
      }],
    });
    const result = await saveVoucherRows('org-1', [row()], opts);
    expect(result).toEqual({ saved: 0, skipped: 1 });
    expect(mockCommit).not.toHaveBeenCalled();
  });

  it('결제 내용이 하나라도 다르면 다른 결제다 (예: 결제구분)', async () => {
    mockGetDocs.mockResolvedValue({ docs: [stored()] });
    const result = await saveVoucherRows('org-1', [row({ paymentType: '승인취소' })], opts);
    expect(result).toEqual({ saved: 1, skipped: 0 });
  });

  it('기존 문서 조회가 실패하면 아무것도 저장하지 않고 throw 한다', async () => {
    mockGetDocs.mockRejectedValue(new Error('unavailable'));
    await expect(saveVoucherRows('org-1', [row()], opts)).rejects.toThrow('unavailable');
    expect(mockSet).not.toHaveBeenCalled();
    expect(mockCommit).not.toHaveBeenCalled();
  });

  it('countVoucherRowDuplicates 는 저장과 같은 판정으로 건수만 센다 (쓰기 없음)', async () => {
    mockGetDocs.mockResolvedValue({ docs: [stored()] });
    const count = await countVoucherRowDuplicates('org-1', [row(), row({ amount: 1 })], '2026-06');
    expect(count).toEqual({ total: 2, duplicates: 1, fresh: 1 });
    expect(mockSet).not.toHaveBeenCalled();
  });
});
