import {
  collection, doc, getDocs, getDocsFromCache, addDoc, updateDoc, deleteDoc,
  query, where, orderBy, serverTimestamp,
  type DocumentReference
} from 'firebase/firestore';
import { db } from '../firebase';
import { logger } from '../logger';
import type { ActivityPlan, ActivityPlanFormData } from '../../types/activityPlan';
import { ActivityPlanSchema } from '../../types/activityPlan';
import { createDocParser } from './parseDoc';
import { syncMonth, peekMonthCache } from './monthlySync';
import { removeIds, removeIdEverywhere, dropMonths } from '../monthCache';
import { replaceByKeyPairsBatch } from './batchReplace';

const COL = 'activityPlans';

// Timestamp→ISO 변환 및 필드별 폴백은 ActivityPlanSchema 가 담당한다.
const fromDoc = createDocParser(ActivityPlanSchema, 'ActivityPlan');

/**
 * 월별 활동계획 조회.
 * 서버 경로는 monthlySync.syncMonth 의 델타 동기화를 탄다 — 재진입 시
 * 「변경된 문서 + 집계 약간」만 읽는다 (실패 시 자동으로 전체 페치 폴백).
 * @param opts.fromCache true 면 서버를 거치지 않고 로컬 캐시에서만 읽는다 (콜드 로딩 첫페인트용).
 *   월 델타 캐시(IndexedDB)를 우선 사용한다 — 월 단위 통째 교체라 유령 문서가 없다.
 *   미스 시 Firestore SDK 캐시(getDocsFromCache)로 폴백하고, 거기에도 없으면 빈 배열.
 */
export async function getActivityPlansByMonth(orgId: string, yearMonth: string, opts?: { fromCache?: boolean }): Promise<ActivityPlan[]> {
  if (opts?.fromCache) {
    const peeked = await peekMonthCache<ActivityPlan>({ col: COL, orgId, yearMonth, schema: ActivityPlanSchema });
    if (peeked) return peeked;
    const startDate = `${yearMonth}-01`;
    const endDate = `${yearMonth}-31`;
    const q = query(
      collection(db, COL),
      where('orgId', '==', orgId),
      where('date', '>=', startDate),
      where('date', '<=', endDate),
      orderBy('date')
    );
    const snap = await getDocsFromCache(q);
    return snap.docs.map(d => fromDoc(d.id, d.data()));
  }
  return syncMonth<ActivityPlan>({ col: COL, orgId, yearMonth, schema: ActivityPlanSchema, fromDoc });
}

/** 특정 날짜의 활동계획 조회 — mutation 직후 그 날짜만 부분 재조회하는 용도 (월 전체 재다운로드 방지) */
export async function getActivityPlansByDate(orgId: string, date: string): Promise<ActivityPlan[]> {
  const q = query(
    collection(db, COL),
    where('orgId', '==', orgId),
    where('date', '==', date)
  );
  const snap = await getDocs(q);
  return snap.docs.map(d => fromDoc(d.id, d.data()));
}

import { ActivityPlanFormDataSchema } from '../../types/activityPlan';

export async function addActivityPlan(orgId: string, uid: string, data: ActivityPlanFormData): Promise<string> {
  const parsedData = ActivityPlanFormDataSchema.parse(data);
  const ref = await addDoc(collection(db, COL), {
    ...parsedData,
    orgId,
    createdBy: uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  return ref.id;
}

export async function updateActivityPlan(id: string, data: Partial<ActivityPlanFormData>): Promise<void> {
  const parsedData = ActivityPlanFormDataSchema.partial().parse(data);
  await updateDoc(doc(db, COL, id), {
    ...parsedData,
    updatedAt: serverTimestamp(),
  });
}

export async function deleteActivityPlan(id: string): Promise<void> {
  await deleteDoc(doc(db, COL, id));
  // 시그니처에 orgId/date 가 없으므로 캐시된 모든 월에서 id를 제거한다
  // (캐시 월은 많아야 몇 개 — 비용 절감용 훅일 뿐, 정합성은 syncMonth 가 보장)
  await removeIdEverywhere(COL, id);
}

import { writeBatch } from 'firebase/firestore';

/** 특정 날짜 + 특정 반의 활동계획 조회 */
export async function getActivityPlansByDateAndGroup(
  orgId: string,
  date: string,
  group: string
): Promise<ActivityPlan[]> {
  const q = query(
    collection(db, COL),
    where('orgId', '==', orgId),
    where('date', '==', date),
    where('group', '==', group)
  );
  const snap = await getDocs(q);
  return snap.docs.map(d => fromDoc(d.id, d.data()));
}

/** 특정 날짜, 특정 반의 기존 일정을 모두 삭제하고 새로운 일정들로 덮어쓰는 배치 함수 */
export async function replaceGroupActivityPlansBatch(
  orgId: string,
  date: string,
  group: string,
  plans: ActivityPlanFormData[],
  uid: string
): Promise<void> {
  const batch = writeBatch(db);
  
  // 1. 기존 삭제
  const q = query(
    collection(db, COL),
    where('orgId', '==', orgId),
    where('date', '==', date),
    where('group', '==', group)
  );
  const snap = await getDocs(q);
  const deletedIds = snap.docs.map(d => d.id);
  snap.docs.forEach(d => batch.delete(d.ref));

  // 2. 신규 추가
  plans.forEach(p => {
    const parsedData = ActivityPlanFormDataSchema.parse(p);
    const newRef = doc(collection(db, COL));
    batch.set(newRef, {
      ...parsedData,
      orgId,
      createdBy: uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    });
  });

  await batch.commit();

  // 월 캐시에서 삭제분 제거 (신규분은 다음 syncMonth 델타가 자동으로 잡는다)
  await removeIds(COL, orgId, date.slice(0, 7), deletedIds);
}

export async function uploadExcelActivityPlansBatch(
  orgId: string,
  uid: string,
  plans: ActivityPlanFormData[]
): Promise<void> {
  // 대량 교체이므로 영향받은 월의 캐시는 통째로 폐기 (다음 진입 시 전체 페치 1회)
  const affectedMonths = [...new Set(plans.map(p => (p.date || '').slice(0, 7)).filter(m => m.length === 7))];

  // (날짜 + 반) 조합이 같은 기존 계획을 삭제하고 새로 삽입 — 공통 배치 헬퍼로 위임
  try {
    await replaceByKeyPairsBatch(COL, orgId, plans, {
      keyFields: ['date', 'group'],
      keyOf: p => (p.date && p.group) ? [p.date, p.group] : null,
      buildDoc: p => {
        if (!p.beneficiaryId) {
          logger.warn('Warning: Attempted to save activity plan without beneficiaryId. Skipped.', p);
          return null;
        }
        const parsedData = ActivityPlanFormDataSchema.parse(p);
        // dailyPlanTemplateLabel은 엑셀 파싱용 필드이므로 Firestore에 저장하지 않는다
        delete (parsedData as Record<string, unknown>).dailyPlanTemplateLabel;
        return {
          ...parsedData,
          orgId,
          createdBy: uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        };
      },
    });
  } catch (error) {
    // 앞 배치는 이미 반영됐을 수 있다 — 캐시를 버려 화면이 서버 상태로 다시 맞춰지게 한다.
    // 캐시 정리 실패가 원래 오류를 가리지 않게 삼킨다(다음 syncMonth 가 바로잡는다).
    try { await dropMonths(COL, orgId, affectedMonths); } catch { /* 다음 syncMonth 가 바로잡는다 */ }
    throw error;
  }

  await dropMonths(COL, orgId, affectedMonths);
}

/**
 * 특정 날짜의 특정 시간대(timeSlot)에 공통 프로그램을 적용하는 배치 함수.
 * 대상 당사자(classMatchings)별 이용자 단위 문서로만 저장한다.
 * (반 공통(beneficiaryId 없음) 중복 문서는 만들지 않음 — 이용자 단위 모델로 통일)
 */
export async function upsertCommonSlotActivityPlansBatch(
  orgId: string,
  date: string,
  timeSlots: string[],
  program: string,
  uid: string,
  classMatchings: { group: string; beneficiaryId: string }[],
  category?: { programMainCategory?: string | null; programMidCategory?: string | null }
): Promise<void> {
  if (!timeSlots || timeSlots.length === 0) return;

  type Operation = { type: 'delete' | 'set'; ref: DocumentReference; id?: string; data?: Record<string, unknown> };
  // (이용자 × 시간대) 단위로 "기존 문서 삭제 + 새 문서 생성"을 묶는다. 한 단위는 반드시 같은 배치로 커밋해,
  // 배치가 나뉘어 중간에 실패해도 그 칸은 옛 계획이 남거나 새 계획으로 바뀔 뿐 비지 않게 한다.
  // 예전에는 삭제를 전부 앞에 몰아 450건씩 잘라, 뒤 배치가 실패하면 삭제만 반영돼 계획이 사라졌다
  // (2026-10-14 테스트 확충 중 발견).
  const units = new Map<string, Operation[]>();
  const unitKey = (beneficiaryId: string, slot: string) => `${beneficiaryId}\u0000${slot}`;
  const unitOf = (key: string) => {
    let unit = units.get(key);
    if (!unit) { unit = []; units.set(key, unit); }
    return unit;
  };

  // 1. 기존의 해당 날짜 모든 일정 조회
  const q = query(
    collection(db, COL),
    where('orgId', '==', orgId),
    where('date', '==', date)
  );
  const snap = await getDocs(q);

  const targetBenIds = new Set(classMatchings.map(m => m.beneficiaryId));

  // 2. 삭제 대상 필터링 (선택된 시간대 + 대상 당사자)
  snap.docs.forEach(d => {
    const data = d.data();
    const slot = data.timeSlot;
    const benId = data.beneficiaryId;

    if (timeSlots.includes(slot)) {
      const isTargetBeneficiary = benId && targetBenIds.has(benId);

      if (isTargetBeneficiary) {
        unitOf(unitKey(benId, slot)).push({ type: 'delete', ref: d.ref, id: d.id });
      }
    }
  });

  // 3. 신규 생성 대상 구성 (당사자별 x 선택한 슬롯별 — 이용자 단위 문서만 생성)
  classMatchings.forEach(m => {
    timeSlots.forEach(slot => {
      unitOf(unitKey(m.beneficiaryId, slot)).push({
        type: 'set',
        ref: doc(collection(db, COL)),
        data: {
          orgId,
          date,
          group: m.group,
          timeSlot: slot,
          program,
          // 삭제된 프로그램 복원용 denormalize (값이 있을 때만 저장)
          ...(category?.programMainCategory ? { programMainCategory: category.programMainCategory } : {}),
          ...(category?.programMidCategory ? { programMidCategory: category.programMidCategory } : {}),
          beneficiaryId: m.beneficiaryId,
          createdBy: uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp()
        }
      });
    });
  });

  // 4. Batch Commit (ChunkSize=450, 단위는 쪼개지 않는다)
  const CHUNK_SIZE = 450;
  const chunks: Operation[][] = [];
  let current: Operation[] = [];
  for (const unit of units.values()) {
    if (current.length > 0 && current.length + unit.length > CHUNK_SIZE) {
      chunks.push(current);
      current = [];
    }
    current.push(...unit);
  }
  if (current.length > 0) chunks.push(current);

  // 월 캐시에서 삭제분 제거 (신규분은 다음 syncMonth 델타가 자동으로 잡는다) — 커밋된 배치의 삭제분만
  const yearMonth = date.slice(0, 7);
  const committedDeletedIds: string[] = [];
  try {
    for (const chunk of chunks) {
      const batch = writeBatch(db);
      chunk.forEach(op => {
        if (op.type === 'delete') {
          batch.delete(op.ref);
        } else {
          batch.set(op.ref, op.data);
        }
      });
      await batch.commit();
      chunk.forEach(op => { if (op.type === 'delete' && op.id) committedDeletedIds.push(op.id); });
    }
  } catch (error) {
    // 앞 배치는 이미 반영됐다 — 그 삭제분은 캐시에서도 지워 화면과 서버를 맞춘다
    if (committedDeletedIds.length > 0) {
      try {
        await removeIds(COL, orgId, yearMonth, committedDeletedIds);
      } catch {
        // 캐시 정리 실패는 원래 오류를 가리지 않는다 — 다음 syncMonth 가 바로잡는다
      }
    }
    throw error;
  }

  await removeIds(COL, orgId, yearMonth, committedDeletedIds);
}


