/**
 * 시비(시 추가급여) 기본 시간 이력 타입 정의
 * organizations/{orgId}/cityHoursSettings/{settingId}
 */

export interface CityHoursSetting {
    id: string;
    /** 적용 시작 월 (YYYY-MM 형식) */
    effectiveFrom: string;
    /** 시비 기본 시간 (시간/월) */
    cityHours: number;
    createdAt?: string;
    updatedAt?: string;
}

export interface CityHoursSettingFormData {
    effectiveFrom: string;
    cityHours: number;
}
