import { render, screen, fireEvent, act } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import SearchableSelect from '../../components/common/SearchableSelect';
import SearchableOrgSelect from '../../components/common/SearchableOrgSelect';

/** combobox 패턴 회귀 테스트 — 예전에는 id·aria-label prop 이 없어 label 을 연결할 수 없었고 role·aria 상태도 없었다 */

const options = [
    { value: 'a', label: '가나다' },
    { value: 'b', label: '라마바' },
];

function ControlledSelect({ onChange }: { onChange?: (v: string) => void }) {
    const [value, setValue] = useState('');
    return (
        <>
            <label htmlFor="beneficiary-select">이용자</label>
            <SearchableSelect
                id="beneficiary-select"
                options={options}
                value={value}
                onChange={(v) => { setValue(v); onChange?.(v); }}
            />
        </>
    );
}

describe('SearchableSelect', () => {
    it('label 로 이름이 연결된 combobox 다', () => {
        render(<ControlledSelect />);
        const combo = screen.getByRole('combobox', { name: '이용자' });
        expect(combo).toHaveAttribute('aria-expanded', 'false');
        expect(combo).toHaveAttribute('aria-autocomplete', 'list');
    });

    it('aria-label·aria-labelledby 도 받는다', () => {
        const { rerender } = render(<SearchableSelect options={options} value="" onChange={() => {}} aria-label="프로그램" />);
        expect(screen.getByRole('combobox', { name: '프로그램' })).toBeInTheDocument();
        rerender(
            <>
                <span id="ext-label">담당자</span>
                <SearchableSelect options={options} value="" onChange={() => {}} aria-labelledby="ext-label" />
            </>,
        );
        expect(screen.getByRole('combobox', { name: '담당자' })).toBeInTheDocument();
    });

    it('방향키로 강조를 옮기면 aria-activedescendant 가 따라가고 Enter 로 선택한다(포커스는 입력에 남음)', () => {
        const onChange = vi.fn();
        render(<ControlledSelect onChange={onChange} />);
        const combo = screen.getByRole('combobox', { name: '이용자' });
        act(() => combo.focus());
        expect(combo).toHaveAttribute('aria-expanded', 'true');
        const listbox = screen.getByRole('listbox');
        expect(combo).toHaveAttribute('aria-controls', listbox.id);

        fireEvent.keyDown(combo, { key: 'ArrowDown' }); // 0: 선택 안 함
        fireEvent.keyDown(combo, { key: 'ArrowDown' }); // 1: 가나다
        const active = document.getElementById(combo.getAttribute('aria-activedescendant') ?? '');
        expect(active).toHaveAttribute('role', 'option');
        expect(active).toHaveTextContent('가나다');

        fireEvent.keyDown(combo, { key: 'Enter' });
        expect(onChange).toHaveBeenCalledWith('a');
        expect(combo).toHaveAttribute('aria-expanded', 'false');
        expect(document.activeElement).toBe(combo);
        expect(combo).toHaveValue('가나다');
    });

    it('Esc 는 목록만 닫고 포커스를 입력에 둔다', () => {
        render(<ControlledSelect />);
        const combo = screen.getByRole('combobox', { name: '이용자' });
        act(() => combo.focus());
        const notCanceled = fireEvent.keyDown(combo, { key: 'Escape' });
        expect(notCanceled).toBe(false);
        expect(combo).toHaveAttribute('aria-expanded', 'false');
        expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
        expect(document.activeElement).toBe(combo);
    });

    it('항목은 option 이고 선택 상태를 aria-selected 로 알린다', () => {
        render(<SearchableSelect options={options} value="b" onChange={() => {}} aria-label="프로그램" />);
        const combo = screen.getByRole('combobox');
        act(() => combo.focus());
        expect(screen.getByRole('option', { name: '라마바' })).toHaveAttribute('aria-selected', 'true');
        expect(screen.getByRole('option', { name: '가나다' })).toHaveAttribute('aria-selected', 'false');
    });
});

describe('SearchableOrgSelect', () => {
    const orgs = [
        { id: 'o1', name: '가람복지관' },
        { id: 'o2', name: '나래센터' },
    ];

    function ControlledOrg({ onChange }: { onChange?: (v: string) => void }) {
        const [value, setValue] = useState('ALL');
        return (
            <SearchableOrgSelect
                aria-label="통계 대상 기관"
                options={orgs}
                value={value}
                onChange={(v) => { setValue(v); onChange?.(v); }}
            />
        );
    }

    it('트리거 버튼이 이름과 현재 선택값을 함께 알리고 listbox 팝업을 표시한다', () => {
        render(<ControlledOrg />);
        const trigger = screen.getByRole('button', { name: '통계 대상 기관: 전체 기관 통계' });
        expect(trigger).toHaveAttribute('aria-haspopup', 'listbox');
        expect(trigger).toHaveAttribute('aria-expanded', 'false');
    });

    it('↓ 로 열고 검색 combobox 에서 방향키·Enter 로 고르면 버튼으로 포커스가 돌아온다', () => {
        const onChange = vi.fn();
        render(<ControlledOrg onChange={onChange} />);
        const trigger = screen.getByRole('button', { name: /통계 대상 기관/ });
        act(() => trigger.focus());
        fireEvent.keyDown(trigger, { key: 'ArrowDown' });
        expect(trigger).toHaveAttribute('aria-expanded', 'true');

        const combo = screen.getByRole('combobox', { name: '기관명 검색' });
        expect(document.activeElement).toBe(combo);
        expect(combo).toHaveAttribute('aria-controls', screen.getByRole('listbox').id);

        fireEvent.keyDown(combo, { key: 'ArrowDown' });
        const active = document.getElementById(combo.getAttribute('aria-activedescendant') ?? '');
        expect(active).toHaveTextContent('가람복지관');
        fireEvent.keyDown(combo, { key: 'Enter' });

        expect(onChange).toHaveBeenCalledWith('o1');
        expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
        expect(document.activeElement).toBe(trigger);
        expect(trigger).toHaveAccessibleName('통계 대상 기관: 가람복지관');
    });

    it('검색어로 거르면 강조가 첫 결과로 가고, Esc 로 닫으면 버튼으로 포커스가 돌아온다', () => {
        render(<ControlledOrg />);
        const trigger = screen.getByRole('button', { name: /통계 대상 기관/ });
        fireEvent.click(trigger);
        const combo = screen.getByRole('combobox', { name: '기관명 검색' });
        fireEvent.change(combo, { target: { value: '나래' } });
        const options = screen.getAllByRole('option');
        expect(options).toHaveLength(1);
        expect(combo).toHaveAttribute('aria-activedescendant', options[0].id);

        const notCanceled = fireEvent.keyDown(combo, { key: 'Escape' });
        expect(notCanceled).toBe(false);
        expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
        expect(document.activeElement).toBe(trigger);
    });

    it('aria-labelledby 를 주면 외부 이름 + 현재 선택값으로 이름이 붙는다', () => {
        render(
            <>
                <span id="org-label">기관</span>
                <SearchableOrgSelect aria-labelledby="org-label" options={orgs} value="o2" onChange={() => {}} />
            </>,
        );
        expect(screen.getByRole('button', { name: '기관 나래센터' })).toBeInTheDocument();
    });
});
