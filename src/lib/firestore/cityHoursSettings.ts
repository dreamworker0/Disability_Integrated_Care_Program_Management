/**
 * Firestore — 시비 기본 시간 이력 (CityHoursSettings) 관련 함수
 * organizations/{orgId}/cityHoursSettings/{settingId}
 *
 * CRUD 본문은 effectiveFromSettingsStore 팩토리가 담당한다
 * (effectiveFrom 기반 이력, safeParse 폴백 — cityGroupTypeSettings/paymentThresholdSettings/scheduleSettings 와 공유).
 */
import { createEffectiveFromSettingsStore } from './effectiveFromSettingsStore';
import type { CityHoursSetting, CityHoursSettingFormData } from '../../types/cityHoursSetting';
import { CityHoursSettingSchema } from '../../types/cityHoursSetting';

const store = createEffectiveFromSettingsStore<CityHoursSetting, CityHoursSettingFormData>({
    subCollection: 'cityHoursSettings',
    entityName: 'CityHoursSetting',
    schema: CityHoursSettingSchema,
});

/** 기관의 전체 시비 시간 이력 조회 (effectiveFrom 내림차순) */
export const getCityHoursSettings = store.getAll;

/** 새 시비 시간 이력 추가 */
export const addCityHoursSetting = store.add;

/** 기존 시비 시간 이력 수정 */
export const updateCityHoursSetting = store.update;

/** 시비 시간 이력 삭제 */
export const deleteCityHoursSetting = store.remove;
