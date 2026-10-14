/**
 * VoucherUploadModal — 이미 저장된 결제가 있을 때의 업로드 흐름 (ADR-0009).
 *
 *  - 일부가 이미 저장돼 있으면 저장 전에 확인 창으로 묻는다 → 확인 시에만 저장
 *  - 전부 이미 저장돼 있으면 확인 창 없이 안내만 하고 저장하지 않는다
 *  - 기존 결제 조회가 실패하면 저장하지 않는다
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

const mockCount = vi.fn();
const mockSave = vi.fn();
const mockConfirm = vi.fn();

vi.mock('../../lib/firestore/voucherPayments', () => ({
  countVoucherRowDuplicates: (...a: unknown[]) => mockCount(...a),
  saveVoucherRows: (...a: unknown[]) => mockSave(...a),
}));
vi.mock('../../hooks/useConfirm', () => ({ useConfirm: () => ({ confirm: mockConfirm }) }));
vi.mock('../../hooks/useDialogA11y', () => ({ useDialogA11y: vi.fn() }));
vi.mock('../../hooks/useVoucherUpload', () => ({ formatYearMonth: (ym: string) => ym }));
vi.mock('../../lib/logger', () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));

import VoucherUploadModal from '../../components/admin/VoucherUpload/VoucherUploadModal';

const parsedRows = [
  { seq: 1, approvedAt: '2026-06-02 17:00:00', serviceType: '주간활동서비스', beneficiaryName: '홍길동', amount: 1000, totalMinutes: 60 },
  { seq: 2, approvedAt: '2026-06-03 17:00:00', serviceType: '주간활동서비스', beneficiaryName: '홍길동', amount: 1000, totalMinutes: 60 },
];

// 파서 Web Worker 대역 — postMessage 를 받으면 파싱 결과를 돌려준다.
class FakeWorker {
  onmessage: ((e: { data: unknown }) => void) | null = null;
  onerror: ((e: unknown) => void) | null = null;
  postMessage() {
    queueMicrotask(() => this.onmessage?.({ data: { success: true, parsed: parsedRows, detectedYearMonth: '2026-06' } }));
  }
  terminate() {}
}

async function renderAndPickFile() {
  vi.stubGlobal('Worker', FakeWorker);
  render(
    <VoucherUploadModal
      orgId="org-1"
      userData={{ id: 'uid-1' } as never}
      monthOptions={['2026-06']}
      onUploadSuccess={vi.fn()}
      onClose={vi.fn()}
    />,
  );
  const file = new File(['x'], 'pay.xlsx');
  Object.defineProperty(file, 'arrayBuffer', { value: () => Promise.resolve(new ArrayBuffer(1)) });
  const input = document.getElementById('voucher-file-input') as HTMLInputElement;
  fireEvent.change(input, { target: { files: [file] } });
  await screen.findByText('데이터 미리보기');
}

const clickSave = () => fireEvent.click(screen.getByRole('button', { name: '데이터 저장하기' }));

describe('VoucherUploadModal — 이미 저장된 결제', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSave.mockResolvedValue({ saved: 1, skipped: 1 });
  });

  it('일부가 이미 저장돼 있으면 확인 창으로 묻고, 확인하면 저장한다', async () => {
    mockCount.mockResolvedValue({ total: 2, duplicates: 1, fresh: 1 });
    mockConfirm.mockResolvedValue(true);
    await renderAndPickFile();
    clickSave();

    await waitFor(() => expect(mockSave).toHaveBeenCalledTimes(1));
    expect(mockConfirm).toHaveBeenCalledWith(expect.objectContaining({
      message: '이 파일의 결제 2건 중 1건은 이미 저장되어 있습니다. 새 결제 1건만 저장할까요?',
    }));
    expect(await screen.findByText(/이미 저장된 1건은 건너뛰었습니다/)).toBeInTheDocument();
  });

  it('확인 창에서 취소하면 저장하지 않는다', async () => {
    mockCount.mockResolvedValue({ total: 2, duplicates: 1, fresh: 1 });
    mockConfirm.mockResolvedValue(false);
    await renderAndPickFile();
    clickSave();

    await waitFor(() => expect(mockConfirm).toHaveBeenCalled());
    expect(mockSave).not.toHaveBeenCalled();
  });

  it('전부 이미 저장돼 있으면 확인 창 없이 안내만 하고 저장하지 않는다', async () => {
    mockCount.mockResolvedValue({ total: 2, duplicates: 2, fresh: 0 });
    await renderAndPickFile();
    clickSave();

    expect(await screen.findByText('이 파일의 결제 2건은 모두 이미 저장되어 있습니다. 저장하지 않았습니다.')).toBeInTheDocument();
    expect(mockConfirm).not.toHaveBeenCalled();
    expect(mockSave).not.toHaveBeenCalled();
  });

  it('중복이 없으면 확인 창 없이 저장한다', async () => {
    mockCount.mockResolvedValue({ total: 2, duplicates: 0, fresh: 2 });
    mockSave.mockResolvedValue({ saved: 2, skipped: 0 });
    await renderAndPickFile();
    clickSave();

    await waitFor(() => expect(mockSave).toHaveBeenCalledTimes(1));
    expect(mockConfirm).not.toHaveBeenCalled();
  });

  it('기존 결제 조회가 실패하면 저장하지 않는다', async () => {
    mockCount.mockRejectedValue(new Error('unavailable'));
    await renderAndPickFile();
    clickSave();

    expect(await screen.findByText(/이미 저장된 결제를 확인하지 못해 저장하지 않았습니다/)).toBeInTheDocument();
    expect(mockSave).not.toHaveBeenCalled();
  });
});
