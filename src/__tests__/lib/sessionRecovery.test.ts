import { describe, it, expect, vi, beforeEach } from 'vitest';

const mockClearPersistence = vi.fn();
vi.mock('firebase/firestore', () => ({ clearIndexedDbPersistence: (...a: unknown[]) => mockClearPersistence(...a) }));
vi.mock('../../lib/firebase', () => ({ db: { name: 'db' } }));
const mockLogout = vi.fn(async () => undefined);
vi.mock('../../lib/auth', () => ({ logout: () => mockLogout() }));
vi.mock('../../lib/logger', () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));

import { recoverSessionByRelogin } from '../../lib/sessionRecovery';

describe('recoverSessionByRelogin — [다시 로그인]의 복구 동작', () => {
  beforeEach(() => vi.clearAllMocks());

  it('Firestore 오프라인 캐시를 비운 뒤 로그아웃한다', async () => {
    const order: string[] = [];
    mockClearPersistence.mockImplementationOnce(async () => { order.push('clear'); });
    mockLogout.mockImplementationOnce(async () => { order.push('logout'); });

    await recoverSessionByRelogin();

    expect(order).toEqual(['clear', 'logout']);
  });

  it('캐시 비우기가 실패해도(활성 인스턴스 등) 로그아웃은 계속한다', async () => {
    mockClearPersistence.mockRejectedValueOnce(new Error('failed-precondition'));

    await recoverSessionByRelogin();

    expect(mockLogout).toHaveBeenCalledTimes(1);
  });
});
