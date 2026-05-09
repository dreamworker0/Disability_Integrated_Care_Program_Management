/**
 * Firestore — 기관 일정 설정 이력 (Schedule Settings) 관련 함수
 * organizations/{orgId}/scheduleSettings/{settingId}
 */
import {
    doc, deleteDoc,
    collection, query, getDocs,
    addDoc, updateDoc,
    orderBy, serverTimestamp,
    Timestamp,
} from 'firebase/firestore';
import { db } from '../firebase';
import { captureError } from '../sentry';
import type { ScheduleSetting, ScheduleSettingFormData } from '../../types/scheduleSetting';

const SUB_COL = 'scheduleSettings';

function fromDoc(id: string, data: Record<string, unknown>): ScheduleSetting {
    const toStr = (v: unknown) => {
        if (!v) return undefined;
        if (v instanceof Timestamp) return v.toDate().toISOString();
        return String(v);
    };

    return {
        id,
        effectiveFrom: data.effectiveFrom as string,
        excludeWeekends: data.excludeWeekends as boolean,
        excludeHolidays: data.excludeHolidays as boolean,
        createdAt: toStr(data.createdAt),
        updatedAt: toStr(data.updatedAt),
    };
}

/** 기관의 전체 일정 설정 이력 조회 (effectiveFrom 내림차순) */
export const getScheduleSettings = async (orgId: string): Promise<ScheduleSetting[]> => {
    try {
        const q = query(
            collection(db, 'organizations', orgId, SUB_COL),
            orderBy('effectiveFrom', 'desc')
        );
        const snap = await getDocs(q);
        return snap.docs.map(d => fromDoc(d.id, d.data() as Record<string, unknown>));
    } catch (error) {
        captureError(error as Error, { context: 'getScheduleSettings', orgId });
        throw error;
    }
};

/** 새 일정 설정 추가 */
export const addScheduleSetting = async (
    orgId: string,
    data: ScheduleSettingFormData
): Promise<string> => {
    try {
        const docRef = await addDoc(collection(db, 'organizations', orgId, SUB_COL), {
            effectiveFrom: data.effectiveFrom,
            excludeWeekends: data.excludeWeekends,
            excludeHolidays: data.excludeHolidays,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
        });
        return docRef.id;
    } catch (error) {
        captureError(error as Error, { context: 'addScheduleSetting', orgId, data });
        throw error;
    }
};

/** 기존 일정 설정 수정 */
export const updateScheduleSetting = async (
    orgId: string,
    settingId: string,
    data: Partial<ScheduleSettingFormData>
): Promise<void> => {
    try {
        await updateDoc(doc(db, 'organizations', orgId, SUB_COL, settingId), {
            ...data,
            updatedAt: serverTimestamp(),
        });
    } catch (error) {
        captureError(error as Error, { context: 'updateScheduleSetting', orgId, settingId, data });
        throw error;
    }
};

/** 일정 설정 삭제 */
export const deleteScheduleSetting = async (orgId: string, settingId: string): Promise<void> => {
    try {
        await deleteDoc(doc(db, 'organizations', orgId, SUB_COL, settingId));
    } catch (error) {
        captureError(error as Error, { context: 'deleteScheduleSetting', orgId, settingId });
        throw error;
    }
};
