/**
 * useScheduleSettings — 기관 일정 설정 이력 상태 관리 + 비즈니스 로직
 * 코어(로드/추가/수정/삭제)는 useSettingsHistory 공용 훅에 위임한다.
 */
import useSettingsHistory, { type SettingsHistoryMessages } from './useSettingsHistory';
import type { EffectiveFromSettingsStore } from '../lib/firestore/effectiveFromSettingsStore';
import {
    getScheduleSettings,
    addScheduleSetting,
    updateScheduleSetting,
    deleteScheduleSetting,
} from '../lib/firestore/scheduleSettings';
import type { ScheduleSetting, ScheduleSettingFormData } from '../types/scheduleSetting';

const store: EffectiveFromSettingsStore<ScheduleSetting, ScheduleSettingFormData> = {
    getAll: getScheduleSettings,
    add: addScheduleSetting,
    update: updateScheduleSetting,
    remove: deleteScheduleSetting,
};

const MESSAGES: SettingsHistoryMessages = {
    loadErrorLog: '일정 설정 이력 로드 실패:',
    loadErrorToast: '설정 이력을 불러오지 못했습니다.',
    addDuplicate: ym => `${ym}에 이미 설정이 존재합니다. 수정을 이용해주세요.`,
    addSuccess: '설정이 추가되었습니다.',
    addErrorLog: '설정 추가 실패:',
    addErrorToast: '설정 추가에 실패했습니다.',
    updateDuplicate: ym => `${ym}에 이미 설정이 존재합니다.`,
    updateSuccess: '설정이 수정되었습니다.',
    updateErrorLog: '설정 수정 실패:',
    updateErrorToast: '설정 수정에 실패했습니다.',
    deleteConfirm: '이 설정 이력을 삭제하시겠습니까?\n해당 기간의 달력 표시와 활동계획 생성 기준이 달라질 수 있습니다.',
    deleteSuccess: '설정이 삭제되었습니다.',
    deleteErrorLog: '설정 삭제 실패:',
    deleteErrorToast: '설정 삭제에 실패했습니다.',
};

export default function useScheduleSettings() {
    const { settings, loading, saving, handleAdd, handleUpdate, handleDelete } =
        useSettingsHistory(store, MESSAGES);

    return {
        settings,
        loading,
        saving,
        handleAdd,
        handleUpdate,
        handleDelete,
    };
}
