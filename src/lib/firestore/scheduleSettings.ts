/**
 * Firestore — 기관 일정 설정 이력 (Schedule Settings) 관련 함수
 * organizations/{orgId}/scheduleSettings/{settingId}
 *
 * CRUD 본문은 effectiveFromSettingsStore 팩토리가 담당한다
 * (effectiveFrom 기반 이력, safeParse 폴백 — cityGroupTypeSettings/paymentThresholdSettings/cityHoursSettings 와 공유).
 */
import { createEffectiveFromSettingsStore } from './effectiveFromSettingsStore';
import type { ScheduleSetting, ScheduleSettingFormData } from '../../types/scheduleSetting';
import { ScheduleSettingSchema } from '../../types/scheduleSetting';

const store = createEffectiveFromSettingsStore<ScheduleSetting, ScheduleSettingFormData>({
    subCollection: 'scheduleSettings',
    entityName: 'ScheduleSetting',
    schema: ScheduleSettingSchema,
});

/** 기관의 전체 일정 설정 이력 조회 (effectiveFrom 내림차순) */
export const getScheduleSettings = store.getAll;

/** 새 일정 설정 추가 */
export const addScheduleSetting = store.add;

/** 기존 일정 설정 수정 */
export const updateScheduleSetting = store.update;

/** 일정 설정 삭제 */
export const deleteScheduleSetting = store.remove;
