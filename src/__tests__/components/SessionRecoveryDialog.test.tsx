import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, act, waitFor } from '@testing-library/react';

const mockRelogin = vi.fn(async () => undefined);
vi.mock('../../lib/sessionRecovery', () => ({ recoverSessionByRelogin: () => mockRelogin() }));

import SessionRecoveryDialog from '../../components/common/SessionRecoveryDialog';
import { useSessionRecoveryStore } from '../../store/useSessionRecoveryStore';

describe('SessionRecoveryDialog — 권한 오류 재시도 소진 시 안내', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useSessionRecoveryStore.setState({ needed: false, source: null, retryNonce: 0 });
  });

  it('복구가 필요하지 않으면 아무것도 그리지 않는다', () => {
    render(<SessionRecoveryDialog />);
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });

  it('복구가 필요하면 이름·설명이 연결된 alertdialog 를 띄우고 포커스를 안으로 옮긴다', () => {
    useSessionRecoveryStore.setState({ needed: true, source: 'user' });
    render(<SessionRecoveryDialog />);

    const dialog = screen.getByRole('alertdialog', { name: '연결 권한을 확인하지 못했습니다' });
    expect(dialog).toHaveAccessibleDescription(/작성 중인 내용이 있으면 먼저 확인해 주세요/);
    expect(dialog.contains(document.activeElement)).toBe(true);
  });

  it('Esc 로는 닫히지 않는다 — 어느 쪽이든 골라야 한다', () => {
    useSessionRecoveryStore.setState({ needed: true, source: 'user' });
    render(<SessionRecoveryDialog />);

    fireEvent.keyDown(document, { key: 'Escape' });

    expect(screen.getByRole('alertdialog')).toBeInTheDocument();
    expect(useSessionRecoveryStore.getState().needed).toBe(true);
  });

  it('[다시 시도]는 로그아웃하지 않고 안내를 닫으며 재시도 신호를 올린다', () => {
    useSessionRecoveryStore.setState({ needed: true, source: 'org' });
    render(<SessionRecoveryDialog />);

    fireEvent.click(screen.getByRole('button', { name: '다시 시도' }));

    expect(useSessionRecoveryStore.getState()).toMatchObject({ needed: false, retryNonce: 1 });
    expect(mockRelogin).not.toHaveBeenCalled();
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });

  it('[다시 로그인]을 눌렀을 때만 캐시 정리·로그아웃을 실행한다', async () => {
    let finish: () => void = () => {};
    mockRelogin.mockImplementationOnce(() => new Promise<undefined>((r) => { finish = () => r(undefined); }));
    useSessionRecoveryStore.setState({ needed: true, source: 'user' });
    render(<SessionRecoveryDialog />);

    fireEvent.click(screen.getByRole('button', { name: '다시 로그인' }));

    expect(mockRelogin).toHaveBeenCalledTimes(1);
    // 진행 중에는 두 버튼 모두 잠겨 중복 실행을 막는다
    expect(screen.getByRole('button', { name: '로그아웃 중...' })).toBeDisabled();
    expect(screen.getByRole('button', { name: '다시 시도' })).toBeDisabled();
    await act(async () => { finish(); });
    await waitFor(() => expect(screen.getByRole('button', { name: '다시 로그인' })).toBeEnabled());
  });
});
