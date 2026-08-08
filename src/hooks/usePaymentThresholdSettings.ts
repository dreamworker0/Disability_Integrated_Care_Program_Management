/**
 * usePaymentThresholdSettings — 인정결제 기준(결제율 임계) 이력 상태 관리 + 비즈니스 로직
 * 코어(로드/추가/수정/삭제)는 useSettingsHistory 공용 훅에 위임하고,
 * 저장 전 정규화(normalize)와 현재 월 적용 기준 파생값만 여기서 처리한다.
 */
import { useCallback } from 'react';
import useSettingsHistory, { type SettingsHistoryMessages } from './useSettingsHistory';
import type { EffectiveFromSettingsStore } from '../lib/firestore/effectiveFromSettingsStore';
import { useToast } from './useToast';
import {
    getPaymentThresholdSettings,
    addPaymentThresholdSetting,
    updatePaymentThresholdSetting,
    deletePaymentThresholdSetting,
} from '../lib/firestore/paymentThresholdSettings';
import type {
    PaymentThresholdSetting,
    PaymentThresholdSettingFormData,
} from '../types/paymentThresholdSetting';
import { getApplicableTiers } from '../types/paymentThresholdSetting';

const store: EffectiveFromSettingsStore<PaymentThresholdSetting, PaymentThresholdSettingFormData> = {
    getAll: getPaymentThresholdSettings,
    add: addPaymentThresholdSetting,
    update: updatePaymentThresholdSetting,
    remove: deletePaymentThresholdSetting,
};

const MESSAGES: SettingsHistoryMessages = {
    loadErrorLog: '인정결제 기준 이력 로드 실패:',
    loadErrorToast: '인정결제 기준 이력을 불러오지 못했습니다.',
    addDuplicate: ym => `${ym}에 이미 인정결제 기준이 존재합니다. 수정을 이용해주세요.`,
    addSuccess: '인정결제 기준이 추가되었습니다.',
    addErrorLog: '인정결제 기준 추가 실패:',
    addErrorToast: '기준 추가에 실패했습니다.',
    updateDuplicate: ym => `${ym}에 이미 기준이 존재합니다.`,
    updateSuccess: '인정결제 기준이 수정되었습니다.',
    updateErrorLog: '인정결제 기준 수정 실패:',
    updateErrorToast: '기준 수정에 실패했습니다.',
    deleteConfirm: '이 인정결제 기준 이력을 삭제하시겠습니까?',
    deleteSuccess: '인정결제 기준이 삭제되었습니다.',
    deleteErrorLog: '인정결제 기준 삭제 실패:',
    deleteErrorToast: '기준 삭제에 실패했습니다.',
};

/**
 * 폼 데이터를 저장 가능한 형태로 정규화한다.
 * - 빈/비정상 단계 제거, 비율은 1~100 범위로 제한(통계 표 레이아웃 보호)
 * - 같은 비율 중복 제거(중복 열 렌더 방지) — 라벨 있는 쪽을 우선 채택
 * - 비율 오름차순 정렬
 */
function normalize(data: PaymentThresholdSettingFormData): PaymentThresholdSettingFormData {
    const byRatio = new Map<number, string>();
    data.tiers.forEach(t => {
        const ratio = Number(t.ratio);
        if (!Number.isFinite(ratio) || ratio <= 0 || ratio > 100) return;
        const label = t.label.trim();
        // 이미 있는 비율이면, 라벨이 비어있을 때만 새 라벨로 덮어쓴다(라벨 있는 쪽 우선).
        if (!byRatio.has(ratio) || (label && !byRatio.get(ratio))) byRatio.set(ratio, label);
    });
    const tiers = [...byRatio.entries()]
        .map(([ratio, label]) => ({ label, ratio }))
        .sort((a, b) => a.ratio - b.ratio);
    return { effectiveFrom: data.effectiveFrom, tiers };
}

export default function usePaymentThresholdSettings() {
    const { showToast } = useToast();
    const {
        settings, loading, saving,
        handleAdd: baseHandleAdd,
        handleUpdate: baseHandleUpdate,
        handleDelete,
    } = useSettingsHistory(store, MESSAGES);

    // 추가 — 정규화 후 빈 단계면 저장하지 않는다
    const handleAdd = useCallback(async (raw: PaymentThresholdSettingFormData): Promise<boolean> => {
        const data = normalize(raw);
        if (data.tiers.length === 0) {
            showToast('1개 이상의 기준 단계를 입력해주세요.', 'error');
            return false;
        }
        return baseHandleAdd(data);
    }, [baseHandleAdd, showToast]);

    // 수정 — 추가와 동일하게 전체 폼 데이터를 정규화해 반영한다
    const handleUpdate = useCallback(async (
        settingId: string,
        raw: PaymentThresholdSettingFormData
    ): Promise<boolean> => {
        const data = normalize(raw);
        if (data.tiers.length === 0) {
            showToast('1개 이상의 기준 단계를 입력해주세요.', 'error');
            return false;
        }
        return baseHandleUpdate(settingId, data);
    }, [baseHandleUpdate, showToast]);

    /** 현재 월 기준으로 적용 중인 기준 단계 (비율 오름차순) */
    const currentTiers = (() => {
        const now = new Date();
        const currentYM = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
        return getApplicableTiers(settings, currentYM);
    })();

    return {
        settings,
        loading,
        saving,
        currentTiers,
        handleAdd,
        handleUpdate,
        handleDelete,
    };
}
