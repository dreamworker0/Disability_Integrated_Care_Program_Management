import { describe, it, expect, vi, beforeEach } from 'vitest';
import { z } from 'zod';
import { getDocs, addDoc, updateDoc, deleteDoc, orderBy, serverTimestamp } from 'firebase/firestore';

// --- Mock Firestore Functions ---
vi.mock('firebase/firestore', () => ({
    collection: vi.fn(() => 'mock-collection-ref'),
    doc: vi.fn((_db, _root, _orgId, _subCol, id) => ({ id })),
    getDocs: vi.fn(),
    addDoc: vi.fn(),
    updateDoc: vi.fn(),
    deleteDoc: vi.fn(),
    query: vi.fn(() => 'mock-query-ref'),
    orderBy: vi.fn((field, dir) => ({ field, dir })),
    serverTimestamp: vi.fn(() => 'mock-timestamp'),
}));

vi.mock('../../../lib/firebase', () => ({
    db: {},
}));

const mockCaptureError = vi.fn();
vi.mock('../../../lib/sentry', () => ({
    captureError: (...args: unknown[]) => mockCaptureError(...args),
}));

import { createEffectiveFromSettingsStore } from '../../../lib/firestore/effectiveFromSettingsStore';

// 실제 도메인 스키마들과 같은 골격(모든 필드 .catch 폴백)의 축소판 스키마
const TestSettingSchema = z.object({
    id: z.string().catch(''),
    effectiveFrom: z.string().catch(''),
    value: z.coerce.number().catch(0),
});
type TestSetting = z.infer<typeof TestSettingSchema>;
interface TestFormData { effectiveFrom: string; value: number }

const store = createEffectiveFromSettingsStore<TestSetting, TestFormData>({
    subCollection: 'testSettings',
    entityName: 'TestSetting',
    schema: TestSettingSchema,
});

describe('createEffectiveFromSettingsStore', () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    describe('getAll', () => {
        it('effectiveFrom 내림차순 쿼리로 문서를 파싱해 반환한다', async () => {
            vi.mocked(getDocs).mockResolvedValue({
                docs: [
                    { id: 's1', data: () => ({ effectiveFrom: '2026-01', value: 10 }) },
                    { id: 's2', data: () => ({ effectiveFrom: '2025-07', value: '7' }) }, // coerce 확인
                ],
            } as unknown as Awaited<ReturnType<typeof getDocs>>);

            const result = await store.getAll('org1');

            expect(orderBy).toHaveBeenCalledWith('effectiveFrom', 'desc');
            expect(result).toEqual([
                { id: 's1', effectiveFrom: '2026-01', value: 10 },
                { id: 's2', effectiveFrom: '2025-07', value: 7 },
            ]);
        });

        it('손상된 문서는 캡처 후 필드 폴백으로 렌더 가능한 기본값을 반환한다', async () => {
            // 필드 폴백(.catch)이 있으므로 safeParse 자체는 실패하기 어렵다 —
            // 파싱 실패 분기를 강제하려면 스키마가 거부하는 형태(비객체)를 흘린다.
            const RejectingSchema = z.object({
                id: z.string(),
                effectiveFrom: z.string(),
                value: z.number(),
            });
            const strictStore = createEffectiveFromSettingsStore<
                z.infer<typeof RejectingSchema>, TestFormData
            >({
                subCollection: 'testSettings',
                entityName: 'TestSetting',
                schema: {
                    safeParse: input => {
                        const r = RejectingSchema.safeParse(input);
                        return r.success ? r : { success: false, error: { format: () => ({}) } };
                    },
                    parse: input => TestSettingSchema.parse(input) as z.infer<typeof RejectingSchema>,
                },
            });
            vi.mocked(getDocs).mockResolvedValue({
                docs: [{ id: 'bad', data: () => ({ effectiveFrom: 123, value: 'x' }) }],
            } as unknown as Awaited<ReturnType<typeof getDocs>>);

            const result = await strictStore.getAll('org1');

            expect(mockCaptureError).toHaveBeenCalledWith(
                expect.objectContaining({ message: '[Zod] TestSetting bad 파싱 실패' }),
                expect.objectContaining({ context: 'testSettings.fromDoc' }),
            );
            expect(result).toEqual([{ id: 'bad', effectiveFrom: '', value: 0 }]);
        });

        it('조회 실패는 기존 함수명 컨텍스트로 캡처하고 다시 던진다', async () => {
            const boom = new Error('unavailable');
            vi.mocked(getDocs).mockRejectedValue(boom);

            await expect(store.getAll('org1')).rejects.toThrow('unavailable');
            expect(mockCaptureError).toHaveBeenCalledWith(
                boom,
                expect.objectContaining({ context: 'getTestSettings', orgId: 'org1' }),
            );
        });
    });

    describe('add', () => {
        it('폼 데이터에 createdAt/updatedAt 서버 타임스탬프를 붙여 저장하고 새 ID를 반환한다', async () => {
            vi.mocked(addDoc).mockResolvedValue({ id: 'new-id' } as Awaited<ReturnType<typeof addDoc>>);

            const id = await store.add('org1', { effectiveFrom: '2026-03', value: 5 });

            expect(addDoc).toHaveBeenCalledWith('mock-collection-ref', {
                effectiveFrom: '2026-03',
                value: 5,
                createdAt: 'mock-timestamp',
                updatedAt: 'mock-timestamp',
            });
            expect(serverTimestamp).toHaveBeenCalledTimes(2);
            expect(id).toBe('new-id');
        });
    });

    describe('update', () => {
        it('부분 수정에 updatedAt 서버 타임스탬프를 붙여 저장한다', async () => {
            vi.mocked(updateDoc).mockResolvedValue(undefined);

            await store.update('org1', 's1', { value: 9 });

            expect(updateDoc).toHaveBeenCalledWith(
                expect.objectContaining({ id: 's1' }),
                { value: 9, updatedAt: 'mock-timestamp' },
            );
        });
    });

    describe('remove', () => {
        it('문서를 삭제하고, 실패 시 기존 함수명 컨텍스트로 캡처한다', async () => {
            vi.mocked(deleteDoc).mockResolvedValue(undefined);
            await store.remove('org1', 's1');
            expect(deleteDoc).toHaveBeenCalledWith(expect.objectContaining({ id: 's1' }));

            const boom = new Error('denied');
            vi.mocked(deleteDoc).mockRejectedValueOnce(boom);
            await expect(store.remove('org1', 's2')).rejects.toThrow('denied');
            expect(mockCaptureError).toHaveBeenCalledWith(
                boom,
                expect.objectContaining({ context: 'deleteTestSetting', settingId: 's2' }),
            );
        });
    });
});
