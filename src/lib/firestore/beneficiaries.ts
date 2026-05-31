import {
  collection, doc, getDocs, getDoc, addDoc, updateDoc, deleteDoc,
  query, where, orderBy, serverTimestamp, deleteField
} from 'firebase/firestore';
import { db } from '../firebase';
import type { Beneficiary, BeneficiaryFormData } from '../../types/beneficiary';
import { BeneficiarySchema, BeneficiaryFormDataSchema } from '../../types/beneficiary';
import { localCache } from '../localCache';
import { logger } from '../logger';

const COL = 'beneficiaries';

// 모든 필드 변환·검증·폴백은 BeneficiarySchema 가 담당한다(Timestamp→ISO 변환,
// 필드별 .catch 폴백 포함). 여기서는 raw 데이터를 그대로 스키마에 통과시킨다.
function fromDoc(id: string, data: Record<string, unknown>): Beneficiary {
  const parsed = BeneficiarySchema.safeParse({ ...data, id });
  if (!parsed.success) {
    // 필드별 .catch 폴백이 모두 존재하므로, 여기 도달은 data 자체가 객체가 아닌 경우뿐.
    logger.error(`[Zod Validation Error] Beneficiary ID: ${id}`, parsed.error.format());
    return BeneficiarySchema.parse({ id });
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

  const fullHistory = data.history || [];
  const sortedHistory = [...fullHistory].sort((a, b) => {
    const monthCompare = b.appliedYearMonth.localeCompare(a.appliedYearMonth);
    if (monthCompare !== 0) return monthCompare;
    return (b.updatedAt || '').localeCompare(a.updatedAt || '');
  });
  const cachedHistory = sortedHistory.slice(0, 5);
  cleanData.history = cachedHistory;

  const ref = await addDoc(collection(db, COL), {
    ...cleanData,
    orgId,
    assignedStaffUids: data.assignedStaffUids || [],
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  // 서브컬렉션 hourHistories에 전체 이력 저장
  const { writeBatch } = await import('firebase/firestore');
  const batch = writeBatch(db);
  for (const h of sortedHistory) {
    const docRef = doc(db, `${COL}/${ref.id}/hourHistories`, h.appliedYearMonth);
    batch.set(docRef, { ...h, orgId });
  }
  await batch.commit();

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
    cleanData[k] = v;
  }

  // history 필드가 수정 사항에 있으면 최신 5개 캐싱 및 서브컬렉션 동기화
  if (data.history) {
    const sortedHistory = [...data.history].sort((a, b) => {
      const monthCompare = b.appliedYearMonth.localeCompare(a.appliedYearMonth);
      if (monthCompare !== 0) return monthCompare;
      return (b.updatedAt || '').localeCompare(a.updatedAt || '');
    });
    const cachedHistory = sortedHistory.slice(0, 5);
    cleanData.history = cachedHistory;

    // 서브컬렉션용 orgId 획득
    const benDoc = await getDoc(doc(db, COL, id));
    const orgId = benDoc.exists() ? benDoc.data().orgId : '';

    if (orgId) {
      const { writeBatch } = await import('firebase/firestore');
      const batch = writeBatch(db);
      for (const h of sortedHistory) {
        const docRef = doc(db, `${COL}/${id}/hourHistories`, h.appliedYearMonth);
        batch.set(docRef, { ...h, orgId });
      }
      await batch.commit();
    }
  }

  await updateDoc(doc(db, COL, id), {
    ...cleanData,
    updatedAt: serverTimestamp(),
  });
  localCache.invalidatePrefix(`${COL}_`);
}

export async function deleteBeneficiary(id: string): Promise<void> {
  // 서브컬렉션 hourHistories 데이터 일괄 삭제 후 부모 삭제
  const subColRef = collection(db, `${COL}/${id}/hourHistories`);
  const snapshot = await getDocs(subColRef);
  const { writeBatch } = await import('firebase/firestore');
  const batch = writeBatch(db);
  snapshot.docs.forEach(doc => {
    batch.delete(doc.ref);
  });
  batch.delete(doc(db, COL, id));
  await batch.commit();
  localCache.invalidatePrefix(`${COL}_`);
}
