import { useState } from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import ModalShell from '../../components/common/ModalShell';
import ConfirmModal from '../../components/common/ConfirmModal';

/** 트리거 버튼 → ModalShell 열기/닫기 하네스 */
function Harness({ closeOnEsc, onCloseSpy }: { closeOnEsc?: boolean; onCloseSpy?: () => void }) {
    const [open, setOpen] = useState(false);
    const close = () => {
        onCloseSpy?.();
        setOpen(false);
    };
    return (
        <>
            <button type="button" onClick={() => setOpen(true)}>열기</button>
            <ModalShell isOpen={open} onClose={close} closeOnEsc={closeOnEsc} ariaLabelledBy="shell-title">
                <h2 id="shell-title">테스트 모달</h2>
                <button type="button" onClick={close}>첫 버튼</button>
                <input aria-label="이름" />
                <button type="button">마지막 버튼</button>
            </ModalShell>
        </>
    );
}

function openModal() {
    const trigger = screen.getByRole('button', { name: '열기' });
    trigger.focus();
    fireEvent.click(trigger);
    return trigger;
}

describe('ModalShell 접근성 (useDialogA11y)', () => {
    it('role="dialog" + aria-modal + 제목으로 이름을 갖는다', () => {
        render(<Harness />);
        openModal();
        const dialog = screen.getByRole('dialog', { name: '테스트 모달' });
        expect(dialog).toHaveAttribute('aria-modal', 'true');
        expect(dialog).toHaveAttribute('aria-labelledby', 'shell-title');
    });

    it('열리면 대화상자 안 첫 포커스 가능 요소로 포커스가 이동한다', () => {
        render(<Harness />);
        openModal();
        expect(screen.getByRole('button', { name: '첫 버튼' })).toHaveFocus();
    });

    it('Tab/Shift+Tab 이 대화상자 안에서 순환한다(포커스 트랩)', () => {
        render(<Harness />);
        openModal();
        const first = screen.getByRole('button', { name: '첫 버튼' });
        const last = screen.getByRole('button', { name: '마지막 버튼' });

        last.focus();
        fireEvent.keyDown(last, { key: 'Tab' });
        expect(first).toHaveFocus();

        fireEvent.keyDown(first, { key: 'Tab', shiftKey: true });
        expect(last).toHaveFocus();
    });

    it('포커스가 대화상자 밖에 있으면 Tab 이 안으로 되돌린다', () => {
        render(<Harness />);
        const trigger = openModal();
        trigger.focus();
        fireEvent.keyDown(trigger, { key: 'Tab' });
        expect(screen.getByRole('button', { name: '첫 버튼' })).toHaveFocus();
    });

    it('Esc 로 닫힌다(기본값) — 닫히면 열기 직전 요소로 포커스가 돌아간다', () => {
        const onClose = vi.fn();
        render(<Harness onCloseSpy={onClose} />);
        const trigger = openModal();
        fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
        expect(onClose).toHaveBeenCalledTimes(1);
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
        expect(trigger).toHaveFocus();
    });

    it('closeOnEsc={false} 이면 Esc 로 닫히지 않는다(입력 유실 방지 opt-out)', () => {
        const onClose = vi.fn();
        render(<Harness closeOnEsc={false} onCloseSpy={onClose} />);
        openModal();
        fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
        expect(onClose).not.toHaveBeenCalled();
        expect(screen.getByRole('dialog')).toBeInTheDocument();
    });

    it('버튼으로 닫아도 포커스가 트리거로 돌아간다', () => {
        render(<Harness />);
        const trigger = openModal();
        fireEvent.click(screen.getByRole('button', { name: '첫 버튼' }));
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
        expect(trigger).toHaveFocus();
    });

    it('중첩 모달에서는 Esc 가 가장 위 모달만 닫는다', () => {
        const outerClose = vi.fn();
        const innerCancel = vi.fn();
        render(
            <ModalShell isOpen onClose={outerClose} ariaLabel="바깥 모달">
                <button type="button">바깥 버튼</button>
                <ConfirmModal open title="확인" message="진행할까요?" onCancel={innerCancel} />
            </ModalShell>,
        );
        fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
        expect(innerCancel).toHaveBeenCalledTimes(1);
        expect(outerClose).not.toHaveBeenCalled();
    });

    it('ConfirmModal 은 열리면 확인 버튼에 포커스한다', () => {
        render(<ConfirmModal open title="삭제" message="삭제할까요?" confirmText="삭제" />);
        expect(screen.getByRole('dialog', { name: '삭제' })).toHaveAttribute('aria-modal', 'true');
        expect(screen.getByRole('button', { name: '삭제' })).toHaveFocus();
    });
});
