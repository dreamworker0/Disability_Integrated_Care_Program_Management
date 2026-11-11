import { describe, it, expect, vi, beforeEach } from 'vitest';

const calls: string[] = [];
const mockTerminate = vi.fn(async () => { calls.push('terminate'); });
const mockClear = vi.fn(async () => { calls.push('clear'); });
vi.mock('firebase/firestore', () => ({
  terminate: (...a: unknown[]) => mockTerminate(...(a as [])),
  clearIndexedDbPersistence: (...a: unknown[]) => mockClear(...(a as [])),
}));
vi.mock('../../lib/firebase', () => ({ db: { name: 'db' } }));
vi.mock('../../lib/logger', () => ({ logger: { warn: vi.fn(), info: vi.fn(), error: vi.fn() } }));

import { purgeFirestoreOfflineCache, purgeFirestoreAndReload, AFTER_LOGOUT_PATH } from '../../lib/firestorePurge';

describe('firestorePurge — 로그아웃 때 Firestore 오프라인 캐시 삭제', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    calls.length = 0;
  });

  it('Firestore 를 먼저 종료한 뒤 영속 캐시를 지운다(종료 전에는 지울 수 없다)', async () => {
    await expect(purgeFirestoreOfflineCache()).resolves.toBe(true);
    expect(calls).toEqual(['terminate', 'clear']);
  });

  it('다른 탭이 열려 있어 삭제가 실패해도 던지지 않는다', async () => {
    mockClear.mockRejectedValueOnce(Object.assign(new Error('in use'), { code: 'failed-precondition' }));
    await expect(purgeFirestoreOfflineCache()).resolves.toBe(false);
  });

  it('종료가 실패하면 삭제를 시도하지 않는다', async () => {
    mockTerminate.mockRejectedValueOnce(new Error('x'));
    await expect(purgeFirestoreOfflineCache()).resolves.toBe(false);
    expect(mockClear).not.toHaveBeenCalled();
  });

  it('성공·실패와 관계없이 로그인 화면으로 새로 연다(종료된 Firestore 를 다시 쓰지 않게)', async () => {
    const navigate = vi.fn();
    await purgeFirestoreAndReload(navigate);
    expect(navigate).toHaveBeenCalledWith(AFTER_LOGOUT_PATH);

    mockClear.mockRejectedValueOnce(new Error('in use'));
    const navigate2 = vi.fn();
    await purgeFirestoreAndReload(navigate2);
    expect(navigate2).toHaveBeenCalledWith('/login');
  });
});
