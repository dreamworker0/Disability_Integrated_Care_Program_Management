import { describe, it, expect, vi } from 'vitest';
import { FirebaseError } from '@firebase/util';
import {
  isFirebaseTransportError,
  isNetworkError,
  retryOnTransient,
} from '../../lib/transientError';

/**
 * 이 describe 는 transientError 가 왜 code 로만 판별하는지를 고정한다.
 * 여기가 깨지면 sentry.ts 의 필터 전제가 바뀐 것이므로 함께 재검토해야 한다.
 */
describe('FirebaseError 의 실제 모양 (필터 설계 근거)', () => {
  // 프로덕션 Sentry 이슈와 동일한 에러: Firestore WebChannel 이 상태 코드 없이 끊겼을 때
  const err = new FirebaseError('unavailable', 'Connection failed.');

  it('message 에 code 가 들어가지 않는다 — 문자열 매칭(ignoreErrors)으로는 못 거른다', () => {
    expect(err.message).toBe('Connection failed.');
    expect(err.message).not.toContain('unavailable');
    // Sentry 의 ignoreErrors 가 보는 후보 문자열들
    expect(`${err.name}: ${err.message}`).not.toMatch(/FirebaseError.*unavailable/);
  });

  it('stack 에 프레임이 하나도 없다 — 스택 프레임 기반 필터로도 못 거른다', () => {
    // FirebaseError 생성자의 Error.captureStackTrace(this, ErrorFactory.prototype.create) 가
    // 호출 스택에 없는 함수를 기준으로 잘라내 V8 이 모든 프레임을 제거한다.
    expect(String(err.stack).split('\n')).toHaveLength(1);
  });

  it('code 로는 판별된다', () => {
    expect(isFirebaseTransportError(err)).toBe(true);
  });
});

describe('isFirebaseTransportError', () => {
  it.each(['unavailable', 'deadline-exceeded', 'cancelled'])('전송 계층 코드 %s 를 억제한다', code => {
    expect(isFirebaseTransportError(new FirebaseError(code, 'whatever'))).toBe(true);
  });

  it.each(['resource-exhausted', 'aborted', 'permission-denied', 'not-found'])(
    '진짜 신호인 %s 는 억제하지 않는다',
    code => {
      expect(isFirebaseTransportError(new FirebaseError(code, 'whatever'))).toBe(false);
    },
  );

  it('code 가 없는 일반 에러는 억제하지 않는다', () => {
    expect(isFirebaseTransportError(new Error('Connection failed.'))).toBe(false);
    expect(isFirebaseTransportError(null)).toBe(false);
    expect(isFirebaseTransportError(undefined)).toBe(false);
    expect(isFirebaseTransportError('unavailable')).toBe(false);
  });
});

describe('isNetworkError', () => {
  it('재시도 대상은 전송 계층보다 넓다 (할당량·경합 포함)', () => {
    expect(isNetworkError(new FirebaseError('resource-exhausted', 'quota'))).toBe(true);
    expect(isNetworkError(new FirebaseError('aborted', 'contention'))).toBe(true);
    expect(isNetworkError(new FirebaseError('unavailable', 'Connection failed.'))).toBe(true);
  });

  it('재시도해도 같은 결과인 에러는 제외한다', () => {
    expect(isNetworkError(new FirebaseError('permission-denied', 'Missing or insufficient permissions.'))).toBe(false);
    expect(isNetworkError(new Error('Invalid input'))).toBe(false);
  });
});

describe('retryOnTransient', () => {
  const opts = { baseDelayMs: 0, label: 'test' };

  it('일시적 실패 후 성공하면 결과를 돌려준다', async () => {
    const fn = vi.fn()
      .mockRejectedValueOnce(new FirebaseError('unavailable', 'Connection failed.'))
      .mockResolvedValue('ok');

    await expect(retryOnTransient(fn, opts)).resolves.toBe('ok');
    expect(fn).toHaveBeenCalledTimes(2);
  });

  it('재시도 횟수를 넘기면 마지막 에러를 그대로 던진다', async () => {
    const err = new FirebaseError('unavailable', 'Connection failed.');
    const fn = vi.fn().mockRejectedValue(err);

    await expect(retryOnTransient(fn, { ...opts, retries: 2 })).rejects.toBe(err);
    expect(fn).toHaveBeenCalledTimes(3); // 최초 1 + 재시도 2
  });

  it('재시도해도 소용없는 에러는 즉시 던진다', async () => {
    const err = new FirebaseError('permission-denied', 'Missing or insufficient permissions.');
    const fn = vi.fn().mockRejectedValue(err);

    await expect(retryOnTransient(fn, opts)).rejects.toBe(err);
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it('성공하면 재시도하지 않는다', async () => {
    const fn = vi.fn().mockResolvedValue(1);
    await expect(retryOnTransient(fn, opts)).resolves.toBe(1);
    expect(fn).toHaveBeenCalledTimes(1);
  });
});
