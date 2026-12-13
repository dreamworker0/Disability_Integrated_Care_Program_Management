import { checkRateLimitByUid, checkRateLimitByIp, clientIpOf, cleanupExpiredRateLimits } from '../utils/rateLimit';

// Firestore mock
const mockGet = jest.fn();
const mockRunTransaction = jest.fn();
const mockBatchCommit = jest.fn();
const mockBatchDelete = jest.fn();

const mockDocRef = { id: 'test-doc' };
const mockDocIds: string[] = [];
const mockBatch = { delete: mockBatchDelete, commit: mockBatchCommit };

jest.mock('firebase-admin/firestore', () => ({
    getFirestore: () => ({
        collection: () => ({
            doc: (id: string) => { mockDocIds.push(id); return mockDocRef; },
            where: () => ({
                limit: () => ({
                    get: mockGet,
                }),
            }),
        }),
        batch: () => mockBatch,
        runTransaction: mockRunTransaction,
    }),
    FieldValue: {
        increment: (n: number) => ({ _increment: n }),
        serverTimestamp: () => ({ _serverTimestamp: true }),
    },
}));

jest.mock('firebase-functions/https', () => ({
    HttpsError: class HttpsError extends Error {
        code: string;
        constructor(code: string, message: string) {
            super(message);
            this.code = code;
            this.name = 'HttpsError';
        }
    },
}));

describe('rateLimit — Rate Limiting 유틸리티', () => {
    beforeEach(() => {
        jest.clearAllMocks();
        jest.spyOn(console, 'log').mockImplementation();
        jest.spyOn(console, 'warn').mockImplementation();
    });

    afterEach(() => {
        jest.restoreAllMocks();
    });

    describe('checkRateLimitByUid() — 저장소 장애 시 동작', () => {
        it('기본값은 장애 시 통과시킨다 (기능 차단 방지)', async () => {
            mockRunTransaction.mockRejectedValue(new Error('UNAVAILABLE'));
            await expect(checkRateLimitByUid('fn', 'u1', 5, 3600)).resolves.toBeUndefined();
        });

        it('failClosed 면 장애 시 unavailable 로 거부한다 (비용 경로 보호)', async () => {
            mockRunTransaction.mockRejectedValue(new Error('UNAVAILABLE'));
            await expect(
                checkRateLimitByUid('fn', 'u1', 5, 3600, { failClosed: true }),
            ).rejects.toMatchObject({ code: 'unavailable' });
        });

        it('상한 초과는 failClosed 여부와 무관하게 resource-exhausted', async () => {
            mockRunTransaction.mockResolvedValue({ exceeded: true, count: 5 });
            await expect(
                checkRateLimitByUid('fn', 'u1', 5, 3600, { failClosed: true }),
            ).rejects.toMatchObject({ code: 'resource-exhausted' });
        });
    });

    describe('cleanupExpiredRateLimits()', () => {
        it('만료된 문서가 없으면 0을 반환한다', async () => {
            mockGet.mockResolvedValue({ empty: true, docs: [], size: 0 });

            const count = await cleanupExpiredRateLimits();

            expect(count).toBe(0);
            expect(mockBatchCommit).not.toHaveBeenCalled();
        });

        it('만료된 문서를 삭제하고 개수를 반환한다', async () => {
            const mockDocs = [
                { ref: { id: 'doc1' } },
                { ref: { id: 'doc2' } },
                { ref: { id: 'doc3' } },
            ];
            mockGet.mockResolvedValue({ empty: false, docs: mockDocs, size: 3 });
            mockBatchCommit.mockResolvedValue(undefined);

            const count = await cleanupExpiredRateLimits();

            expect(count).toBe(3);
            expect(mockBatchDelete).toHaveBeenCalledTimes(3);
            expect(mockBatchCommit).toHaveBeenCalledTimes(1);
        });
    });
});

// 2026-12-13 보안 점검: IP 를 X-Forwarded-For 맨 앞(요청자가 마음대로 적는 값)에서 읽어 요청마다
// 다른 IP 인 척 상한을 피할 수 있었고, 아주 긴 값으로 문서 ID 한도를 넘기면 실패=통과로 상한이 꺼졌다.
describe('clientIpOf() — 요청자가 꾸밀 수 없는 IP', () => {
    it('X-Forwarded-For 의 맨 뒤(구글이 붙인 실제 접속 IP)를 쓴다', () => {
        expect(clientIpOf({ ip: '6.6.6.6', headers: { 'x-forwarded-for': '6.6.6.6, 203.0.113.7' } })).toBe('203.0.113.7');
    });

    it('요청자가 앞에 아무 값을 적어도 결과가 바뀌지 않는다', () => {
        const a = clientIpOf({ headers: { 'x-forwarded-for': '1.1.1.1, 203.0.113.7' } });
        const b = clientIpOf({ headers: { 'x-forwarded-for': '9.9.9.9, 8.8.8.8, 203.0.113.7' } });
        expect(a).toBe(b);
    });

    it('헤더가 하나뿐이면 그 값, 배열이면 이어 붙인 뒤 맨 뒤 값', () => {
        expect(clientIpOf({ headers: { 'x-forwarded-for': '203.0.113.7' } })).toBe('203.0.113.7');
        expect(clientIpOf({ headers: { 'x-forwarded-for': ['1.1.1.1', '2001:db8::1'] } })).toBe('2001:db8::1');
    });

    it('헤더가 없으면 req.ip, IP 형식이 아니면 null', () => {
        expect(clientIpOf({ ip: '1.2.3.4', headers: {} })).toBe('1.2.3.4');
        expect(clientIpOf({ ip: 'x'.repeat(2000), headers: {} })).toBeNull();
        expect(clientIpOf({ headers: { 'x-forwarded-for': 'not-an-ip' } })).toBeNull();
        expect(clientIpOf(undefined)).toBeNull();
    });
});

describe('checkRateLimitByIp() — 문서 ID', () => {
    beforeEach(() => {
        jest.clearAllMocks();
        mockDocIds.length = 0;
        jest.spyOn(console, 'log').mockImplementation();
        jest.spyOn(console, 'warn').mockImplementation();
        mockRunTransaction.mockImplementation(async (fn: (tx: unknown) => unknown) =>
            fn({ get: async () => ({ exists: false }), set: () => undefined }));
    });

    afterEach(() => {
        jest.restoreAllMocks();
    });

    it('IP 를 그대로 넣지 않고 고정 길이 해시로 넣는다 (아무리 긴 값도 ID 한도 안)', async () => {
        await checkRateLimitByIp('fn', '203.0.113.7', 10, 3600);
        await checkRateLimitByIp('fn', 'x'.repeat(5000), 10, 3600);

        expect(mockDocIds).toHaveLength(2);
        for (const id of mockDocIds) {
            expect(id).not.toContain('203');
            expect(id.length).toBeLessThan(100);
            expect(id).toMatch(/^fn:[0-9a-f]{32}:\d+$/);
        }
    });

    it('같은 IP 는 같은 문서, 다른 IP 는 다른 문서로 센다', async () => {
        await checkRateLimitByIp('fn', '203.0.113.7', 10, 3600);
        await checkRateLimitByIp('fn', '203.0.113.7', 10, 3600);
        await checkRateLimitByIp('fn', '203.0.113.8', 10, 3600);

        expect(mockDocIds[0]).toBe(mockDocIds[1]);
        expect(mockDocIds[2]).not.toBe(mockDocIds[0]);
    });
});
