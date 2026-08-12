/**
 * useActivityCalendarView — 주말 표시가 "표시 중인 달"의 설정을 따라가는지 검증한다.
 *
 * 회귀 배경: 달력이 기관 문서의 고정 필드만 보던 시절, 설정에서 주말 포함으로 바꿔도
 * 활동기록지에 토·일이 나오지 않았다. 이제는 월별 이력 기반 resolver 를 받는다.
 */
import { describe, it, expect } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { format } from 'date-fns';
import { useActivityCalendarView } from '../../hooks/activityRecord/useActivityCalendarView';

const hasWeekend = (days: Date[]) => days.some(d => d.getDay() === 0 || d.getDay() === 6);

describe('useActivityCalendarView', () => {
    it('주말 제외면 토·일이 빠지고 5열 그리드가 된다', () => {
        const { result } = renderHook(() => useActivityCalendarView('2025-03', () => true));

        expect(hasWeekend(result.current.displayDays)).toBe(false);
        expect(result.current.WEEKDAYS).toEqual(['월', '화', '수', '목', '금']);
        expect(result.current.colsCount).toBe(5);
        expect(result.current.gridColsClass).toBe('grid-cols-5');
    });

    it('주말 포함이면 토·일이 표시되고 7열 그리드가 된다', () => {
        const { result } = renderHook(() => useActivityCalendarView('2025-03', () => false));

        expect(hasWeekend(result.current.displayDays)).toBe(true);
        expect(result.current.WEEKDAYS).toEqual(['일', '월', '화', '수', '목', '금', '토']);
        expect(result.current.colsCount).toBe(7);
        expect(result.current.gridColsClass).toBe('grid-cols-7');
    });

    it('달을 옮기면 그 달의 설정을 따른다 (2025-04부터 주말 포함)', () => {
        // 이력형 설정: 2025-04 이후만 주말 포함
        const resolve = (ym: string) => ym < '2025-04';
        const { result } = renderHook(() => useActivityCalendarView('2025-03', resolve));

        expect(hasWeekend(result.current.displayDays)).toBe(false);

        act(() => result.current.handleNextMonth());

        expect(format(result.current.currentMonth, 'yyyy-MM')).toBe('2025-04');
        expect(hasWeekend(result.current.displayDays)).toBe(true);
        expect(result.current.colsCount).toBe(7);
    });
});
