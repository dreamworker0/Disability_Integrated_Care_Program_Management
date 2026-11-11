import { render, screen, fireEvent } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import CopyFromDayDropdown from '../../components/admin/DailyPlanTemplate/CopyFromDayDropdown';
import type { Weekday } from '../../types/dailyPlanTemplate';
import type { SlotsByWeekdayItems } from '../../components/admin/DailyPlanTemplate/types';

/** 예전에는 CSS hover 로만 열려 키보드·터치로 열 수 없던 메뉴 — 메뉴 버튼 패턴 회귀 테스트 */

const days = [1, 3] as Weekday[];
const slots = { 1: [{}, {}], 3: [{}] } as unknown as SlotsByWeekdayItems;

function setup(onCopy = vi.fn()) {
    render(
        <CopyFromDayDropdown
            copyableDays={days}
            weekdaySlots={slots}
            onCopy={onCopy}
            triggerClassName="btn"
            triggerLabel="다른 요일에서 가져오기"
            iconClassName="w-4 h-4"
            menuClassName="top-full"
        />,
    );
    return { onCopy, trigger: screen.getByRole('button', { name: /다른 요일에서 가져오기/ }) };
}

describe('CopyFromDayDropdown', () => {
    it('닫힌 상태에서는 메뉴가 없고 버튼이 aria-haspopup/aria-expanded 를 가진다', () => {
        const { trigger } = setup();
        expect(trigger).toHaveAttribute('aria-haspopup', 'menu');
        expect(trigger).toHaveAttribute('aria-expanded', 'false');
        expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    });

    it('클릭(터치)으로 열고 첫 항목에 포커스하며, 다시 누르면 닫힌다', () => {
        const { trigger } = setup();
        fireEvent.click(trigger);
        expect(trigger).toHaveAttribute('aria-expanded', 'true');
        const items = screen.getAllByRole('menuitem');
        expect(items).toHaveLength(2);
        expect(document.activeElement).toBe(items[0]);
        fireEvent.click(trigger);
        expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    });

    it('방향키로 이동하고 Esc 로 닫으면 버튼으로 포커스가 돌아오며 Esc 는 바깥으로 기본 처리되지 않는다', () => {
        const { trigger } = setup();
        trigger.focus();
        fireEvent.keyDown(trigger, { key: 'ArrowDown' });
        const items = screen.getAllByRole('menuitem');
        expect(document.activeElement).toBe(items[0]);
        fireEvent.keyDown(items[0], { key: 'ArrowDown' });
        expect(document.activeElement).toBe(items[1]);
        fireEvent.keyDown(items[1], { key: 'ArrowDown' });
        expect(document.activeElement).toBe(items[0]);
        fireEvent.keyDown(items[0], { key: 'End' });
        expect(document.activeElement).toBe(items[1]);

        const notCanceled = fireEvent.keyDown(items[1], { key: 'Escape' });
        expect(notCanceled).toBe(false); // preventDefault — 바깥 모달이 같이 닫히지 않게
        expect(screen.queryByRole('menu')).not.toBeInTheDocument();
        expect(document.activeElement).toBe(trigger);
    });

    it('ArrowUp 으로 열면 마지막 항목에 포커스한다', () => {
        const { trigger } = setup();
        fireEvent.keyDown(trigger, { key: 'ArrowUp' });
        const items = screen.getAllByRole('menuitem');
        expect(document.activeElement).toBe(items[items.length - 1]);
    });

    it('항목을 고르면 onCopy 를 부르고 닫힌다', () => {
        const { trigger, onCopy } = setup();
        fireEvent.click(trigger);
        fireEvent.click(screen.getByRole('menuitem', { name: /수요일에서 가져오기/ }));
        expect(onCopy).toHaveBeenCalledWith(3);
        expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    });

    it('바깥을 누르면 닫힌다', () => {
        const { trigger } = setup();
        fireEvent.click(trigger);
        fireEvent.mouseDown(document.body);
        expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    });
});
