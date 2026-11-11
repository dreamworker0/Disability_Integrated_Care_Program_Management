/**
 * ModalShell — 모달의 backdrop + 중앙 정렬 + 카드 컨테이너를 공통화한 순수 구조 래퍼.
 *
 * 프로젝트 전반의 모달이 동일한 backdrop/컨테이너 마크업을 중복 작성하던 것을
 * 한곳으로 모은다. 헤더·바디·푸터는 children 으로 자유롭게 구성한다.
 *
 * 접근성(2026-09 a11y 기본 정비): 카드 컨테이너가 role="dialog" + aria-modal 이고,
 * `ariaLabelledBy`(제목 요소 id) 또는 `ariaLabel` 로 이름을 갖는다. 열리면 포커스가 안으로
 * 들어가고 Tab 이 안에서 순환하며, 닫히면 열기 직전 요소로 포커스가 돌아간다(useDialogA11y).
 *
 * ESC 닫기는 **기본 on** 이다(onClose 가 있을 때). 입력 중인 내용을 Esc 한 번에 잃을 수 있는
 * 모달(일괄 입력 그리드 등)은 `closeOnEsc={false}` 로 명시적으로 끈다.
 * backdrop 클릭 닫기는 같은 이유로 기본 off — 필요한 모달만 opt-in 한다.
 */
import { useRef } from 'react';
import { useDialogA11y } from '../../hooks/useDialogA11y';

interface ModalShellProps {
    /** 열림 여부. false 면 아무것도 렌더하지 않는다. */
    isOpen: boolean;
    children: React.ReactNode;
    /** ESC/backdrop 닫기를 사용할 때 호출된다. */
    onClose?: () => void;
    /** Tailwind max-width 클래스(완전한 클래스명). 기본 'max-w-lg' */
    maxWidthClass?: string;
    /** backdrop z-index 클래스. 중첩 모달은 'z-[80]' 'z-[100]' 등 지정. 기본 'z-50' */
    zIndexClass?: string;
    /** 카드 컨테이너에 추가할 클래스(높이 등). 예: 'h-[90vh]', 'max-h-[80vh]' */
    containerClassName?: string;
    /** backdrop 에 추가할 클래스 */
    backdropClassName?: string;
    /** backdrop(바깥 영역) 클릭 시 onClose 호출. 기본 false */
    closeOnBackdrop?: boolean;
    /** ESC 키 입력 시 onClose 호출. 기본 true — 입력 유실 위험이 있는 모달만 false 로 끈다 */
    closeOnEsc?: boolean;
    /** 대화상자 제목 요소의 id (aria-labelledby). 제목이 보이면 이쪽을 쓴다 */
    ariaLabelledBy?: string;
    /** 보이는 제목이 없을 때의 대화상자 이름 (aria-label) */
    ariaLabel?: string;
    /** 설명 요소의 id (aria-describedby) */
    ariaDescribedBy?: string;
    /** 'alertdialog' — 사용자 응답이 꼭 필요한 긴급 안내(스크린리더가 열리자마자 읽는다). 기본 'dialog' */
    role?: 'dialog' | 'alertdialog';
}

export default function ModalShell({
    isOpen,
    children,
    onClose,
    maxWidthClass = 'max-w-lg',
    zIndexClass = 'z-50',
    containerClassName = '',
    backdropClassName = '',
    closeOnBackdrop = false,
    closeOnEsc = true,
    ariaLabelledBy,
    ariaLabel,
    ariaDescribedBy,
    role = 'dialog',
}: ModalShellProps) {
    const dialogRef = useRef<HTMLDivElement>(null);
    useDialogA11y({ isOpen, dialogRef, onClose, closeOnEsc });

    if (!isOpen) return null;

    return (
        <div
            className={`fixed inset-0 ${zIndexClass} flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm animate-fade-in ${backdropClassName}`}
        >
            {closeOnBackdrop && (
                <button
                    type="button"
                    aria-label="닫기"
                    className="absolute inset-0 cursor-default"
                    onClick={() => onClose?.()}
                />
            )}
            <div
                ref={dialogRef}
                role={role}
                aria-modal="true"
                aria-labelledby={ariaLabelledBy}
                aria-label={ariaLabelledBy ? undefined : ariaLabel}
                aria-describedby={ariaDescribedBy}
                tabIndex={-1}
                className={`relative bg-white dark:bg-surface-900 rounded-2xl shadow-xl w-full ${maxWidthClass} overflow-hidden flex flex-col ${containerClassName} focus:outline-none`}
            >
                {children}
            </div>
        </div>
    );
}
