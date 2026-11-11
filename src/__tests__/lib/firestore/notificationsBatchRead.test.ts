import { beforeEach, describe, expect, it, vi } from 'vitest';

// 커밋된 배치마다 업데이트한 문서 id 목록을 기록한다
const batches: string[][] = [];
let pending: string[] = [];
let failCommit = false;
const updateDoc = vi.fn();

vi.mock('firebase/firestore', () => ({
    Timestamp: class Timestamp {},
    doc: vi.fn((_db: unknown, _col: string, id: string) => ({ id })),
    updateDoc: (...args: unknown[]) => updateDoc(...args),
    writeBatch: vi.fn(() => ({
        update: (ref: { id: string }, data: unknown) => {
            expect(data).toEqual({ read: true });
            pending.push(ref.id);
        },
        commit: async () => {
            if (failCommit) { pending = []; throw new Error('permission-denied'); }
            batches.push(pending);
            pending = [];
        },
    })),
    collection: vi.fn(), query: vi.fn(), where: vi.fn(), getDocs: vi.fn(), addDoc: vi.fn(),
    deleteDoc: vi.fn(), orderBy: vi.fn(), limit: vi.fn(), serverTimestamp: vi.fn(), onSnapshot: vi.fn(),
}));
vi.mock('../../../lib/firebase', () => ({ db: {} }));
const captureError = vi.fn();
vi.mock('../../../lib/sentry', () => ({ captureError: (...a: unknown[]) => captureError(...a) }));

import { markNotificationsRead, NOTIFICATION_READ_BATCH_SIZE } from '../../../lib/firestore/notifications';

describe('markNotificationsRead — 알림 일괄 읽음 처리', () => {
    beforeEach(() => {
        batches.length = 0;
        pending = [];
        failCommit = false;
        vi.clearAllMocks();
    });

    it('여러 건을 문서별 updateDoc 이 아니라 한 번의 배치 커밋으로 쓴다', async () => {
        await markNotificationsRead(['n1', 'n2', 'n3']);
        expect(batches).toEqual([['n1', 'n2', 'n3']]);
        expect(updateDoc).not.toHaveBeenCalled();
    });

    it('450건마다 배치를 나눈다', async () => {
        const ids = Array.from({ length: NOTIFICATION_READ_BATCH_SIZE * 2 + 1 }, (_, i) => `n${i}`);
        await markNotificationsRead(ids);
        expect(batches.map(b => b.length)).toEqual([NOTIFICATION_READ_BATCH_SIZE, NOTIFICATION_READ_BATCH_SIZE, 1]);
        expect(batches.flat()).toEqual(ids);
    });

    it('빈 목록이면 아무것도 쓰지 않고, 중복·빈 id 는 한 번만/건너뛴다', async () => {
        await markNotificationsRead([]);
        expect(batches).toEqual([]);

        await markNotificationsRead(['n1', '', 'n1', 'n2']);
        expect(batches).toEqual([['n1', 'n2']]);
    });

    it('커밋이 실패하면 보고하고 오류를 그대로 던진다', async () => {
        failCommit = true;
        await expect(markNotificationsRead(['n1'])).rejects.toThrow('permission-denied');
        expect(captureError).toHaveBeenCalledWith(expect.any(Error), expect.objectContaining({ context: 'markNotificationsRead' }));
    });
});
