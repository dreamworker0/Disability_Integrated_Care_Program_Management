/**
 * Firestore — 인정결제 기준(결제율 임계) 이력 (PaymentThresholdSettings) 관련 함수
 * organizations/{orgId}/paymentThresholdSettings/{settingId}
 *
 * CRUD 본문은 effectiveFromSettingsStore 팩토리가 담당한다
 * (effectiveFrom 기반 이력, safeParse 폴백 — cityGroupTypeSettings/cityHoursSettings/scheduleSettings 와 공유).
 */
import { createEffectiveFromSettingsStore } from './effectiveFromSettingsStore';
import type {
    PaymentThresholdSetting,
    PaymentThresholdSettingFormData,
} from '../../types/paymentThresholdSetting';
import { PaymentThresholdSettingSchema } from '../../types/paymentThresholdSetting';

const store = createEffectiveFromSettingsStore<PaymentThresholdSetting, PaymentThresholdSettingFormData>({
    subCollection: 'paymentThresholdSettings',
    entityName: 'PaymentThresholdSetting',
    schema: PaymentThresholdSettingSchema,
});

/** 기관의 전체 인정결제 기준 이력 조회 (effectiveFrom 내림차순) */
export const getPaymentThresholdSettings = store.getAll;

/** 새 인정결제 기준 이력 추가 */
export const addPaymentThresholdSetting = store.add;

/** 기존 인정결제 기준 이력 수정 */
export const updatePaymentThresholdSetting = store.update;

/** 인정결제 기준 이력 삭제 */
export const deletePaymentThresholdSetting = store.remove;
