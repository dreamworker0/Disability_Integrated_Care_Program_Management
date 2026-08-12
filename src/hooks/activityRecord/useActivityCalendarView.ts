/**
 * useActivityCalendarView — 활동기록 화면의 달력 뷰 상태/파생값.
 *
 * 현재 월(currentMonth)과 뷰 타입(month/week/day), 표시할 날짜 목록과 그리드 메타,
 * 월/주/일 이동 핸들러를 담당한다. URL의 month 파라미터(focusMonth)와 동기화한다.
 *
 * useActivityRecordManager 에서 분리한 응집 단위 — 동작은 동일하다.
 */
import { useState, useEffect, useMemo } from 'react';
import {
  format, addMonths, subMonths, startOfMonth, endOfMonth, startOfWeek, endOfWeek,
  eachDayOfInterval, isSameMonth, parseISO, addWeeks, subWeeks, addDays, subDays,
} from 'date-fns';

export type ActivityCalendarViewType = 'month' | 'week' | 'day';

/**
 * @param resolveExcludeWeekends 표시 중인 달(YYYY-MM)의 주말 제외 여부.
 *   주말 설정은 월 단위 이력이라 boolean 하나로는 달 이동을 따라갈 수 없어 함수로 받는다.
 *   주/일 뷰가 달을 걸치는 경우 기준 날짜(currentMonth)가 속한 달의 설정을 쓴다.
 */
export function useActivityCalendarView(
  focusMonth: string | null,
  resolveExcludeWeekends: (yearMonth: string) => boolean,
) {
  const [currentMonth, setCurrentMonth] = useState(() => {
    if (focusMonth) {
      const parsedDate = parseISO(focusMonth + '-01');
      if (!isNaN(parsedDate.getTime())) {
        return parsedDate;
      }
    }
    return new Date();
  });
  const [viewType, setViewType] = useState<ActivityCalendarViewType>('month');

  // URL month 파라미터가 바뀌면 현재 월을 동기화한다.
  useEffect(() => {
    if (focusMonth) {
      const parsedDate = parseISO(focusMonth + '-01');
      if (!isNaN(parsedDate.getTime()) && !isSameMonth(parsedDate, currentMonth)) {
        setCurrentMonth(parsedDate);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusMonth]);

  // 표시 중인 달 기준으로 매 렌더 재계산 — 달을 옮기면 그 달의 설정이 따라온다.
  const excludeWeekends = resolveExcludeWeekends(format(currentMonth, 'yyyy-MM'));

  const displayDays = useMemo(() => {
    let startDay, endDay;
    if (viewType === 'month') {
      startDay = startOfWeek(startOfMonth(currentMonth), { weekStartsOn: 0 });
      endDay = endOfWeek(endOfMonth(currentMonth), { weekStartsOn: 0 });
    } else if (viewType === 'week') {
      startDay = startOfWeek(currentMonth, { weekStartsOn: 0 });
      endDay = endOfWeek(currentMonth, { weekStartsOn: 0 });
    } else {
      startDay = currentMonth;
      endDay = currentMonth;
    }

    const days = eachDayOfInterval({ start: startDay, end: endDay });
    return days.filter(day => {
      if (excludeWeekends) {
        const dayOfWeek = day.getDay();
        return dayOfWeek !== 0 && dayOfWeek !== 6;
      }
      return true;
    });
  }, [currentMonth, viewType, excludeWeekends]);

  const WEEKDAYS = excludeWeekends ? ['월', '화', '수', '목', '금'] : ['일', '월', '화', '수', '목', '금', '토'];
  const gridColsClass = excludeWeekends ? 'grid-cols-5' : 'grid-cols-7';
  const colsCount = excludeWeekends ? 5 : 7;

  // 공통 프로그램(일정 삽입) 모달의 날짜 입력 범위 (로드된 월 = records 커버 범위)
  const commonProgramDateBounds = useMemo(() => ({
    min: format(startOfMonth(currentMonth), 'yyyy-MM-dd'),
    max: format(endOfMonth(currentMonth), 'yyyy-MM-dd'),
  }), [currentMonth]);

  const handlePrevMonth = () => {
    if (viewType === 'month') setCurrentMonth(subMonths(currentMonth, 1));
    else if (viewType === 'week') setCurrentMonth(subWeeks(currentMonth, 1));
    else setCurrentMonth(subDays(currentMonth, 1));
  };
  const handleNextMonth = () => {
    if (viewType === 'month') setCurrentMonth(addMonths(currentMonth, 1));
    else if (viewType === 'week') setCurrentMonth(addWeeks(currentMonth, 1));
    else setCurrentMonth(addDays(currentMonth, 1));
  };

  return {
    currentMonth,
    setCurrentMonth,
    viewType,
    setViewType,
    displayDays,
    WEEKDAYS,
    gridColsClass,
    colsCount,
    commonProgramDateBounds,
    handlePrevMonth,
    handleNextMonth,
  };
}
