import { useEffect, useId, useRef, useState } from 'react';
import { Copy } from 'lucide-react';
import { WEEKDAY_LABELS, type Weekday } from '../../../types/dailyPlanTemplate';
import type { SlotsByWeekdayItems } from './types';

interface Props {
  copyableDays: Weekday[];
  weekdaySlots: SlotsByWeekdayItems;
  onCopy: (w: Weekday) => void;
  /** 트리거 버튼 클래스 (호출처마다 스타일 상이) */
  triggerClassName: string;
  triggerLabel: string;
  /** Copy 아이콘 클래스 (크기 상이) */
  iconClassName: string;
  /** 드롭다운 메뉴 위치 클래스 (예: 'top-full right-0 mt-1') */
  menuClassName: string;
  triggerTitle?: string;
}

/**
 * "다른 요일에서 일정 가져오기" 드롭다운. DailyPlanTemplateModal의 두 중복 구현을 통합.
 *
 * 메뉴 버튼 패턴(WAI-ARIA APG Menu Button): 예전에는 CSS hover 로만 열려 키보드·스크린리더로는
 * 열 수 없었고(숨은 항목은 visibility:hidden 이라 Tab 도 닿지 않음) 터치에서도 불안정했다.
 * - 버튼 클릭/Enter/Space/↓ 로 열고 첫 항목에 포커스, ↑ 로 열면 마지막 항목에 포커스
 * - 메뉴 안 ↑/↓/Home/End 이동, Esc 로 닫고 버튼으로 포커스 복귀, Tab·바깥 클릭으로 닫기
 * - Esc 는 preventDefault 해 바깥 모달(ModalShell)이 같이 닫히지 않게 한다
 */
export default function CopyFromDayDropdown({
  copyableDays,
  weekdaySlots,
  onCopy,
  triggerClassName,
  triggerLabel,
  iconClassName,
  menuClassName,
  triggerTitle,
}: Props) {
  const [isOpen, setIsOpen] = useState(false);
  /** 열릴 때 포커스할 항목 — 'first' | 'last' */
  const [focusTarget, setFocusTarget] = useState<'first' | 'last'>('first');
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const menuId = useId();
  const triggerId = useId();

  const getItems = () =>
    Array.from(menuRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? []);

  const open = (target: 'first' | 'last') => {
    setFocusTarget(target);
    setIsOpen(true);
  };

  const close = (returnFocus: boolean) => {
    setIsOpen(false);
    if (returnFocus) triggerRef.current?.focus();
  };

  // 열리면 항목으로 포커스를 옮긴다
  useEffect(() => {
    if (!isOpen) return;
    const items = getItems();
    (focusTarget === 'last' ? items[items.length - 1] : items[0])?.focus();
  }, [isOpen, focusTarget]);

  // 바깥 클릭(터치 포함) 시 닫기
  useEffect(() => {
    if (!isOpen) return;
    const handlePointerDown = (e: PointerEvent | MouseEvent | TouchEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('touchstart', handlePointerDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('touchstart', handlePointerDown);
    };
  }, [isOpen]);

  const handleTriggerKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      open('first');
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      open('last');
    } else if (e.key === 'Escape' && isOpen) {
      e.preventDefault();
      close(false);
    }
  };

  const handleMenuKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const items = getItems();
    if (items.length === 0) return;
    const current = items.indexOf(document.activeElement as HTMLButtonElement);
    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault();
        items[(current + 1) % items.length].focus();
        break;
      case 'ArrowUp':
        e.preventDefault();
        items[(current - 1 + items.length) % items.length].focus();
        break;
      case 'Home':
        e.preventDefault();
        items[0].focus();
        break;
      case 'End':
        e.preventDefault();
        items[items.length - 1].focus();
        break;
      case 'Escape':
        // 바깥 모달의 Esc 닫기(useDialogA11y)는 defaultPrevented 이벤트를 무시한다
        e.preventDefault();
        close(true);
        break;
      case 'Tab':
        // 포커스는 기본 동작대로 다음 요소로 넘기고 메뉴만 닫는다
        setIsOpen(false);
        break;
      default:
        break;
    }
  };

  return (
    <div className="relative" ref={containerRef}>
      <button
        ref={triggerRef}
        id={triggerId}
        type="button"
        className={triggerClassName}
        title={triggerTitle}
        aria-haspopup="menu"
        aria-expanded={isOpen}
        aria-controls={isOpen ? menuId : undefined}
        onClick={() => (isOpen ? close(false) : open('first'))}
        onKeyDown={handleTriggerKeyDown}
      >
        <Copy className={iconClassName} aria-hidden="true" />
        {triggerLabel}
      </button>
      {isOpen && (
        <div
          ref={menuRef}
          id={menuId}
          role="menu"
          aria-labelledby={triggerId}
          tabIndex={-1}
          onKeyDown={handleMenuKeyDown}
          className={`absolute bg-white dark:bg-surface-800 border border-surface-200 dark:border-surface-700 rounded-xl shadow-lg py-1.5 min-w-[200px] z-20 animate-fade-in ${menuClassName}`}
        >
          {copyableDays.map(w => (
            <button
              key={w}
              type="button"
              role="menuitem"
              tabIndex={-1}
              aria-label={`${WEEKDAY_LABELS[w]}요일에서 가져오기 (${weekdaySlots[w]!.length}개 항목)`}
              onClick={() => {
                onCopy(w);
                close(true);
              }}
              className="w-full text-left px-4 py-2 text-sm text-surface-700 dark:text-surface-200 hover:bg-primary-50 dark:hover:bg-primary-900/30 hover:text-primary-700 dark:hover:text-primary-300 focus:bg-primary-50 dark:focus:bg-primary-900/30 focus:text-primary-700 dark:focus:text-primary-300 focus:outline-none transition-colors flex items-center gap-2 whitespace-nowrap"
            >
              <span className="w-5 h-5 rounded-full bg-amber-100 dark:bg-amber-900/40 text-amber-600 dark:text-amber-400 flex items-center justify-center text-xs font-bold shrink-0">{WEEKDAY_LABELS[w]}</span>
              {weekdaySlots[w]!.length}개 항목
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
