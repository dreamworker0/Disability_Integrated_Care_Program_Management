/**
 * ConfirmModal — 범용 확인/입력 모달
 * - type="confirm": 단순 확인/취소 (삭제, 복원 등)
 * - type="input": 텍스트 입력 + 확인/취소 (폐차 사유 등)
 */
import { useState, useEffect, useRef, useId } from 'react';
import { useDialogA11y } from '../../hooks/useDialogA11y';

interface Props {
    open: boolean;
    title?: string;
    message?: string;
    type?: 'confirm' | 'input';
    inputLabel?: string;
    inputPlaceholder?: string;
    inputDefault?: string;
    confirmText?: string;
    cancelText?: string;
    confirmColor?: 'primary' | 'danger' | 'warning';
    onConfirm?: (value?: string) => void;
    onCancel?: () => void;
}

export default function ConfirmModal({
    open,
    title,
    message,
    type = 'confirm',
    inputLabel,
    inputPlaceholder = '',
    inputDefault = '',
    confirmText = '확인',
    cancelText = '취소',
    confirmColor = 'primary',
    onConfirm,
    onCancel,
}: Props) {
    const [inputValue, setInputValue] = useState(inputDefault);
    const inputRef = useRef<HTMLInputElement>(null);
    const confirmBtnRef = useRef<HTMLButtonElement>(null);
    const dialogRef = useRef<HTMLDivElement>(null);
    const baseId = useId();
    const titleId = `${baseId}-title`;
    const descId = `${baseId}-desc`;
    const inputId = `${baseId}-input`;

    // 모달 열릴 때 입력 기본값 초기화
    useEffect(() => {
        if (open) setInputValue(inputDefault);
    }, [open, inputDefault]);

    // 포커스 이동(input 타입이면 입력칸, 아니면 확인 버튼)·Tab 트랩·Esc 닫기·닫힐 때 포커스 복귀
    useDialogA11y({
        isOpen: open,
        dialogRef,
        onClose: onCancel,
        initialFocusRef: type === 'input' ? inputRef : confirmBtnRef,
    });

    if (!open) return null;

    const handleConfirm = () => {
        if (type === 'input') {
            onConfirm?.(inputValue);
        } else {
            onConfirm?.();
        }
    };

    const handleKeyDown = (e: React.KeyboardEvent) => {
        if (e.key === 'Enter') handleConfirm();
    };

    const btnColors = {
        primary: 'btn-primary',
        danger: 'bg-red-500 hover:bg-red-600 text-white dark:bg-red-600 dark:hover:bg-red-700',
        warning: 'bg-amber-500 hover:bg-amber-600 text-white dark:bg-amber-600 dark:hover:bg-amber-700',
    };

    return (
        <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-black/40">
            <button type="button" aria-label="취소" className="absolute inset-0 cursor-default" onClick={onCancel} />
            <div ref={dialogRef} className="relative glass-card p-6 w-full max-w-sm animate-scale-in" role="dialog" aria-modal="true" aria-labelledby={title ? titleId : undefined} aria-label={title ? undefined : (message || '확인')} aria-describedby={message ? descId : undefined}>
                {title && (
                    <h3 id={titleId} className="text-lg font-semibold text-surface-900 dark:text-surface-100 mb-2">{title}</h3>
                )}
                {message && (
                    <p id={descId} className="text-sm text-surface-600 dark:text-surface-300 mb-4 whitespace-pre-line">{message}</p>
                )}
                {type === 'input' && (
                    <div className="mb-4">
                        {inputLabel && <label htmlFor={inputId} className="label">{inputLabel}</label>}
                        <input
                            ref={inputRef}
                            id={inputId}
                            aria-label={inputLabel ? undefined : (title || '입력')}
                            type="text"
                            value={inputValue}
                            onChange={e => setInputValue(e.target.value)}
                            onKeyDown={handleKeyDown}
                            className="input"
                            placeholder={inputPlaceholder}
                        />
                    </div>
                )}
                <div className="flex gap-3">
                    <button type="button" onClick={onCancel} className="btn-secondary flex-1">{cancelText}</button>
                    <button
                        ref={confirmBtnRef}
                        type="button"
                        onClick={handleConfirm}
                        className={`flex-1 px-4 py-2.5 rounded-xl font-medium transition-all ${btnColors[confirmColor] || btnColors.primary}`}
                    >
                        {confirmText}
                    </button>
                </div>
            </div>
        </div>
    );
}
