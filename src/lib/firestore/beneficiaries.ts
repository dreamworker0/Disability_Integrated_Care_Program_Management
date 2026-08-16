import {
  collection, doc, getDocs, getDoc, addDoc, updateDoc,
  query, where, orderBy, serverTimestamp, deleteField
} from 'firebase/firestore';
import { db } from '../firebase';
import type { Beneficiary, BeneficiaryFormData } from '../../types/beneficiary';
import { BeneficiarySchema, BeneficiaryFormDataSchema } from '../../types/beneficiary';
import { localCache } from '../localCache';
import { createDocParser } from './parseDoc';
import { logger } from '../logger';
import {
  BeneficiaryDeletionError,
  assertBeneficiaryDeletable,
  clearBeneficiaryReferences,
  invalidateBeneficiaryReferenceCaches,
} from './beneficiaryDeletionGuard';

const COL = 'beneficiaries';

// 모든 필드 변환·검증·폴백은 BeneficiarySchema 가 담당한다(Timestamp→ISO 변환,
// 필드별 .catch 폴백 포함). 여기서는 raw 데이터를 그대로 스키마에 통과시킨다.
const fromDoc = createDocParser(BeneficiarySchema, 'Beneficiary');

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

export async function getBeneficiary(orgId: string, id: string): Promise<Beneficiary | null> {
  const snap = await getDoc(doc(db, COL, id));
  if (!snap.exists()) return null;
  const beneficiary = fromDoc(snap.id, snap.data());
  // 방어적 조직 격리: firestore.rules 가 1차로 교차조직 읽기를 차단하지만,
  // 규칙이 변경/회귀하더라도 코드 레벨에서 다른 기관 문서가 새어 나가지 않도록 재확인한다.
  if (beneficiary.orgId !== orgId) {
    logger.warn(`[org-isolation] getBeneficiary: orgId 불일치 (요청=${orgId}, 문서=${beneficiary.orgId}, id=${id})`);
    return null;
  }
  return beneficiary;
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

export async function deleteBeneficiary(orgId: string, id: string, beneficiaryName?: string): Promise<void> {
  // 기관 확인을 먼저 — 이 값이 틀리면 이후 참조 조회가 엉뚱한 기관을 훑는다.
  // getBeneficiary 는 문서가 없거나 기관이 다르면 null 을 준다(둘 다 삭제를 진행하면 안 되는 상황).
  const target = await getBeneficiary(orgId, id);
  if (!target) {
    throw new BeneficiaryDeletionError(
      'check-failed',
      '이용자 정보를 확인할 수 없어 삭제를 중단했습니다. 목록을 새로고침한 뒤 다시 시도해 주세요.',
    );
  }

  await assertBeneficiaryDeletable(orgId, id, beneficiaryName ?? target.name);
  await clearBeneficiaryReferences(orgId, id);

  // 서브컬렉션 hourHistories 데이터 일괄 삭제 후 부모 삭제.
  //
  // where('orgId','==',orgId) 는 선택이 아니라 필수다. hourHistories 의 read 규칙은
  // `isOrgMember(resource.data.orgId)` 인데, Firestore 의 list 평가에서 resource 는 빈
  // 객체라 등가 필터로 그 필드를 채워 주지 않으면 규칙이 통째로 거부된다
  // ("Property orgId is undefined on object. for 'list'"). 필터가 없던 시절에는
  // superAdmin(isSuperAdmin() 우회)만 이용자를 삭제할 수 있었고, 기관 관리자에게는
  // 항상 permission-denied 였다. 쓰기 경로(addBeneficiary/updateBeneficiary)가 모든
  // 이력 문서에 orgId 를 저장하므로 이 필터로 누락되는 문서는 없다.
  const subColRef = collection(db, `${COL}/${id}/hourHistories`);
  const snapshot = await getDocs(query(subColRef, where('orgId', '==', orgId)));
  const { writeBatch } = await import('firebase/firestore');
  const batch = writeBatch(db);
  snapshot.docs.forEach(doc => {
    batch.delete(doc.ref);
  });
  batch.delete(doc(db, COL, id));
  await batch.commit();

  // 기관 단위로만 비운다 — 삭제한 기관의 목록만 다시 읽으면 된다.
  localCache.invalidatePrefix(`${COL}_${orgId}`);
  // 참조를 지워도 캐시가 살아 있으면 화면에는 유령이 그대로 남는다 (반별 매칭 캐시 TTL 60초).
  invalidateBeneficiaryReferenceCaches(orgId);
}
