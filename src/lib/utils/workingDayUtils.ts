/**
 * workingDayUtils — 일정 설정 이력 기반 작업일 판단 유틸리티
 *
 * 특정 월(YYYY-MM)에 적용되는 일정 설정을 찾아 반환합니다.
 * effectiveFrom이 targetYearMonth 이하인 항목 중 가장 최근 것이 적용됩니다.
 */
import type { ScheduleSetting } from '../../types/scheduleSetting';

/**
 * 특정 월(YYYY-MM)에 적용되는 일정 설정을 반환합니다.
 * 이력이 없거나 해당 월보다 이른 이력이 없으면 null을 반환합니다.
 */
export function getEffectiveScheduleSetting(
    settings: ScheduleSetting[],
    yearMonth: string // "YYYY-MM"
): ScheduleSetting | null {
    const applicable = settings
        .filter(s => s.effectiveFrom <= yearMonth)
        .sort((a, b) => b.effectiveFrom.localeCompare(a.effectiveFrom));

    return applicable[0] ?? null;
}

/**
 * 현재 월에 적용되는 설정을 반환합니다.
 */
export function getCurrentEffectiveSetting(settings: ScheduleSetting[]): ScheduleSetting | null {
    const now = new Date();
    const currentYearMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    return getEffectiveScheduleSetting(settings, currentYearMonth);
}

/** 특정 월에 적용되는 주말·공휴일 제외 여부 */
export interface ExclusionFlags {
    excludeWeekends: boolean;
    excludeHolidays: boolean;
}

/** 이력도 폴백도 없을 때의 기본값 — 주말·공휴일 모두 제외 */
export const DEFAULT_EXCLUSION: ExclusionFlags = {
    excludeWeekends: true,
    excludeHolidays: true,
};

/**
 * 특정 월(YYYY-MM)에 적용할 주말·공휴일 제외 여부를 결정합니다.
 *
 * 우선순위: scheduleSettings 이력 → fallback(기관 문서의 레거시 필드) → 기본값(모두 제외).
 * 이력이 도입되기 전 기관 문서 필드만 세팅해 둔 기관의 동작이 바뀌지 않도록 폴백을 둔다.
 * 두 플래그는 각각 폴백되므로, 이력에 한쪽만 있는 상황은 생기지 않는다(문서 단위로 함께 저장).
 */
export function resolveExclusionFlags(
    settings: ScheduleSetting[],
    yearMonth: string, // "YYYY-MM"
    fallback: Partial<ExclusionFlags> = {}
): ExclusionFlags {
    const setting = getEffectiveScheduleSetting(settings, yearMonth);
    return {
        excludeWeekends: setting?.excludeWeekends
            ?? fallback.excludeWeekends
            ?? DEFAULT_EXCLUSION.excludeWeekends,
        excludeHolidays: setting?.excludeHolidays
            ?? fallback.excludeHolidays
            ?? DEFAULT_EXCLUSION.excludeHolidays,
    };
}

/**
 * 특정 날짜(YYYY-MM-DD)가 설정 이력 기준으로 작업일인지 판단합니다.
 * @param dateStr - "YYYY-MM-DD" 형식의 날짜 문자열
 * @param settings - 기관 일정 설정 이력 (내림차순 정렬)
 * @param customHolidayDates - 기관 커스텀 휴일 날짜 목록 ("YYYY-MM-DD")
 * @param publicHolidayDates - 법정 공휴일 날짜 목록 ("YYYY-MM-DD")
 * @returns 작업일이면 true, 휴일이면 false
 */
export function isWorkingDay(
    dateStr: string,
    settings: ScheduleSetting[],
    customHolidayDates: string[],
    publicHolidayDates: string[]
): boolean {
    const yearMonth = dateStr.substring(0, 7); // "YYYY-MM"
    const setting = getEffectiveScheduleSetting(settings, yearMonth);

    // 이력이 없으면 기본값(주말/공휴일 제외)으로 처리
    const excludeWeekends = setting?.excludeWeekends ?? true;
    const excludeHolidays = setting?.excludeHolidays ?? true;

    const date = new Date(dateStr);
    const dayOfWeek = date.getDay(); // 0=일, 6=토

    // 주말 제외
    if (excludeWeekends && (dayOfWeek === 0 || dayOfWeek === 6)) {
        return false;
    }

    // 커스텀 휴일 제외 (설정과 무관하게 항상 적용)
    if (customHolidayDates.includes(dateStr)) {
        return false;
    }

    // 법정 공휴일 제외
    if (excludeHolidays && publicHolidayDates.includes(dateStr)) {
        return false;
    }

    return true;
}

/**
 * 특정 월의 작업일 목록을 반환합니다.
 */
export function getWorkingDaysInMonth(
    yearMonth: string,
    settings: ScheduleSetting[],
    customHolidayDates: string[],
    publicHolidayDates: string[]
): string[] {
    const [year, month] = yearMonth.split('-').map(Number);
    const daysInMonth = new Date(year, month, 0).getDate();
    const result: string[] = [];

    for (let day = 1; day <= daysInMonth; day++) {
        const dateStr = `${yearMonth}-${String(day).padStart(2, '0')}`;
        if (isWorkingDay(dateStr, settings, customHolidayDates, publicHolidayDates)) {
            result.push(dateStr);
        }
    }

    return result;
}
