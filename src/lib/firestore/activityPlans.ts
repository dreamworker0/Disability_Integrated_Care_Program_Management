import {
  collection, doc, getDocs, addDoc, updateDoc, deleteDoc,
  query, where, orderBy, serverTimestamp, Timestamp,
  type DocumentReference
} from 'firebase/firestore';
import { db } from '../firebase';
import type { ActivityPlan, ActivityPlanFormData } from '../../types/activityPlan';
import { ActivityPlanSchema } from '../../types/activityPlan';

const COL = 'activityPlans';

function toDate(v: Timestamp | string | undefined): string {
  if (!v) return '';
  if (v instanceof Timestamp) return v.toDate().toISOString();
  return v;
}

function fromDoc(id: string, data: Record<string, unknown>): ActivityPlan {
  const rawData = {
    id,
    orgId: data.orgId as string,
    date: data.date as string,
    
    // 집단용
    group: data.group as string | undefined,
    timeSlot: data.timeSlot as ActivityPlan['timeSlot'],
    program: data.program as string | undefined,
    programId: data.programId as string | undefined,

    // 1:1 지원용
    staffUid: data.staffUid as string | undefined,
    beneficiaryId: data.beneficiaryId as string | undefined,
    startTime: data.startTime as string | undefined,
    endTime: data.endTime as string | undefined,
    activityType: data.activityType as string | undefined,

    // 활동기록(실적 입력) 필드
    clientId: data.clientId as string | undefined,
    clientName: data.clientName as string | undefined,
    status: data.status as 'planned' | 'completed' | 'absent' | undefined,
    programCategory: data.programCategory as string | undefined,
    substituteStaffUid: data.substituteStaffUid as string | undefined,
    substituteStaffName: data.substituteStaffName as string | undefined,
    recordDetail: data.recordDetail as string | undefined,
    note: data.note as string | undefined,
    planTitle: data.planTitle as string | undefined,

    createdBy: data.createdBy as string,
    createdAt: toDate(data.createdAt as Timestamp),
    updatedAt: toDate(data.updatedAt as Timestamp),
  };

  const parsed = ActivityPlanSchema.safeParse(rawData);
  if (!parsed.success) {
    logger.error(`[Zod Validation Error] ActivityPlan ID: ${id}`, parsed.error.format());
    toast.error(`[Zod Validation Error] ActivityPlan ID: ${id}`);
    return rawData as ActivityPlan; // 오류 시 기존 방식으로 반환
  }
  return parsed.data as ActivityPlan;
}

/** 월별 활동계획 조회 */
export async function getActivityPlansByMonth(orgId: string, yearMonth: string): Promise<ActivityPlan[]> {
  const startDate = `${yearMonth}-01`;
  const endDate = `${yearMonth}-31`;
  const q = query(
    collection(db, COL),
    where('orgId', '==', orgId),
    where('date', '>=', startDate),
    where('date', '<=', endDate),
    orderBy('date')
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
}

import { writeBatch } from 'firebase/firestore';
import { toast } from 'react-hot-toast';
import { logger } from '../logger';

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
}

export async function uploadExcelActivityPlansBatch(
  orgId: string,
  uid: string,
  plans: ActivityPlanFormData[]
): Promise<void> {
  const uniquePairs = new Map<string, { date: string; group: string }>();
  plans.forEach(p => {
    if (p.date && p.group) {
      uniquePairs.set(`${p.date}_${p.group}`, { date: p.date, group: p.group });
    }
  });

  const docsToDelete: DocumentReference[] = [];
  
  // 기존 문서들 찾기 (엑셀이나 모달에 포함된 날짜-반 조합 대상)
  for (const pair of uniquePairs.values()) {
    const q = query(
      collection(db, COL),
      where('orgId', '==', orgId),
      where('date', '==', pair.date),
      where('group', '==', pair.group)
    );
    const snap = await getDocs(q);
    snap.docs.forEach(d => docsToDelete.push(d.ref));
  }

  const operations: { type: 'delete' | 'set'; ref: DocumentReference; data?: ActivityPlanFormData }[] = [];
  docsToDelete.forEach(ref => {
    operations.push({ type: 'delete', ref });
  });
  plans.forEach(p => {
    const parsedData = ActivityPlanFormDataSchema.parse(p);
    operations.push({ type: 'set', ref: doc(collection(db, COL)), data: parsedData });
  });

  // Firestore 배치 제한(500)을 고려하여 450개씩 끊어서 처리
  const CHUNK_SIZE = 450;
  for (let i = 0; i < operations.length; i += CHUNK_SIZE) {
    const chunk = operations.slice(i, i + CHUNK_SIZE);
    const batch = writeBatch(db);
    
    chunk.forEach(op => {
      if (op.type === 'delete') {
        batch.delete(op.ref);
      } else {
        batch.set(op.ref, {
          ...op.data,
          orgId,
          createdBy: uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp()
        });
      }
    });
    
    await batch.commit();
  }
}

/** 
 * 특정 날짜의 특정 시간대(timeSlot)를 모든 반과 모든 당사자에게 공통으로 덮어씌우는 배치 함수 
 */
export async function upsertCommonSlotActivityPlansBatch(
  orgId: string,
  date: string,
  timeSlots: string[],
  program: string,
  uid: string,
  groups: string[],
  classMatchings: { group: string; beneficiaryId: string }[]
): Promise<void> {
  if (!timeSlots || timeSlots.length === 0) return;

  const operations: { type: 'delete' | 'set'; ref: DocumentReference; data?: any }[] = [];

  // 1. 기존의 해당 날짜, 선택된 시간대들의 일정 조회 후 삭제 (덮어쓰기)
  // Firestore의 'in' 연산자는 최대 10개의 요소만 허용하므로, 10개씩 분할하여 쿼리
  const chunkSize = 10;
  for (let i = 0; i < timeSlots.length; i += chunkSize) {
    const slotsChunk = timeSlots.slice(i, i + chunkSize);
    const q = query(
      collection(db, COL),
      where('orgId', '==', orgId),
      where('date', '==', date),
      where('timeSlot', 'in', slotsChunk)
    );
    const snap = await getDocs(q);
    snap.docs.forEach(d => {
      operations.push({ type: 'delete', ref: d.ref });
    });
  }

  // 2. 신규 생성 대상 구성 (당사자별 x 선택한 슬롯별)
  classMatchings.forEach(m => {
    timeSlots.forEach(slot => {
      operations.push({
        type: 'set',
        ref: doc(collection(db, COL)),
        data: {
          orgId,
          date,
          group: m.group,
          timeSlot: slot,
          program,
          beneficiaryId: m.beneficiaryId,
          createdBy: uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp()
        }
      });
    });
  });

  // 3. 신규 생성 대상 구성 (그룹 공통 일정 x 선택한 슬롯별 - beneficiaryId가 없는 문서)
  groups.forEach(g => {
    timeSlots.forEach(slot => {
      operations.push({
        type: 'set',
        ref: doc(collection(db, COL)),
        data: {
          orgId,
          date,
          group: g,
          timeSlot: slot,
          program,
          beneficiaryId: '',
          createdBy: uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp()
        }
      });
    });
  });

  // 4. Batch Commit (ChunkSize=450)
  const CHUNK_SIZE = 450;
  for (let i = 0; i < operations.length; i += CHUNK_SIZE) {
    const chunk = operations.slice(i, i + CHUNK_SIZE);
    const batch = writeBatch(db);
    
    chunk.forEach(op => {
      if (op.type === 'delete') {
        batch.delete(op.ref);
      } else {
        batch.set(op.ref, op.data);
      }
    });
    
    await batch.commit();
  }
}


