/**
 * 기관 일정 설정 이력 (Schedule Settings History) 타입 정의
 * organizations/{orgId}/scheduleSettings/{settingId}
 */

export interface ScheduleSetting {
    id: string;
    /** 적용 시작 월 (YYYY-MM 형식, 이 달부터 적용) */
    effectiveFrom: string;
    /** 주말 제외 여부 */
    excludeWeekends: boolean;
    /** 공휴일 제외 여부 */
    excludeHolidays: boolean;
    createdAt?: string;
    updatedAt?: string;
}

export interface ScheduleSettingFormData {
    effectiveFrom: string;
    excludeWeekends: boolean;
    excludeHolidays: boolean;
}
