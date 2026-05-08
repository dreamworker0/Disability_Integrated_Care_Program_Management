import {
  collection, doc, getDocs, getDoc, addDoc, updateDoc, deleteDoc,
  query, where, orderBy, serverTimestamp, Timestamp, deleteField
} from 'firebase/firestore';
import { db } from '../firebase';
import type { Beneficiary, BeneficiaryFormData } from '../../types/beneficiary';
import { BeneficiarySchema, BeneficiaryFormDataSchema } from '../../types/beneficiary';
import { localCache } from '../localCache';
import { toast } from 'react-hot-toast';
import { logger } from '../logger';

const COL = 'beneficiaries';

function toDate(v: Timestamp | string | undefined): string {
  if (!v) return '';
  if (v instanceof Timestamp) return v.toDate().toISOString();
  return v;
}

function fromDoc(id: string, data: Record<string, unknown>): Beneficiary {
  const rawData = {
    id,
    orgId: data.orgId as string,
    name: data.name as string,
    birthDate: data.birthDate as string,
    gender: data.gender as '남' | '여',
    allottedHours: data.allottedHours as 132 | 176,
    disabilityType: data.disabilityType as string,
    group: data.group as string | undefined,
    emoji: data.emoji as string | undefined,
    note: data.note as string | undefined,
    registrationDate: data.registrationDate as string | undefined,
    isActive: (data.isActive as boolean) ?? true,
    assignedStaffUids: (data.assignedStaffUids as string[]) || [],
    dailyPlanTemplateId: data.dailyPlanTemplateId as string | undefined,
    createdAt: toDate(data.createdAt as Timestamp),
    updatedAt: toDate(data.updatedAt as Timestamp),
  };

  const parsed = BeneficiarySchema.safeParse(rawData);
  if (!parsed.success) {
    logger.error(`[Zod Validation Error] Beneficiary ID: ${id}`, parsed.error.format());
    toast.error(`[Zod Validation Error] Beneficiary ID: ${id}`);
    return rawData as Beneficiary;
  }
  return parsed.data;
}

export async function getBeneficiaries(orgId: string): Promise<Beneficiary[]> {
  const cacheKey = `${COL}_${orgId}`;
  return localCache.getOrFetch(cacheKey, async () => {
    const q = query(
      collection(db, COL),
      where('orgId', '==', orgId),
      orderBy('name')
    );
    const snap = await getDocs(q);
    return snap.docs.map(d => fromDoc(d.id, d.data()));
  }, 60000); // 1분 캐시
}

export async function getBeneficiary(id: string): Promise<Beneficiary | null> {
  const snap = await getDoc(doc(db, COL, id));
  if (!snap.exists()) return null;
  return fromDoc(snap.id, snap.data());
}

export async function addBeneficiary(orgId: string, data: BeneficiaryFormData): Promise<string> {
  const parsedData = BeneficiaryFormDataSchema.parse(data);
  // Firestore는 undefined 값을 허용하지 않으므로 제거
  const cleanData = Object.fromEntries(
    Object.entries(parsedData).filter(([, v]) => v !== undefined)
  );
  const ref = await addDoc(collection(db, COL), {
    ...cleanData,
    orgId,
    assignedStaffUids: data.assignedStaffUids || [],
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  localCache.invalidatePrefix(`${COL}_${orgId}`);
  return ref.id;
}

export async function updateBeneficiary(id: string, data: Partial<BeneficiaryFormData>): Promise<void> {
  const parsedData = BeneficiaryFormDataSchema.partial().parse(data);
  // undefined 값 제거, 빈 문자열(미지정) 필드는 Firestore 필드 삭제
  const cleanData: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(parsedData)) {
    if (v === undefined) {
      // emoji가 undefined면 Firestore 필드 삭제 (초기화)
      if (k === 'emoji') cleanData[k] = deleteField();
      continue;
    }
    // dailyPlanTemplateId가 빈 문자열이면 필드 삭제
    if (k === 'dailyPlanTemplateId' && v === '') {
      cleanData[k] = deleteField();
    } else {
      cleanData[k] = v;
    }
  }
  await updateDoc(doc(db, COL, id), {
    ...cleanData,
    updatedAt: serverTimestamp(),
  });
  localCache.invalidatePrefix(`${COL}_`);
}

export async function deleteBeneficiary(id: string): Promise<void> {
  await deleteDoc(doc(db, COL, id));
  localCache.invalidatePrefix(`${COL}_`);
}
