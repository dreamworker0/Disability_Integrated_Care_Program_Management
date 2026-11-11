/**
 * 전역 확인창 — 스토어(useConfirmStore)와 App 에 마운트되는 GlobalConfirmModal 의 계약.
 *
 * - 입력 모드 옵션(type·inputLabel·inputPlaceholder·inputDefault)이 실제 모달까지 전달돼야 한다.
 *   (예전 App 은 이를 빠뜨려 입력칸 없는 확인창이 뜨고 '' 가 돌아갔다.)
 * - 확인창이 열린 채로 confirm() 이 다시 불리면 이전 요청은 false 로 끝나야 한다.
 *   (예전에는 이전 Promise 가 영영 resolve 되지 않았다.)
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import GlobalConfirmModal from '../../components/common/GlobalConfirmModal';
import { useConfirmStore } from '../../store/useConfirmStore';

beforeEach(() => {
    useConfirmStore.setState({ open: false, options: { message: '' }, resolveCallback: null });
});

describe('useConfirmStore.confirm 재진입', () => {
    it('열린 채로 다시 호출되면 이전 요청을 false 로 끝내고 새 요청만 남긴다', async () => {
        const { confirm, handleConfirm } = useConfirmStore.getState();
        const first = confirm({ message: '첫 번째' });
        const second = confirm({ message: '두 번째' });

        await expect(first).resolves.toBe(false);
        expect(useConfirmStore.getState().options.message).toBe('두 번째');
        expect(useConfirmStore.getState().open).toBe(true);

        handleConfirm();
        await expect(second).resolves.toBe(true);
    });

    it('닫힌 상태에서의 호출은 이전 요청이 없으므로 그대로 동작한다', async () => {
        const { confirm, handleCancel } = useConfirmStore.getState();
        const p = confirm({ message: '삭제할까요?' });
        handleCancel();
        await expect(p).resolves.toBe(false);
    });
});

describe('GlobalConfirmModal', () => {
    it('입력 모드 옵션을 모달에 전달하고 입력값을 돌려준다', async () => {
        render(<GlobalConfirmModal />);

        let pending: Promise<boolean | string | null> = Promise.resolve(null);
        act(() => {
            pending = useConfirmStore.getState().confirm({
                title: '사유 입력',
                message: '사유를 입력하세요',
                type: 'input',
                inputLabel: '사유',
                inputPlaceholder: '예: 일정 변경',
                inputDefault: '기본 사유',
            });
        });

        const input = screen.getByLabelText('사유') as HTMLInputElement;
        expect(input.value).toBe('기본 사유');
        expect(input.placeholder).toBe('예: 일정 변경');

        fireEvent.change(input, { target: { value: '수정한 사유' } });
        fireEvent.click(screen.getByRole('button', { name: '확인' }));

        await expect(pending).resolves.toBe('수정한 사유');
    });

    it('일반 확인 모드에서는 입력칸이 없고 true 를 돌려준다', async () => {
        render(<GlobalConfirmModal />);

        let pending: Promise<boolean | string | null> = Promise.resolve(null);
        act(() => { pending = useConfirmStore.getState().confirm({ message: '진행할까요?' }); });

        expect(screen.queryByRole('textbox')).toBeNull();
        fireEvent.click(screen.getByRole('button', { name: '확인' }));
        await expect(pending).resolves.toBe(true);
    });
});
