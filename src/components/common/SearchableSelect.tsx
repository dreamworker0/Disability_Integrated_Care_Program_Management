import { useState, useRef, useEffect, useId } from 'react';
import { ChevronDown, X } from 'lucide-react';

export interface SearchableOption {
  value: string;
  label: string;
}

interface SearchableSelectProps {
  options: SearchableOption[];
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  emptyLabel?: string;
  className?: string;
  /** 입력(combobox)의 id — `<label htmlFor={id}>` 로 이름을 연결한다 */
  id?: string;
  /** 보이는 label 이 없을 때의 접근 가능한 이름 */
  'aria-label'?: string;
  /** 화면의 다른 요소를 이름으로 쓸 때 그 요소의 id */
  'aria-labelledby'?: string;
}

/**
 * 검색 가능한 셀렉트 — WAI-ARIA APG "Editable Combobox With List Autocomplete" 패턴.
 * 입력이 role="combobox" 이고 포커스는 입력에 둔 채 aria-activedescendant 로 강조 항목을 알린다.
 * ↓/↑ 이동(닫혀 있으면 열기), Enter 선택, Esc 닫기(포커스는 입력에 남음), Tab·바깥 클릭으로 닫기.
 */
export default function SearchableSelect({
  options,
  value,
  onChange,
  placeholder = '검색...',
  emptyLabel = '선택 안 함',
  className = '',
  id,
  'aria-label': ariaLabel,
  'aria-labelledby': ariaLabelledBy,
}: SearchableSelectProps) {
  const [query, setQuery] = useState('');
  const [isOpen, setIsOpen] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState<number>(-1);

  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const itemRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const baseId = useId();
  const inputId = id ?? `${baseId}-input`;
  const listboxId = `${baseId}-listbox`;
  const optionId = (index: number) => `${baseId}-option-${index}`;

  const selectedLabel = options.find(o => o.value === value)?.label ?? '';

  // 필터링 (+선택 안 함 포함하여 index 0으로 취급)
  const filtered = query.trim()
    ? options.filter(o => o.label.includes(query))
    : options;

  // index 0 = "선택 안 함", 1~ = filtered items
  const totalItems = filtered.length + 1;

  const open = () => {
    setIsOpen(true);
    setQuery('');
    setHighlightedIndex(-1);
  };

  const close = () => {
    setIsOpen(false);
    setQuery('');
    setHighlightedIndex(-1);
  };

  // 외부 클릭 시 닫기
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        close();
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // 하이라이트된 항목 자동 스크롤 (jsdom 등 scrollIntoView 가 없는 환경 대비)
  useEffect(() => {
    if (highlightedIndex >= 0) {
      itemRefs.current[highlightedIndex]?.scrollIntoView?.({ block: 'nearest' });
    }
  }, [highlightedIndex]);

  // 선택 후에도 포커스는 입력에 남긴다 — 예전처럼 blur 하면 키보드 사용자의 포커스가 문서 처음으로 날아간다
  const handleSelect = (option: SearchableOption | null) => {
    onChange(option ? option.value : '');
    close();
  };

  const handleClear = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    onChange('');
    close();
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!isOpen) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Enter') {
        e.preventDefault();
        setIsOpen(true);
        setQuery('');
        setHighlightedIndex(e.key === 'ArrowUp' ? totalItems - 1 : 0);
      }
      return;
    }

    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault();
        setHighlightedIndex(prev => (prev + 1) % totalItems);
        break;

      case 'ArrowUp':
        e.preventDefault();
        setHighlightedIndex(prev => (prev - 1 + totalItems) % totalItems);
        break;

      case 'Enter':
        e.preventDefault();
        if (highlightedIndex === 0) {
          handleSelect(null); // 선택 안 함
        } else if (highlightedIndex > 0 && filtered[highlightedIndex - 1]) {
          handleSelect(filtered[highlightedIndex - 1]);
        } else if (filtered.length > 0) {
          handleSelect(filtered[0]);
        }
        break;

      case 'Escape':
        // 목록만 닫고 포커스는 입력에 둔다. 바깥 모달이 같이 닫히지 않게 기본 처리를 막는다.
        e.preventDefault();
        close();
        break;

      case 'Tab':
        close();
        break;

      default:
        break;
    }
  };

  const activeDescendant = isOpen && highlightedIndex >= 0 && highlightedIndex < totalItems
    ? optionId(highlightedIndex)
    : undefined;

  return (
    <div ref={containerRef} className={`relative ${className}`}>
      {/* 단일 input — 항상 동일 크기 유지 */}
      <div className="relative flex items-center">
        <input
          ref={inputRef}
          id={inputId}
          type="text"
          role="combobox"
          aria-expanded={isOpen}
          aria-controls={isOpen ? listboxId : undefined}
          aria-autocomplete="list"
          aria-activedescendant={activeDescendant}
          aria-label={ariaLabel}
          aria-labelledby={ariaLabelledBy}
          value={isOpen ? query : selectedLabel}
          onChange={e => {
            setQuery(e.target.value);
            setIsOpen(true);
            setHighlightedIndex(-1);
          }}
          onFocus={open}
          onClick={() => { if (!isOpen) open(); }}
          onKeyDown={handleKeyDown}
          placeholder={isOpen ? placeholder : emptyLabel}
          className={`w-full input py-1.5 text-sm pr-14 truncate ${
            !isOpen && !selectedLabel ? 'text-surface-500 dark:text-surface-400 placeholder:text-surface-400' : ''
          }`}
          autoComplete="off"
        />
        <span className="absolute right-1 flex items-center gap-0.5">
          {value && !isOpen && (
            <span
              role="button"
              tabIndex={0}
              onMouseDown={handleClear}
              onKeyDown={e => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  e.stopPropagation();
                  onChange('');
                  close();
                }
              }}
              className="p-0.5 text-surface-500 dark:text-surface-400 hover:text-red-500 rounded transition-colors cursor-pointer"
              title="선택 해제"
              aria-label="선택 해제"
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
            </span>
          )}
          <ChevronDown
            aria-hidden="true"
            className={`w-4 h-4 text-surface-500 dark:text-surface-400 transition-transform pointer-events-none ${isOpen ? 'rotate-180' : ''}`}
          />
        </span>
      </div>

      {/* 드롭다운 목록 */}
      {isOpen && (
        <div
          className="absolute z-50 mt-1 left-0 w-full bg-white dark:bg-surface-800 border border-surface-200 dark:border-surface-700 rounded-lg shadow-lg max-h-52 overflow-y-auto"
        >
          <div
            role="listbox"
            id={listboxId}
            aria-labelledby={ariaLabelledBy}
            aria-label={ariaLabelledBy ? undefined : ariaLabel ? `${ariaLabel} 목록` : '선택 목록'}
          >
            {/* index 0: 선택 안 함 — 항목은 포커스를 받지 않는다(포커스는 입력에, 강조는 aria-activedescendant) */}
            <button
              type="button"
              role="option"
              id={optionId(0)}
              tabIndex={-1}
              aria-selected={!value}
              ref={el => { itemRefs.current[0] = el; }}
              onMouseDown={e => { e.preventDefault(); handleSelect(null); }}
              className={`w-full px-3 py-2 text-left text-sm transition-colors border-b border-surface-100 dark:border-surface-700 ${
                highlightedIndex === 0
                  ? 'bg-primary-100 dark:bg-primary-900/40 text-primary-700 dark:text-primary-300'
                  : 'text-surface-500 dark:text-surface-400 hover:bg-surface-50 dark:hover:bg-surface-700'
              }`}
            >
              {emptyLabel}
            </button>

            {filtered.map((option, i) => {
              const itemIndex = i + 1; // 0은 "선택 안 함"
              return (
                <button
                  key={option.value}
                  type="button"
                  role="option"
                  id={optionId(itemIndex)}
                  tabIndex={-1}
                  aria-selected={option.value === value}
                  ref={el => { itemRefs.current[itemIndex] = el; }}
                  onMouseDown={e => { e.preventDefault(); handleSelect(option); }}
                  className={`w-full px-3 py-2 text-left text-sm transition-colors ${
                    highlightedIndex === itemIndex
                      ? 'bg-primary-100 dark:bg-primary-900/40 text-primary-700 dark:text-primary-300 font-medium'
                      : option.value === value
                        ? 'bg-primary-50 dark:bg-primary-900/30 text-primary-700 dark:text-primary-300 font-medium'
                        : 'text-surface-800 dark:text-surface-200 hover:bg-primary-50 dark:hover:bg-primary-900/20'
                  }`}
                >
                  {option.label}
                </button>
              );
            })}
          </div>

          {filtered.length === 0 && (
            <div role="status" className="px-3 py-3 text-sm text-surface-500 dark:text-surface-400 text-center">
              검색 결과 없음
            </div>
          )}
        </div>
      )}
    </div>
  );
}
