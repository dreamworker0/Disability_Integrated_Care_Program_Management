import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, waitFor, act } from '@testing-library/react';

// --- 공통 의존성 mock ---
let mockOrgId: string | undefined = 'org1';
vi.mock('../../hooks/useAuth', () => ({
    useAuth: () => ({ userData: mockOrgId ? { organizationId: mockOrgId } : null }),
}));

const mockShowToast = vi.fn();
vi.mock('../../hooks/useToast', () => ({
    useToast: () => ({ showToast: mockShowToast }),
}));

const mockConfirm = vi.fn();
vi.mock('../../hooks/useConfirm', () => ({
    useConfirm: () => ({ confirm: mockConfirm }),
}));

vi.mock('../../lib/logger', () => ({
    logger: { error: vi.fn() },
}));

import useSettingsHistory, { type SettingsHistoryMessages } from '../../hooks/useSettingsHistory';
import type { EffectiveFromSettingsStore } from '../../lib/firestore/effectiveFromSettingsStore';

interface TestSetting { id: string; effectiveFrom: string; value: number }
interface TestFormData { effectiveFrom: string; value: number }

const mockGetAll = vi.fn();
const mockAdd = vi.fn();
const mockUpdate = vi.fn();
const mockRemove = vi.fn();
const store: EffectiveFromSettingsStore<TestSetting, TestFormData> = {
    getAll: mockGetAll,
    add: mockAdd,
    update: mockUpdate,
    remove: mockRemove,
};

const MESSAGES: SettingsHistoryMessages = {
    loadErrorLog: '로드 실패:',
    loadErrorToast: '불러오지 못했습니다.',
    addDuplicate: ym => `${ym} 중복`,
    addSuccess: '추가되었습니다.',
    addErrorLog: '추가 실패:',
    addErrorToast: '추가에 실패했습니다.',
    updateDuplicate: ym => `${ym} 수정 중복`,
    updateSuccess: '수정되었습니다.',
    updateErrorLog: '수정 실패:',
    updateErrorToast: '수정에 실패했습니다.',
    deleteConfirm: '삭제하시겠습니까?',
    deleteSuccess: '삭제되었습니다.',
    deleteErrorLog: '삭제 실패:',
    deleteErrorToast: '삭제에 실패했습니다.',
};

const renderSettingsHistory = () => renderHook(() => useSettingsHistory(store, MESSAGES));

describe('useSettingsHistory', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mockOrgId = 'org1';
        mockGetAll.mockResolvedValue([
            { id: 's1', effectiveFrom: '2026-01', value: 1 },
        ]);
    });

    it('마운트 시 이력을 로드한다', async () => {
        const { result } = renderSettingsHistory();

        await waitFor(() => expect(result.current.loading).toBe(false));
        expect(mockGetAll).toHaveBeenCalledWith('org1');
        expect(result.current.settings).toEqual([{ id: 's1', effectiveFrom: '2026-01', value: 1 }]);
    });

    it('orgId 가 없으면 조회 없이 즉시 로딩을 해제한다', async () => {
        mockOrgId = undefined;
        const { result } = renderSettingsHistory();

        await waitFor(() => expect(result.current.loading).toBe(false));
        expect(mockGetAll).not.toHaveBeenCalled();
    });

    it('로드 실패 시 에러 토스트를 띄우고 로딩을 해제한다', async () => {
        mockGetAll.mockRejectedValueOnce(new Error('unavailable'));
        const { result } = renderSettingsHistory();

        await waitFor(() => expect(result.current.loading).toBe(false));
        expect(mockShowToast).toHaveBeenCalledWith('불러오지 못했습니다.', 'error');
        expect(result.current.settings).toEqual([]);
    });

    it('같은 effectiveFrom 이 이미 있으면 추가를 막는다', async () => {
        const { result } = renderSettingsHistory();
        await waitFor(() => expect(result.current.loading).toBe(false));

        let ok = true;
        await act(async () => {
            ok = await result.current.handleAdd({ effectiveFrom: '2026-01', value: 2 });
        });

        expect(ok).toBe(false);
        expect(mockAdd).not.toHaveBeenCalled();
        expect(mockShowToast).toHaveBeenCalledWith('2026-01 중복', 'error');
    });

    it('추가 성공 시 effectiveFrom 내림차순으로 상태에 반영한다', async () => {
        mockAdd.mockResolvedValue('new-id');
        const { result } = renderSettingsHistory();
        await waitFor(() => expect(result.current.loading).toBe(false));

        let ok = false;
        await act(async () => {
            ok = await result.current.handleAdd({ effectiveFrom: '2026-05', value: 3 });
        });

        expect(ok).toBe(true);
        expect(mockAdd).toHaveBeenCalledWith('org1', { effectiveFrom: '2026-05', value: 3 });
        expect(result.current.settings.map(s => s.id)).toEqual(['new-id', 's1']);
        expect(mockShowToast).toHaveBeenCalledWith('추가되었습니다.', 'success');
    });

    it('추가 실패 시 false 를 반환하고 saving 을 해제한다', async () => {
        mockAdd.mockRejectedValueOnce(new Error('denied'));
        const { result } = renderSettingsHistory();
        await waitFor(() => expect(result.current.loading).toBe(false));

        let ok = true;
        await act(async () => {
            ok = await result.current.handleAdd({ effectiveFrom: '2026-05', value: 3 });
        });

        expect(ok).toBe(false);
        expect(result.current.saving).toBe(false);
        expect(mockShowToast).toHaveBeenCalledWith('추가에 실패했습니다.', 'error');
    });

    it('수정 시 다른 문서와 effectiveFrom 이 겹치면 막는다', async () => {
        mockGetAll.mockResolvedValue([
            { id: 's1', effectiveFrom: '2026-01', value: 1 },
            { id: 's2', effectiveFrom: '2026-02', value: 2 },
        ]);
        const { result } = renderSettingsHistory();
        await waitFor(() => expect(result.current.loading).toBe(false));

        let ok = true;
        await act(async () => {
            ok = await result.current.handleUpdate('s2', { effectiveFrom: '2026-01' });
        });

        expect(ok).toBe(false);
        expect(mockUpdate).not.toHaveBeenCalled();
        expect(mockShowToast).toHaveBeenCalledWith('2026-01 수정 중복', 'error');
    });

    it('수정 성공 시 해당 문서만 병합하고 다시 내림차순 정렬한다', async () => {
        mockUpdate.mockResolvedValue(undefined);
        const { result } = renderSettingsHistory();
        await waitFor(() => expect(result.current.loading).toBe(false));

        await act(async () => {
            await result.current.handleUpdate('s1', { value: 99 });
        });

        expect(mockUpdate).toHaveBeenCalledWith('org1', 's1', { value: 99 });
        expect(result.current.settings).toEqual([{ id: 's1', effectiveFrom: '2026-01', value: 99 }]);
        expect(mockShowToast).toHaveBeenCalledWith('수정되었습니다.', 'success');
    });

    it('삭제는 confirm 을 거치고, 취소하면 아무것도 하지 않는다', async () => {
        mockConfirm.mockResolvedValue(false);
        const { result } = renderSettingsHistory();
        await waitFor(() => expect(result.current.loading).toBe(false));

        await act(async () => {
            await result.current.handleDelete('s1');
        });

        expect(mockConfirm).toHaveBeenCalledWith({ message: '삭제하시겠습니까?', confirmColor: 'danger' });
        expect(mockRemove).not.toHaveBeenCalled();
        expect(result.current.settings).toHaveLength(1);
    });

    it('삭제 확인 시 상태에서 제거한다', async () => {
        mockConfirm.mockResolvedValue(true);
        mockRemove.mockResolvedValue(undefined);
        const { result } = renderSettingsHistory();
        await waitFor(() => expect(result.current.loading).toBe(false));

        await act(async () => {
            await result.current.handleDelete('s1');
        });

        expect(mockRemove).toHaveBeenCalledWith('org1', 's1');
        expect(result.current.settings).toEqual([]);
        expect(mockShowToast).toHaveBeenCalledWith('삭제되었습니다.', 'success');
    });
});
