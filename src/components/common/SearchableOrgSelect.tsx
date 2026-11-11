import React, { useState, useRef, useEffect, useId } from 'react';
import { ChevronDown, Search, Check } from 'lucide-react';

interface Option {
    id: string;
    name: string;
}

interface Props {
    options: Option[];
    value: string;
    onChange: (value: string) => void;
    placeholder?: string;
    allOptionLabel?: string;
    /** 트리거 버튼의 id — `<label htmlFor={id}>` 로 이름을 연결한다 */
    id?: string;
    /** 보이는 label 이 없을 때의 이름. 현재 선택값과 함께 읽힌다(예: '통계 대상 기관: 전체 기관 통계') */
    'aria-label'?: string;
    /** 화면의 다른 요소를 이름으로 쓸 때 그 요소의 id. 현재 선택값과 함께 읽힌다 */
    'aria-labelledby'?: string;
}

/**
 * 검색 가능한 기관 선택 — 버튼을 누르면 검색 입력(role="combobox") + 목록(role="listbox")이 열린다.
 * - 버튼: aria-haspopup="listbox", aria-expanded, ↓/↑ 로도 열림
 * - 검색 입력: ↓/↑/Home/End 로 강조 이동(aria-activedescendant), Enter 선택, Esc 닫기 → 버튼으로 포커스 복귀,
 *   Tab·바깥 클릭으로 닫기
 */
export default function SearchableOrgSelect({
    options,
    value,
    onChange,
    placeholder = '기관명 검색...',
    allOptionLabel = '전체 기관 통계',
    id,
    'aria-label': ariaLabel,
    'aria-labelledby': ariaLabelledBy,
}: Props) {
    const [isOpen, setIsOpen] = useState(false);
    const [searchTerm, setSearchTerm] = useState('');
    const [activeIndex, setActiveIndex] = useState(0);
    /** 키보드로 강조를 옮긴 뒤에만 강조 테두리를 그린다(마우스로 열었을 때 모양은 예전 그대로) */
    const [keyboardNav, setKeyboardNav] = useState(false);
    const wrapperRef = useRef<HTMLDivElement>(null);
    const triggerRef = useRef<HTMLButtonElement>(null);
    const optionRefs = useRef<(HTMLButtonElement | null)[]>([]);
    const baseId = useId();
    const valueId = `${baseId}-value`;
    const listboxId = `${baseId}-listbox`;
    const optionId = (index: number) => `${baseId}-option-${index}`;

    useEffect(() => {
        function handleClickOutside(event: MouseEvent) {
            if (wrapperRef.current && !wrapperRef.current.contains(event.target as Node)) {
                setIsOpen(false);
            }
        }
        document.addEventListener('mousedown', handleClickOutside);
        return () => document.removeEventListener('mousedown', handleClickOutside);
    }, []);

    // options에 "전체 기관"을 기본값으로 추가
    const allOptions = [{ id: 'ALL', name: allOptionLabel }, ...options];

    // 검색어로 필터링
    const filteredOptions = allOptions.filter(opt =>
        opt.name.toLowerCase().includes(searchTerm.toLowerCase())
    );

    const selectedOption = allOptions.find(opt => opt.id === value) || allOptions[0];

    // 강조 항목이 보이도록 스크롤 (jsdom 등 scrollIntoView 가 없는 환경 대비)
    useEffect(() => {
        if (isOpen) optionRefs.current[activeIndex]?.scrollIntoView?.({ block: 'nearest' });
    }, [isOpen, activeIndex]);

    const openList = (index?: number) => {
        setSearchTerm('');
        const selectedIndex = allOptions.findIndex(opt => opt.id === selectedOption.id);
        setActiveIndex(index ?? Math.max(selectedIndex, 0));
        setKeyboardNav(index !== undefined);
        setIsOpen(true);
    };

    const closeList = (returnFocus: boolean) => {
        setIsOpen(false);
        setSearchTerm('');
        if (returnFocus) triggerRef.current?.focus();
    };

    const selectOption = (opt: Option) => {
        onChange(opt.id);
        closeList(true);
    };

    const handleTriggerKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
        if (!isOpen && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
            e.preventDefault();
            openList(e.key === 'ArrowUp' ? allOptions.length - 1 : undefined);
        }
    };

    const handleSearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
        const count = filteredOptions.length;
        if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) setKeyboardNav(true);
        switch (e.key) {
            case 'ArrowDown':
                e.preventDefault();
                if (count > 0) setActiveIndex(prev => (prev + 1) % count);
                break;
            case 'ArrowUp':
                e.preventDefault();
                if (count > 0) setActiveIndex(prev => (prev - 1 + count) % count);
                break;
            case 'Home':
                if (count > 0) { e.preventDefault(); setActiveIndex(0); }
                break;
            case 'End':
                if (count > 0) { e.preventDefault(); setActiveIndex(count - 1); }
                break;
            case 'Enter': {
                e.preventDefault();
                const opt = filteredOptions[activeIndex] ?? filteredOptions[0];
                if (opt) selectOption(opt);
                break;
            }
            case 'Escape':
                // 바깥 모달이 같이 닫히지 않게 기본 처리를 막는다
                e.preventDefault();
                closeList(true);
                break;
            case 'Tab':
                closeList(false);
                break;
            default:
                break;
        }
    };

    const activeDescendant = filteredOptions.length > 0 && activeIndex < filteredOptions.length
        ? optionId(activeIndex)
        : undefined;

    return (
        <div className="relative w-full sm:w-64" ref={wrapperRef}>
            <button
                ref={triggerRef}
                id={id}
                type="button"
                aria-haspopup="listbox"
                aria-expanded={isOpen}
                aria-controls={isOpen ? listboxId : undefined}
                aria-labelledby={ariaLabelledBy ? `${ariaLabelledBy} ${valueId}` : undefined}
                aria-label={!ariaLabelledBy && ariaLabel ? `${ariaLabel}: ${selectedOption?.name ?? ''}` : undefined}
                className="w-full flex items-center justify-between p-1.5 px-3 text-sm font-medium rounded-lg border border-surface-200 dark:border-surface-600 bg-white dark:bg-surface-800 text-surface-900 dark:text-surface-100 outline-none focus:ring-2 focus:ring-primary-500 transition-colors"
                onClick={() => (isOpen ? closeList(false) : openList())}
                onKeyDown={handleTriggerKeyDown}
            >
                <span id={valueId} className="truncate pr-2">{selectedOption?.name}</span>
                <ChevronDown aria-hidden="true" className={`w-4 h-4 shrink-0 transition-transform ${isOpen ? 'rotate-180' : ''}`} />
            </button>

            {isOpen && (
                <div className="absolute z-50 w-full mt-1 bg-white dark:bg-surface-800 border border-surface-200 dark:border-surface-600 rounded-lg shadow-lg overflow-hidden flex flex-col max-h-72">
                    <div className="p-2 border-b border-surface-100 dark:border-surface-700 flex items-center gap-2 bg-surface-50 dark:bg-surface-800/50">
                        <Search aria-hidden="true" className="w-4 h-4 text-surface-500 dark:text-surface-400 shrink-0" />
                        <input
                            type="text"
                            role="combobox"
                            aria-expanded={true}
                            aria-controls={listboxId}
                            aria-autocomplete="list"
                            aria-activedescendant={activeDescendant}
                            aria-label={placeholder.replace(/\.+$/, '')}
                            className="w-full bg-transparent text-sm outline-none text-surface-900 dark:text-surface-100 placeholder-surface-400"
                            placeholder={placeholder}
                            value={searchTerm}
                            onChange={(e) => { setSearchTerm(e.target.value); setActiveIndex(0); }}
                            onKeyDown={handleSearchKeyDown}
                            autoComplete="off"
                            autoFocus
                        />
                    </div>
                    <div className="overflow-y-auto">
                        <div
                            role="listbox"
                            id={listboxId}
                            aria-labelledby={ariaLabelledBy}
                            aria-label={ariaLabelledBy ? undefined : (ariaLabel ?? '기관 목록')}
                        >
                            {/* 항목은 포커스를 받지 않는다 — 포커스는 검색 입력에, 강조는 aria-activedescendant */}
                            {filteredOptions.map((opt, index) => (
                                <button
                                    key={opt.id}
                                    ref={el => { optionRefs.current[index] = el; }}
                                    id={optionId(index)}
                                    type="button"
                                    role="option"
                                    tabIndex={-1}
                                    aria-selected={value === opt.id}
                                    className={`w-full text-left px-3 py-2 text-sm flex items-center justify-between hover:bg-surface-100 dark:hover:bg-surface-700 transition-colors ${keyboardNav && index === activeIndex ? 'ring-2 ring-inset ring-primary-500' : ''} ${value === opt.id ? 'bg-primary-50 dark:bg-primary-900/20 text-primary-600 dark:text-primary-400 font-semibold' : 'text-surface-700 dark:text-surface-200'}`}
                                    onMouseDown={(e) => e.preventDefault()}
                                    onClick={() => selectOption(opt)}
                                >
                                    <span className="truncate">{opt.name}</span>
                                    {value === opt.id && <Check aria-hidden="true" className="w-4 h-4 shrink-0" />}
                                </button>
                            ))}
                        </div>
                        {filteredOptions.length === 0 && (
                            <div role="status" className="px-3 py-6 text-sm text-center text-surface-500 dark:text-surface-400">
                                검색 결과가 없습니다.
                            </div>
                        )}
                    </div>
                </div>
            )}
        </div>
    );
}
