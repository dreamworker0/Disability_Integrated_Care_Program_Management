import { useEffect, useRef, type RefObject } from 'react';

/**
 * useDialogA11y — 모달(dialog)의 키보드 접근성 공통 처리.
 * 사용 컴포넌트: ModalShell, ConfirmModal, 그 밖에 ModalShell 을 쓰지 않는 모달들
 *
 * - 열릴 때: 직전 포커스 요소를 기억하고, `initialFocusRef` → 대화상자 안 첫 포커스 가능 요소
 *   → 대화상자 자체(tabIndex=-1 필요) 순으로 포커스를 옮긴다.
 * - 열린 동안: Tab / Shift+Tab 이 대화상자 밖으로 나가지 않게 순환시킨다(포커스 트랩).
 * - Esc: `closeOnEsc` 가 true 이고 `onClose` 가 있으면 닫는다.
 * - 닫힐 때(또는 언마운트): 기억해 둔 요소로 포커스를 되돌린다.
 *
 * 모달이 중첩되면(예: 모달 위의 ConfirmModal) **가장 위 모달만** Tab·Esc 를 처리한다.
 * 그래야 Esc 한 번에 두 모달이 같이 닫히지 않는다.
 */

const FOCUSABLE_SELECTOR = [
    'a[href]',
    'area[href]',
    'button:not([disabled])',
    'input:not([disabled]):not([type="hidden"])',
    'select:not([disabled])',
    'textarea:not([disabled])',
    'iframe',
    '[contenteditable="true"]',
    '[tabindex]:not([tabindex="-1"])',
].join(',');

/** 대화상자 안에서 Tab 으로 도달 가능한 요소 목록 (DOM 순서). */
export function getFocusableElements(container: HTMLElement): HTMLElement[] {
    return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
        (el) => el.tabIndex !== -1 && !el.closest('[hidden],[inert],[aria-hidden="true"]'),
    );
}

interface DialogEntry {
    token: symbol;
    ref: RefObject<HTMLElement | null>;
}

/** 열린 대화상자 스택 — 나중에 열린 것이 위. */
const dialogStack: DialogEntry[] = [];

/**
 * 가장 위(활성) 대화상자. 기본은 마지막으로 열린 것이지만, 부모·자식 모달이 같은 렌더에서
 * 함께 열리면 effect 가 자식부터 실행돼 순서가 뒤집히므로 DOM 상 안쪽에 있는 대화상자를 우선한다.
 */
function topDialog(): DialogEntry | undefined {
    let top = dialogStack[dialogStack.length - 1];
    if (!top) return undefined;
    for (let guard = 0; guard < dialogStack.length; guard++) {
        const el = top.ref.current;
        const inner = el ? dialogStack.find((d) => d !== top && d.ref.current && el.contains(d.ref.current)) : undefined;
        if (!inner) break;
        top = inner;
    }
    return top;
}

export interface UseDialogA11yOptions {
    /** 대화상자가 열려 있는지 */
    isOpen: boolean;
    /** role="dialog" 가 붙은 컨테이너 */
    dialogRef: RefObject<HTMLElement | null>;
    /** Esc 로 닫을 때 호출 */
    onClose?: () => void;
    /** Esc 키로 닫기. 기본 true */
    closeOnEsc?: boolean;
    /** 열릴 때 처음 포커스할 요소. 없으면 첫 포커스 가능 요소 */
    initialFocusRef?: RefObject<HTMLElement | null>;
    /** 닫힐 때 직전 포커스 요소로 되돌릴지. 기본 true */
    restoreFocus?: boolean;
}

export function useDialogA11y({
    isOpen,
    dialogRef,
    onClose,
    closeOnEsc = true,
    initialFocusRef,
    restoreFocus = true,
}: UseDialogA11yOptions): void {
    // 최신 콜백/옵션을 ref 로 보관 — 열린 동안 effect 를 다시 돌리지 않기 위해
    const onCloseRef = useRef(onClose);
    const closeOnEscRef = useRef(closeOnEsc);
    const restoreFocusRef = useRef(restoreFocus);
    useEffect(() => {
        onCloseRef.current = onClose;
        closeOnEscRef.current = closeOnEsc;
        restoreFocusRef.current = restoreFocus;
    });

    // 열리는 순간(렌더 시점)의 포커스 요소를 기억한다. effect 시점에는 자식의 autoFocus 가
    // 이미 포커스를 가져갔을 수 있어서, 렌더 중에 잡아야 '트리거 버튼'을 놓치지 않는다.
    const wasOpenRef = useRef(false);
    const previouslyFocusedRef = useRef<HTMLElement | null>(null);
    if (isOpen && !wasOpenRef.current && typeof document !== 'undefined') {
        const active = document.activeElement;
        if (active instanceof HTMLElement && active !== document.body && !dialogRef.current?.contains(active)) {
            previouslyFocusedRef.current = active;
        }
    }

    useEffect(() => {
        wasOpenRef.current = isOpen;
        if (!isOpen) return;
        const token = Symbol('dialog');
        dialogStack.push({ token, ref: dialogRef });
        const previouslyFocused = previouslyFocusedRef.current;

        const dialog = dialogRef.current;
        if (dialog && !dialog.contains(document.activeElement)) {
            const target = initialFocusRef?.current ?? getFocusableElements(dialog)[0] ?? dialog;
            target.focus();
        }

        const isTop = () => topDialog()?.token === token;

        // Esc 는 버블 단계에서 처리한다 — 모달 안의 드롭다운·인라인 편집이 Esc 를 먼저 소비
        // (stopPropagation/preventDefault)하면 모달은 닫히지 않는다.
        const handleEscape = (e: KeyboardEvent) => {
            if (e.key !== 'Escape' || e.defaultPrevented || !isTop()) return;
            if (closeOnEscRef.current && onCloseRef.current) {
                e.stopPropagation();
                onCloseRef.current();
            }
        };

        // Tab 트랩은 캡처 단계에서 처리한다 — 카드가 onKeyDown 에서 stopPropagation 을 해도
        // (React 는 루트에서 네이티브 전파를 멈춘다) 트랩이 빠지지 않게.
        const handleTab = (e: KeyboardEvent) => {
            if (e.key !== 'Tab' || !isTop()) return;
            const container = dialogRef.current;
            if (!container) return;
            const focusable = getFocusableElements(container);
            if (focusable.length === 0) {
                e.preventDefault();
                container.focus();
                return;
            }
            const first = focusable[0];
            const last = focusable[focusable.length - 1];
            const active = document.activeElement;
            if (!container.contains(active)) {
                e.preventDefault();
                (e.shiftKey ? last : first).focus();
            } else if (e.shiftKey && (active === first || active === container)) {
                e.preventDefault();
                last.focus();
            } else if (!e.shiftKey && active === last) {
                e.preventDefault();
                first.focus();
            }
        };

        document.addEventListener('keydown', handleEscape);
        document.addEventListener('keydown', handleTab, true);
        return () => {
            document.removeEventListener('keydown', handleEscape);
            document.removeEventListener('keydown', handleTab, true);
            const idx = dialogStack.findIndex((d) => d.token === token);
            if (idx !== -1) dialogStack.splice(idx, 1);
            previouslyFocusedRef.current = null;
            if (restoreFocusRef.current && previouslyFocused && previouslyFocused.isConnected) {
                previouslyFocused.focus();
            }
        };
        // initialFocusRef/dialogRef 는 ref 객체라 안정적이다 — 열림 상태 변화에만 반응한다
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [isOpen]);
}
