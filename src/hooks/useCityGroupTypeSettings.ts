/**
 * useCityGroupTypeSettings — 시비 그룹형태(단가) 이력 상태 관리 + 비즈니스 로직
 * 코어(로드/추가/수정/삭제)는 useSettingsHistory 공용 훅에 위임하고,
 * 현재 월 적용 그룹형태 파생값만 여기서 계산한다.
 */
import { useMemo } from 'react';
import useSettingsHistory, { type SettingsHistoryMessages } from './useSettingsHistory';
import type { EffectiveFromSettingsStore } from '../lib/firestore/effectiveFromSettingsStore';
import {
    getCityGroupTypeSettings,
    addCityGroupTypeSetting,
    updateCityGroupTypeSetting,
    deleteCityGroupTypeSetting,
} from '../lib/firestore/cityGroupTypeSettings';
import type { CityGroupTypeSetting, CityGroupTypeSettingFormData } from '../types/cityGroupTypeSetting';
import { getApplicableGroupTypes } from '../types/cityGroupTypeSetting';

const store: EffectiveFromSettingsStore<CityGroupTypeSetting, CityGroupTypeSettingFormData> = {
    getAll: getCityGroupTypeSettings,
    add: addCityGroupTypeSetting,
    update: updateCityGroupTypeSetting,
    remove: deleteCityGroupTypeSetting,
};

const MESSAGES: SettingsHistoryMessages = {
    loadErrorLog: '시비 그룹형태 이력 로드 실패:',
    loadErrorToast: '시비 그룹형태 설정을 불러오지 못했습니다.',
    addDuplicate: ym => `${ym}에 이미 그룹형태 설정이 존재합니다. 수정을 이용해주세요.`,
    addSuccess: '시비 그룹형태 설정이 추가되었습니다.',
    addErrorLog: '시비 그룹형태 설정 추가 실패:',
    addErrorToast: '설정 추가에 실패했습니다.',
    updateDuplicate: ym => `${ym}에 이미 설정이 존재합니다.`,
    updateSuccess: '시비 그룹형태 설정이 수정되었습니다.',
    updateErrorLog: '시비 그룹형태 설정 수정 실패:',
    updateErrorToast: '설정 수정에 실패했습니다.',
    deleteConfirm: '이 시비 그룹형태 설정 이력을 삭제하시겠습니까?',
    deleteSuccess: '시비 그룹형태 설정이 삭제되었습니다.',
    deleteErrorLog: '시비 그룹형태 설정 삭제 실패:',
    deleteErrorToast: '설정 삭제에 실패했습니다.',
};

export default function useCityGroupTypeSettings() {
    const { settings, loading, saving, handleAdd, handleUpdate, handleDelete } =
        useSettingsHistory(store, MESSAGES);

    /** 현재 월 기준으로 적용 중인 그룹형태 이름 목록 반환 (이용자 관리 select 옵션용).
     *  settings 가 바뀔 때만 재계산 — 매 렌더마다 새 배열을 만들어 소비처의 불필요한 리렌더를 유발하지 않도록 useMemo. */
    const currentGroupTypeLabels = useMemo(() => {
        const now = new Date();
        const currentYM = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
        return getApplicableGroupTypes(settings, currentYM).map(g => g.label).filter(Boolean);
    }, [settings]);

    return {
        settings,
        loading,
        saving,
        currentGroupTypeLabels,
        handleAdd,
        handleUpdate,
        handleDelete,
    };
}
