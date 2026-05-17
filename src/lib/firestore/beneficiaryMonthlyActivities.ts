import {
  collection,
  doc,
  getDocs,
  setDoc,
  query,
  where,
  serverTimestamp,
  Timestamp,
} from 'firebase/firestore';
import { db } from '../firebase';
import type {
  BeneficiaryMonthlyActivity,
  BeneficiaryMonthlyActivityFormData,
} from '../../types/beneficiaryMonthlyActivity';
import { logger } from '../logger';

const COL = 'beneficiaryMonthlyActivities';

function toDateStr(v: Timestamp | string | undefined): string {
  if (!v) return new Date().toISOString();
  if (v instanceof Timestamp) return v.toDate().toISOString();
  return v;
}

function fromDoc(id: string, data: Record<string, unknown>): BeneficiaryMonthlyActivity {
  return {
    id,
    orgId: (data.orgId as string) || '',
    beneficiaryId: (data.beneficiaryId as string) || '',
    yearMonth: (data.yearMonth as string) || '',
    dailyPlanTemplateId: (data.dailyPlanTemplateId as string | undefined) || undefined,
    note: (data.note as string | undefined) || undefined,
    reducedHoursReason: (data.reducedHoursReason as string | undefined) || undefined,
    cityHoursEnabled: (data.cityHoursEnabled as boolean | undefined) ?? false,
    updatedAt: toDateStr(data.updatedAt as Timestamp | string | undefined),
  };
}

/**
 * 특정 당사자의 특정 월 활동 데이터를 조회합니다.
 * 없으면 null을 반환합니다.
 */
export async function getBeneficiaryMonthlyActivity(
  orgId: string,
  beneficiaryId: string,
  yearMonth: string
): Promise<BeneficiaryMonthlyActivity | null> {
  try {
    const q = query(
      collection(db, COL),
      where('orgId', '==', orgId),
      where('beneficiaryId', '==', beneficiaryId),
      where('yearMonth', '==', yearMonth)
    );
    const snap = await getDocs(q);
    if (snap.empty) return null;
    const d = snap.docs[0];
    return fromDoc(d.id, d.data() as Record<string, unknown>);
  } catch (err) {
    logger.error('[beneficiaryMonthlyActivities] getBeneficiaryMonthlyActivity error', err);
    return null;
  }
}

/**
 * 특정 월의 모든 활동 데이터를 조회합니다.
 */
export async function getBeneficiaryMonthlyActivitiesByMonth(
  orgId: string,
  yearMonth: string
): Promise<BeneficiaryMonthlyActivity[]> {
  try {
    const q = query(
      collection(db, COL),
      where('orgId', '==', orgId),
      where('yearMonth', '==', yearMonth)
    );
    const snap = await getDocs(q);
    return snap.docs.map(d => fromDoc(d.id, d.data() as Record<string, unknown>));
  } catch (err) {
    logger.error('[beneficiaryMonthlyActivities] getBeneficiaryMonthlyActivitiesByMonth error', err);
    return [];
  }
}

/**
 * 당사자의 월별 활동 데이터를 생성하거나 덮어씁니다 (upsert).
 * 문서 ID는 `{orgId}_{beneficiaryId}_{yearMonth}` 형식으로 결정론적으로 생성합니다.
 */
export async function upsertBeneficiaryMonthlyActivity(
  orgId: string,
  beneficiaryId: string,
  yearMonth: string,
  data: BeneficiaryMonthlyActivityFormData
): Promise<void> {
  const docId = `${orgId}_${beneficiaryId}_${yearMonth}`;
  const ref = doc(db, COL, docId);

  // undefined 필드 제거 후 저장
  const cleanData: Record<string, unknown> = {
    orgId,
    beneficiaryId,
    yearMonth,
    updatedAt: serverTimestamp(),
  };

  if (data.dailyPlanTemplateId !== undefined && data.dailyPlanTemplateId !== '') {
    cleanData.dailyPlanTemplateId = data.dailyPlanTemplateId;
  }
  if (data.note !== undefined) {
    cleanData.note = data.note;
  }
  if (data.reducedHoursReason !== undefined) {
    cleanData.reducedHoursReason = data.reducedHoursReason;
  }
  // boolean은 false도 저장 (명시적으로 항상 저장)
  cleanData.cityHoursEnabled = data.cityHoursEnabled ?? false;

  await setDoc(ref, cleanData, { merge: true });
}
