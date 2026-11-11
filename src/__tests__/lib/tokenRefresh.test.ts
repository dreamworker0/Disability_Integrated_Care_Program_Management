/**
 * tokenRefresh — 토큰 강제 갱신의 유일한 공식 경로 (AI_RULES Rule 2, handle-firebase-auth-stability)
 *
 * 고정하는 동작:
 * - 항상 `getIdToken(true)`(강제 갱신)로 부른다.
 * - 네트워크 오류만 지수 백오프(1s → 2s → 4s, 상한 5s)로 재시도하고, 그 밖의 오류는 즉시 전파한다.
 * - 진행 중인 갱신이 있으면 그 결과를 공유한다(중복 호출 방지). 끝나면 다음 호출은 새로 갱신한다.
 * - refreshTokenSilently 는 실패를 삼킨다 — 갱신 실패가 로그아웃·리다이렉트로 번지지 않는다.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { User } from 'firebase/auth';
import { refreshToken, refreshTokenSilently } from '../../lib/tokenRefresh';

const networkError = () => Object.assign(new Error('Firebase: Error (auth/network-request-failed).'), {
  code: 'auth/network-request-failed',
});

function makeUser(getIdToken: (forceRefresh?: boolean) => Promise<string>) {
  const fn = vi.fn(getIdToken);
  return { user: { getIdToken: fn } as unknown as User, getIdToken: fn };
}

/** 대기 중인 백오프 타이머를 ms 만큼 진행시킨다 */
const advance = (ms: number) => vi.advanceTimersByTimeAsync(ms);

describe('refreshToken', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(console, 'debug').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('getIdToken 을 강제 갱신(true)으로 한 번 호출하고 끝난다', async () => {
    const { user, getIdToken } = makeUser(async () => 'token');

    await refreshToken(user);

    expect(getIdToken).toHaveBeenCalledTimes(1);
    expect(getIdToken).toHaveBeenCalledWith(true);
  });

  it('네트워크 오류 뒤 1초 대기 후 재시도해 성공한다', async () => {
    const { user, getIdToken } = makeUser(async () => 'token');
    getIdToken.mockRejectedValueOnce(networkError());

    let settled = false;
    const p = refreshToken(user).then(() => { settled = true; });

    await advance(999);
    expect(getIdToken).toHaveBeenCalledTimes(1);
    expect(settled).toBe(false);

    await advance(1);
    await p;
    expect(getIdToken).toHaveBeenCalledTimes(2);
    expect(settled).toBe(true);
  });

  it('네트워크 오류가 계속되면 1s·2s 백오프로 maxRetries(3)회 시도 후 마지막 오류를 전파한다', async () => {
    const last = networkError();
    const { user, getIdToken } = makeUser(async () => 'token');
    getIdToken
      .mockRejectedValueOnce(networkError())
      .mockRejectedValueOnce(networkError())
      .mockRejectedValueOnce(last);

    const p = refreshToken(user);
    const assertion = expect(p).rejects.toBe(last);

    await advance(1000);
    expect(getIdToken).toHaveBeenCalledTimes(2);
    await advance(1999);
    expect(getIdToken).toHaveBeenCalledTimes(2);
    await advance(1);
    expect(getIdToken).toHaveBeenCalledTimes(3);

    await assertion;
  });

  it('백오프 대기는 5초를 넘지 않는다 (1s → 2s → 4s → 5s)', async () => {
    const { user, getIdToken } = makeUser(async () => 'token');
    for (let i = 0; i < 4; i++) getIdToken.mockRejectedValueOnce(networkError());

    const p = refreshToken(user, 5);

    await advance(1000 + 2000 + 4000);
    expect(getIdToken).toHaveBeenCalledTimes(4);
    await advance(4999);
    expect(getIdToken).toHaveBeenCalledTimes(4);
    await advance(1);
    await p;
    expect(getIdToken).toHaveBeenCalledTimes(5);
  });

  it.each([
    ['code 없이 message 에 auth/network-request-failed', new Error('Firebase: Error (auth/network-request-failed).')],
    ['Failed to fetch', new TypeError('Failed to fetch')],
    ['network error', new Error('A network error has occurred')],
  ])('message 로만 드러나는 네트워크 오류(%s)도 재시도한다', async (_name, err) => {
    const { user, getIdToken } = makeUser(async () => 'token');
    getIdToken.mockRejectedValueOnce(err);

    const p = refreshToken(user);
    await advance(1000);
    await p;

    expect(getIdToken).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['auth/user-disabled', Object.assign(new Error('disabled'), { code: 'auth/user-disabled' })],
    ['auth/user-token-expired', Object.assign(new Error('expired'), { code: 'auth/user-token-expired' })],
    ['permission-denied', Object.assign(new Error('Missing or insufficient permissions.'), { code: 'permission-denied' })],
  ])('네트워크 오류가 아닌 %s 는 재시도 없이 즉시 전파한다', async (_code, err) => {
    const { user, getIdToken } = makeUser(async () => 'token');
    getIdToken.mockRejectedValueOnce(err);

    await expect(refreshToken(user)).rejects.toBe(err);
    expect(getIdToken).toHaveBeenCalledTimes(1);
  });

  it('진행 중인 갱신이 있으면 동시 호출이 같은 갱신을 공유한다', async () => {
    let resolveToken!: (t: string) => void;
    const { user, getIdToken } = makeUser(() => new Promise<string>(r => { resolveToken = r; }));

    const first = refreshToken(user);
    const second = refreshToken(user);
    const third = refreshToken(user);
    expect(getIdToken).toHaveBeenCalledTimes(1);

    resolveToken('token');
    await expect(Promise.all([first, second, third])).resolves.toEqual([undefined, undefined, undefined]);
    expect(getIdToken).toHaveBeenCalledTimes(1);
  });

  it('공유 중인 갱신이 실패하면 함께 기다리던 호출도 모두 실패한다', async () => {
    let rejectToken!: (e: unknown) => void;
    const { user } = makeUser(() => new Promise<string>((_r, rej) => { rejectToken = rej; }));
    const err = Object.assign(new Error('disabled'), { code: 'auth/user-disabled' });

    const first = refreshToken(user);
    const second = refreshToken(user);
    rejectToken(err);

    await expect(first).rejects.toBe(err);
    await expect(second).rejects.toBe(err);
  });

  it('갱신이 끝난 뒤의 호출은 새로 갱신한다 (성공·실패 모두 진행 중 상태가 풀린다)', async () => {
    const { user, getIdToken } = makeUser(async () => 'token');
    getIdToken.mockRejectedValueOnce(Object.assign(new Error('disabled'), { code: 'auth/user-disabled' }));

    await expect(refreshToken(user)).rejects.toThrow('disabled');
    await refreshToken(user);
    await refreshToken(user);

    expect(getIdToken).toHaveBeenCalledTimes(3);
  });
});

describe('refreshTokenSilently', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(console, 'debug').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('성공하면 경고 없이 끝난다', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { user, getIdToken } = makeUser(async () => 'token');

    await refreshTokenSilently(user);

    expect(getIdToken).toHaveBeenCalledWith(true);
    expect(warn).not.toHaveBeenCalled();
  });

  it('갱신이 실패해도 예외를 던지지 않고 경고만 남긴다', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const err = Object.assign(new Error('disabled'), { code: 'auth/user-disabled' });
    const { user } = makeUser(async () => { throw err; });

    await expect(refreshTokenSilently(user)).resolves.toBeUndefined();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('[TokenRefresh]'), err);
  });

  it('네트워크 재시도를 모두 소진해도 예외를 삼킨다', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { user, getIdToken } = makeUser(async () => { throw networkError(); });

    const p = refreshTokenSilently(user);
    await advance(1000 + 2000);

    await expect(p).resolves.toBeUndefined();
    expect(getIdToken).toHaveBeenCalledTimes(3);
  });
});
