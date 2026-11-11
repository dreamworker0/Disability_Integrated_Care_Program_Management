import { describe, it, expect, vi, beforeEach } from 'vitest';

const mockSignOut = vi.fn();
const mockClearSessionCaches = vi.fn().mockResolvedValue(undefined);

vi.mock('firebase/auth', () => ({
  signInWithPopup: vi.fn(),
  getRedirectResult: vi.fn(),
  signOut: (...args: unknown[]) => mockSignOut(...args),
}));
vi.mock('../../lib/firebase', () => ({ auth: {}, googleProvider: {} }));
vi.mock('../../lib/env', () => ({ isNativeApp: () => false }));
vi.mock('../../lib/sessionCleanup', () => ({
  clearSessionCaches: () => mockClearSessionCaches(),
}));

import { logout } from '../../lib/auth';

describe('logout', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('로그아웃이 성공하면 세션 캐시를 비운다', async () => {
    mockSignOut.mockResolvedValue(undefined);
    await logout();
    expect(mockSignOut).toHaveBeenCalledTimes(1);
    expect(mockClearSessionCaches).toHaveBeenCalledTimes(1);
  });

  it('로그아웃이 실패하면(아직 로그인 상태) 캐시를 비우지 않고 에러를 던진다', async () => {
    mockSignOut.mockRejectedValue(new Error('network'));
    await expect(logout()).rejects.toThrow('network');
    expect(mockClearSessionCaches).not.toHaveBeenCalled();
  });

  it('캐시 정리가 실패해도 로그아웃은 성공으로 끝난다', async () => {
    mockSignOut.mockResolvedValue(undefined);
    mockClearSessionCaches.mockRejectedValueOnce(new Error('chunk load'));
    await expect(logout()).resolves.toBeUndefined();
  });
});
