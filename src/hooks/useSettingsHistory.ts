/**
 * useSettingsHistory — effectiveFrom 기반 설정 이력 공용 훅
 *
 * useCityGroupTypeSettings / usePaymentThresholdSettings / useCityHoursSettings /
 * useScheduleSettings 가 공유하는 코어: 이력 로드, 중복 월 가드가 붙은 추가/수정,
 * confirm 이 붙은 삭제, saving/loading 상태. 도메인 훅은 스토어·메시지를 주입하고
 * 파생값(현재 월 적용분 등)만 얹는다.
 *
 * 늦게 도착한 이전 orgId 응답이 상태를 덮어쓰지 않도록 active 가드를 쓴다
 * (기존에는 usePaymentThresholdSettings 에만 있었다 — 전 도메인으로 확대).
 */
import { useState, useEffect, useCallback } from 'react';
import { useAuth } from './useAuth';
import { useToast } from './useToast';
import { useConfirm } from './useConfirm';
import type { EffectiveFromSettingsStore } from '../lib/firestore/effectiveFromSettingsStore';
import { logger } from '../lib/logger';

/** 도메인별 사용자 문구 — 기존 훅의 토스트/로그 문자열을 그대로 주입한다 */
export interface SettingsHistoryMessages {
    loadErrorLog: string;
    loadErrorToast: string;
    addDuplicate: (effectiveFrom: string) => string;
    addSuccess: string;
    addErrorLog: string;
    addErrorToast: string;
    updateDuplicate: (effectiveFrom: string) => string;
    updateSuccess: string;
    updateErrorLog: string;
    updateErrorToast: string;
    deleteConfirm: string;
    deleteSuccess: string;
    deleteErrorLog: string;
    deleteErrorToast: string;
}

export default function useSettingsHistory<
    TFormData extends { effectiveFrom: string },
    TSetting extends { id: string; effectiveFrom: string },
>(
    store: EffectiveFromSettingsStore<TSetting, TFormData>,
    messages: SettingsHistoryMessages,
) {
    const { userData } = useAuth();
    const { showToast } = useToast();
    const { confirm } = useConfirm();

    const [settings, setSettings] = useState<TSetting[]>([]);
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);

    const orgId = userData?.organizationId;

    // 이력 불러오기
    useEffect(() => {
        if (!orgId) {
            setLoading(false); // orgId 없으면 즉시 로딩 해제
            return;
        }
        let active = true;
        const fetch = async () => {
            try {
                const data = await store.getAll(orgId);
                if (active) setSettings(data);
            } catch (err) {
                if (!active) return;
                logger.error(messages.loadErrorLog, err);
                showToast(messages.loadErrorToast, 'error');
            } finally {
                if (active) setLoading(false);
            }
        };
        fetch();
        return () => { active = false; };
    }, [orgId, store]); // eslint-disable-line react-hooks/exhaustive-deps

    // 추가
    const handleAdd = useCallback(async (data: TFormData): Promise<boolean> => {
        if (!orgId) return false;

        const duplicate = settings.find(s => s.effectiveFrom === data.effectiveFrom);
        if (duplicate) {
            showToast(messages.addDuplicate(data.effectiveFrom), 'error');
            return false;
        }

        setSaving(true);
        try {
            const id = await store.add(orgId, data);
            // 저장한 폼 데이터 + 발급된 id 가 곧 새 이력 문서다 (기존 도메인 훅들과 동일한 낙관적 반영).
            const newSetting = { ...data, id } as unknown as TSetting;
            setSettings(prev =>
                [...prev, newSetting].sort((a, b) => b.effectiveFrom.localeCompare(a.effectiveFrom))
            );
            showToast(messages.addSuccess, 'success');
            return true;
        } catch (err) {
            logger.error(messages.addErrorLog, err);
            showToast(messages.addErrorToast, 'error');
            return false;
        } finally {
            setSaving(false);
        }
    }, [orgId, settings, showToast, store, messages]);

    // 수정
    const handleUpdate = useCallback(async (
        settingId: string,
        data: Partial<TFormData>
    ): Promise<boolean> => {
        if (!orgId) return false;

        if (data.effectiveFrom) {
            const duplicate = settings.find(
                s => s.effectiveFrom === data.effectiveFrom && s.id !== settingId
            );
            if (duplicate) {
                showToast(messages.updateDuplicate(data.effectiveFrom), 'error');
                return false;
            }
        }

        setSaving(true);
        try {
            await store.update(orgId, settingId, data);
            setSettings(prev =>
                prev
                    .map(s => s.id === settingId ? { ...s, ...data } : s)
                    .sort((a, b) => b.effectiveFrom.localeCompare(a.effectiveFrom))
            );
            showToast(messages.updateSuccess, 'success');
            return true;
        } catch (err) {
            logger.error(messages.updateErrorLog, err);
            showToast(messages.updateErrorToast, 'error');
            return false;
        } finally {
            setSaving(false);
        }
    }, [orgId, settings, showToast, store, messages]);

    // 삭제
    const handleDelete = useCallback(async (settingId: string): Promise<void> => {
        if (!orgId) return;
        const confirmed = await confirm({
            message: messages.deleteConfirm,
            confirmColor: 'danger',
        });
        if (!confirmed) return;

        setSaving(true);
        try {
            await store.remove(orgId, settingId);
            setSettings(prev => prev.filter(s => s.id !== settingId));
            showToast(messages.deleteSuccess, 'success');
        } catch (err) {
            logger.error(messages.deleteErrorLog, err);
            showToast(messages.deleteErrorToast, 'error');
        } finally {
            setSaving(false);
        }
    }, [orgId, confirm, showToast, store, messages]);

    return {
        settings,
        loading,
        saving,
        handleAdd,
        handleUpdate,
        handleDelete,
    };
}
