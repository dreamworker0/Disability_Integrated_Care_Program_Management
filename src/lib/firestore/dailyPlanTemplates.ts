/**
 * Firestore — 하루 계획틀 (dailyPlanTemplates) 서브컬렉션 관련 함수
 * 경로: organizations/{orgId}/dailyPlanTemplates/{templateId}
 */
import {
  collection, doc, getDocs, addDoc, updateDoc, deleteDoc,
  serverTimestamp, Timestamp, orderBy, query,
} from 'firebase/firestore';
import { db } from '../firebase';
import type { DailyPlanTemplate, DailyPlanTemplateFormData } from '../../types/dailyPlanTemplate';
import { localCache } from '../localCache';

function subCol(orgId: string) {
  return collection(db, 'organizations', orgId, 'dailyPlanTemplates');
}

function toDate(v: Timestamp | string | undefined): string {
  if (!v) return '';
  if (v instanceof Timestamp) return v.toDate().toISOString();
  return v;
}

function fromDoc(id: string, orgId: string, data: Record<string, unknown>): DailyPlanTemplate {
  return {
    id,
    orgId,
    label: (data.label as string) ?? '기본형',
    slots: (data.slots as DailyPlanTemplate['slots']) ?? [],
    createdAt: toDate(data.createdAt as Timestamp),
    updatedAt: toDate(data.updatedAt as Timestamp),
  };
}

/** 기관의 모든 하루 계획틀 조회 (생성순 정렬) */
export async function getDailyPlanTemplates(orgId: string): Promise<DailyPlanTemplate[]> {
  const cacheKey = `dailyPlanTemplates_${orgId}`;
  return localCache.getOrFetch(cacheKey, async () => {
    const q = query(subCol(orgId), orderBy('createdAt', 'asc'));
    const snap = await getDocs(q);
    return snap.docs.map(d => fromDoc(d.id, orgId, d.data()));
  }, 60000);
}

/** 하루 계획틀 추가 */
export async function addDailyPlanTemplate(
  orgId: string,
  data: DailyPlanTemplateFormData,
): Promise<string> {
  const ref = await addDoc(subCol(orgId), {
    ...data,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  localCache.invalidatePrefix(`dailyPlanTemplates_${orgId}`);
  return ref.id;
}

/** 하루 계획틀 수정 */
export async function updateDailyPlanTemplate(
  orgId: string,
  templateId: string,
  data: Partial<DailyPlanTemplateFormData>,
): Promise<void> {
  await updateDoc(doc(subCol(orgId), templateId), {
    ...data,
    updatedAt: serverTimestamp(),
  });
  localCache.invalidatePrefix(`dailyPlanTemplates_${orgId}`);
}

/** 하루 계획틀 삭제 */
export async function deleteDailyPlanTemplate(
  orgId: string,
  templateId: string,
): Promise<void> {
  await deleteDoc(doc(subCol(orgId), templateId));
  localCache.invalidatePrefix(`dailyPlanTemplates_${orgId}`);
}
