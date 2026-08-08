/**
 * useCityHoursSettings — 시비 기본 시간 이력 상태 관리 + 비즈니스 로직
 * 코어(로드/추가/수정/삭제)는 useSettingsHistory 공용 훅에 위임하고,
 * 현재 월 적용 시비 시간 파생값만 여기서 계산한다.
 */
import useSettingsHistory, { type SettingsHistoryMessages } from './useSettingsHistory';
import type { EffectiveFromSettingsStore } from '../lib/firestore/effectiveFromSettingsStore';
import {
    getCityHoursSettings,
    addCityHoursSetting,
    updateCityHoursSetting,
    deleteCityHoursSetting,
} from '../lib/firestore/cityHoursSettings';
import type { CityHoursSetting, CityHoursSettingFormData } from '../types/cityHoursSetting';

const store: EffectiveFromSettingsStore<CityHoursSetting, CityHoursSettingFormData> = {
    getAll: getCityHoursSettings,
    add: addCityHoursSetting,
    update: updateCityHoursSetting,
    remove: deleteCityHoursSetting,
};

const MESSAGES: SettingsHistoryMessages = {
    loadErrorLog: '시비 시간 이력 로드 실패:',
    loadErrorToast: '시비 설정 이력을 불러오지 못했습니다.',
    addDuplicate: ym => `${ym}에 이미 시비 설정이 존재합니다. 수정을 이용해주세요.`,
    addSuccess: '시비 설정이 추가되었습니다.',
    addErrorLog: '시비 설정 추가 실패:',
    addErrorToast: '설정 추가에 실패했습니다.',
    updateDuplicate: ym => `${ym}에 이미 설정이 존재합니다.`,
    updateSuccess: '시비 설정이 수정되었습니다.',
    updateErrorLog: '시비 설정 수정 실패:',
    updateErrorToast: '설정 수정에 실패했습니다.',
    deleteConfirm: '이 시비 설정 이력을 삭제하시겠습니까?',
    deleteSuccess: '시비 설정이 삭제되었습니다.',
    deleteErrorLog: '시비 설정 삭제 실패:',
    deleteErrorToast: '설정 삭제에 실패했습니다.',
};

export default function useCityHoursSettings() {
    const { settings, loading, saving, handleAdd, handleUpdate, handleDelete } =
        useSettingsHistory(store, MESSAGES);

    /** 현재 월 기준으로 적용 중인 시비 시간 반환 */
    const currentCityHours = (() => {
        const now = new Date();
        const currentYM = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
        const applicable = settings
            .filter(s => s.effectiveFrom <= currentYM)
            .sort((a, b) => b.effectiveFrom.localeCompare(a.effectiveFrom));
        return applicable[0]?.cityHours ?? null;
    })();

    return {
        settings,
        loading,
        saving,
        currentCityHours,
        handleAdd,
        handleUpdate,
        handleDelete,
    };
}
