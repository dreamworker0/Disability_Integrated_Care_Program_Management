import { describe, it, expect, vi } from 'vitest';

const mockLogout = vi.fn(async () => undefined);
vi.mock('../../lib/auth', () => ({ logout: () => mockLogout() }));

import { recoverSessionByRelogin } from '../../lib/sessionRecovery';

describe('recoverSessionByRelogin — [다시 로그인]의 복구 동작', () => {
  it('logout 에 맡긴다(로그아웃 뒤 Firestore 캐시 삭제·새로고침은 logout 이 한다)', async () => {
    await recoverSessionByRelogin();
    expect(mockLogout).toHaveBeenCalledTimes(1);
  });
});
