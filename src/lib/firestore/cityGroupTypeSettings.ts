/**
 * Firestore — 시비 그룹형태(단가) 이력 (CityGroupTypeSettings) 관련 함수
 * organizations/{orgId}/cityGroupTypeSettings/{settingId}
 *
 * CRUD 본문은 effectiveFromSettingsStore 팩토리가 담당한다
 * (effectiveFrom 기반 이력, safeParse 폴백 — paymentThresholdSettings/cityHoursSettings/scheduleSettings 와 공유).
 */
import { createEffectiveFromSettingsStore } from './effectiveFromSettingsStore';
import type {
    CityGroupTypeSetting,
    CityGroupTypeSettingFormData,
} from '../../types/cityGroupTypeSetting';
import { CityGroupTypeSettingSchema } from '../../types/cityGroupTypeSetting';

const store = createEffectiveFromSettingsStore<CityGroupTypeSetting, CityGroupTypeSettingFormData>({
    subCollection: 'cityGroupTypeSettings',
    entityName: 'CityGroupTypeSetting',
    schema: CityGroupTypeSettingSchema,
});

/** 기관의 전체 시비 그룹형태 이력 조회 (effectiveFrom 내림차순) */
export const getCityGroupTypeSettings = store.getAll;

/** 새 시비 그룹형태 이력 추가 */
export const addCityGroupTypeSetting = store.add;

/** 기존 시비 그룹형태 이력 수정 */
export const updateCityGroupTypeSetting = store.update;

/** 시비 그룹형태 이력 삭제 */
export const deleteCityGroupTypeSetting = store.remove;
