/**
 * lib/auth — 로그인·리다이렉트 결과 처리·네이티브 로그아웃
 *
 * 웹 로그아웃 + 캐시 정리는 authLogout.test.ts 가 다룬다(중복하지 않는다).
 * 여기서 고정하는 동작:
 * - 웹은 팝업 로그인만 쓰고, 네이티브(Capacitor)는 네이티브 플러그인만 쓴다 — 서로 섞이지 않는다.
 * - 로그인 실패는 로그를 남기고 호출부로 그대로 전파한다(삼키지 않는다 — UI 가 안내를 띄울 수 있게).
 * - redirect 를 쓰지 않은 환경의 Firebase 내부 assertion 은 정상으로 보고 null 을 돌려준다.
 * - 네이티브 로그아웃도 성공했을 때만 세션 캐시를 비운다.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const mockSignInWithPopup = vi.fn();
const mockGetRedirectResult = vi.fn();
const mockWebSignOut = vi.fn();
vi.mock('firebase/auth', () => ({
  signInWithPopup: (...args: unknown[]) => mockSignInWithPopup(...args),
  getRedirectResult: (...args: unknown[]) => mockGetRedirectResult(...args),
  signOut: (...args: unknown[]) => mockWebSignOut(...args),
}));

// vi.mock 팩토리는 파일 맨 위로 끌어올려지므로, 팩토리가 바로 읽는 값은 vi.hoisted 로 만든다
const { fakeAuth, fakeProvider } = vi.hoisted(() => ({
  fakeAuth: { name: 'auth' },
  fakeProvider: { providerId: 'google.com' },
}));
vi.mock('../../lib/firebase', () => ({ auth: fakeAuth, googleProvider: fakeProvider }));

let nativeApp = false;
vi.mock('../../lib/env', () => ({ isNativeApp: () => nativeApp }));

const mockNativeSignIn = vi.fn();
const mockNativeSignOut = vi.fn();
vi.mock('@capacitor-firebase/authentication', () => ({
  FirebaseAuthentication: {
    signInWithGoogle: (...args: unknown[]) => mockNativeSignIn(...args),
    signOut: (...args: unknown[]) => mockNativeSignOut(...args),
  },
}));

const mockClearSessionCaches = vi.fn();
vi.mock('../../lib/sessionCleanup', () => ({
  clearSessionCaches: () => mockClearSessionCaches(),
}));

const mockLoggerError = vi.fn();
vi.mock('../../lib/logger', () => ({
  logger: {
    error: (...args: unknown[]) => mockLoggerError(...args),
    warn: vi.fn(),
    info: vi.fn(),
  },
}));

import { signInWithGoogle, handleRedirectResult, logout } from '../../lib/auth';

const authError = (code: string, message = code) => Object.assign(new Error(message), { code });

beforeEach(() => {
  vi.clearAllMocks();
  nativeApp = false;
  mockClearSessionCaches.mockResolvedValue(undefined);
  vi.spyOn(console, 'info').mockImplementation(() => {});
});

describe('signInWithGoogle — 웹', () => {
  it('앱의 auth 인스턴스와 Google provider 로 팝업 로그인을 한다', async () => {
    mockSignInWithPopup.mockResolvedValue({ user: { uid: 'u1' } });

    await signInWithGoogle();

    expect(mockSignInWithPopup).toHaveBeenCalledTimes(1);
    expect(mockSignInWithPopup).toHaveBeenCalledWith(fakeAuth, fakeProvider);
    expect(mockNativeSignIn).not.toHaveBeenCalled();
  });

  it.each([
    'auth/popup-closed-by-user',
    'auth/popup-blocked',
    'auth/network-request-failed',
  ])('%s 실패는 로그를 남기고 같은 에러를 그대로 전파한다', async (code) => {
    const err = authError(code);
    mockSignInWithPopup.mockRejectedValue(err);

    await expect(signInWithGoogle()).rejects.toBe(err);
    expect(mockLoggerError).toHaveBeenCalledWith('Google 로그인 실패:', code, code, err);
  });

  it('로그인 실패 시 로그아웃·캐시 정리를 하지 않는다', async () => {
    mockSignInWithPopup.mockRejectedValue(authError('auth/internal-error'));

    await expect(signInWithGoogle()).rejects.toThrow();
    expect(mockWebSignOut).not.toHaveBeenCalled();
    expect(mockClearSessionCaches).not.toHaveBeenCalled();
  });
});

describe('signInWithGoogle — 네이티브(Capacitor)', () => {
  beforeEach(() => {
    nativeApp = true;
  });

  it('네이티브 플러그인으로 로그인하고 그 사용자를 돌려준다 (웹 팝업은 쓰지 않는다)', async () => {
    const nativeUser = { uid: 'native-u1' };
    mockNativeSignIn.mockResolvedValue({ user: nativeUser });

    await expect(signInWithGoogle()).resolves.toBe(nativeUser);
    expect(mockSignInWithPopup).not.toHaveBeenCalled();
  });

  it('네이티브 로그인 실패도 로그를 남기고 전파한다', async () => {
    const err = authError('SIGN_IN_CANCELED', 'canceled');
    mockNativeSignIn.mockRejectedValue(err);

    await expect(signInWithGoogle()).rejects.toBe(err);
    expect(mockLoggerError).toHaveBeenCalledTimes(1);
  });
});

describe('handleRedirectResult', () => {
  it('redirect 결과의 사용자를 돌려준다', async () => {
    const user = { uid: 'u1' };
    mockGetRedirectResult.mockResolvedValue({ user });

    await expect(handleRedirectResult()).resolves.toBe(user);
    expect(mockGetRedirectResult).toHaveBeenCalledWith(fakeAuth);
  });

  it('redirect 결과가 없으면 null 을 돌려준다', async () => {
    mockGetRedirectResult.mockResolvedValue(null);

    await expect(handleRedirectResult()).resolves.toBeNull();
  });

  it('redirect 를 쓰지 않은 환경의 내부 assertion 은 정상으로 보고 null 을 돌려준다 (로그 없음)', async () => {
    mockGetRedirectResult.mockRejectedValue(
      new Error('INTERNAL ASSERTION FAILED: Pending promise was never set'),
    );

    await expect(handleRedirectResult()).resolves.toBeNull();
    expect(mockLoggerError).not.toHaveBeenCalled();
  });

  it('그 밖의 오류는 로그를 남기고 전파한다', async () => {
    const err = authError('auth/account-exists-with-different-credential', 'exists');
    mockGetRedirectResult.mockRejectedValue(err);

    await expect(handleRedirectResult()).rejects.toBe(err);
    expect(mockLoggerError).toHaveBeenCalledWith(
      'Redirect 로그인 결과 처리 실패:',
      'auth/account-exists-with-different-credential',
      'exists',
    );
  });
});

describe('logout — 네이티브(Capacitor)', () => {
  beforeEach(() => {
    nativeApp = true;
  });

  it('네이티브 플러그인으로 로그아웃하고 세션 캐시를 비운다 (웹 signOut 은 쓰지 않는다)', async () => {
    mockNativeSignOut.mockResolvedValue(undefined);

    await logout();

    expect(mockNativeSignOut).toHaveBeenCalledTimes(1);
    expect(mockWebSignOut).not.toHaveBeenCalled();
    expect(mockClearSessionCaches).toHaveBeenCalledTimes(1);
  });

  it('네이티브 로그아웃이 실패하면 캐시를 비우지 않고 에러를 전파한다', async () => {
    mockNativeSignOut.mockRejectedValue(new Error('native signOut failed'));

    await expect(logout()).rejects.toThrow('native signOut failed');
    expect(mockClearSessionCaches).not.toHaveBeenCalled();
  });
});
