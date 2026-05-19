import {
  collection, doc, getDocs, addDoc, updateDoc, deleteDoc,
  query, where, orderBy, serverTimestamp, Timestamp, getCountFromServer, limit, onSnapshot, startAfter, QueryDocumentSnapshot
} from 'firebase/firestore';
import { db } from '../firebase';
import type { ActivityRecord, ActivityRecordFormData } from '../../types/activityRecord';
import { ActivityRecordSchema } from '../../types/activityRecord';

const COL = 'activityRecords';

function toDate(v: Timestamp | string | undefined): string {
  if (!v) return '';
  if (v instanceof Timestamp) return v.toDate().toISOString();
  return v;
}

function fromDoc(id: string, data: Record<string, unknown>): ActivityRecord {
  const rawData = {
    id,
    orgId: data.orgId as string,
    beneficiaryId: data.beneficiaryId as string,
    beneficiaryName: data.beneficiaryName as string,
    date: data.date as string,
    timeSlot: data.timeSlot as string | undefined,
    startTime: data.startTime as string | undefined,
    endTime: data.endTime as string | undefined,
    programCategory: data.programCategory as string,
    activityNote: data.activityNote as string | undefined,
    supportContent: data.supportContent as string,
    bodyTemp: data.bodyTemp as string | undefined,
    specialNote: data.specialNote as string | undefined,
    substituteStaffId: data.substituteStaffId as string | undefined,
    substituteStaffName: data.substituteStaffName as string | undefined,
    arrivalTime: data.arrivalTime as string | undefined,
    departureTime: data.departureTime as string | undefined,
    activityContent: data.activityContent as string | undefined,
    observationNote: data.observationNote as string | undefined,
    paymentApproved: (data.paymentApproved as boolean) ?? false,
    paymentModified: (data.paymentModified as boolean) ?? false,
    createdBy: data.createdBy as string,
    createdAt: toDate(data.createdAt as Timestamp),
    updatedAt: toDate(data.updatedAt as Timestamp),
    status: data.status as 'completed' | 'hidden' | 'pending_review' | undefined,
  };

  const parsed = ActivityRecordSchema.safeParse(rawData);
  if (!parsed.success) {
    logger.error(`[Zod Validation Error] ActivityRecord ID: ${id}`, parsed.error.format());
    toast.error(`[Zod Validation Error] ActivityRecord ID: ${id}`);
    return rawData as ActivityRecord; // 오류 시 기존 방식으로 반환하여 앱 붕괴 방지
  }
  return parsed.data as ActivityRecord;
}

/** 월별 이용자 활동기록 조회 (기관 전체) */
export async function getActivityRecordsByMonth(orgId: string, yearMonth: string): Promise<ActivityRecord[]> {
  const startDate = `${yearMonth}-01`;
  const endDate = `${yearMonth}-31`;
  const q = query(
    collection(db, COL),
    where('orgId', '==', orgId),
    where('date', '>=', startDate),
    where('date', '<=', endDate),
    orderBy('date'),
    orderBy('beneficiaryName')
  );
  const snap = await getDocs(q);
  return snap.docs.map(d => fromDoc(d.id, d.data()));
}

/** 월별 활동기록 실시간 리스너 — 직원 기록이 올라오면 즉시 관리자 화면에 반영 */
export function subscribeActivityRecordsByMonth(
  orgId: string,
  yearMonth: string,
  onUpdate: (records: ActivityRecord[]) => void
): () => void {
  const startDate = `${yearMonth}-01`;
  const endDate = `${yearMonth}-31`;
  const q = query(
    collection(db, COL),
    where('orgId', '==', orgId),
    where('date', '>=', startDate),
    where('date', '<=', endDate),
    orderBy('date'),
    orderBy('beneficiaryName')
  );
  const unsubscribe = onSnapshot(q, snap => {
    onUpdate(snap.docs.map(d => fromDoc(d.id, d.data())));
  }, error => {
    console.error('[ActivityRecords] Snapshot error:', error);
  });
  return unsubscribe;
}

/** 특정 직원의 월별 활동기록 조회 (내 일지) */
export async function getMonthlyMyActivityRecords(orgId: string, uid: string, yearMonth: string): Promise<ActivityRecord[]> {
  const startDate = `${yearMonth}-01`;
  const endDate = `${yearMonth}-31`;
  const q = query(
    collection(db, COL),
    where('orgId', '==', orgId),
    where('createdBy', '==', uid),
    where('date', '>=', startDate),
    where('date', '<=', endDate),
    orderBy('date', 'desc')
  );
  const snap = await getDocs(q);
  return snap.docs.map(d => fromDoc(d.id, d.data()));
}

/** 특정 이용자 활동기록 조회 */
export async function getActivityRecordsByBeneficiary(
  orgId: string, beneficiaryId: string, yearMonth: string
): Promise<ActivityRecord[]> {
  const startDate = `${yearMonth}-01`;
  const endDate = `${yearMonth}-31`;
  const q = query(
    collection(db, COL),
    where('orgId', '==', orgId),
    where('beneficiaryId', '==', beneficiaryId),
    where('date', '>=', startDate),
    where('date', '<=', endDate),
    orderBy('date')
  );
  const snap = await getDocs(q);
  return snap.docs.map(d => fromDoc(d.id, d.data()));
}

import { ActivityRecordFormDataSchema } from '../../types/activityRecord';
import { toast } from 'react-hot-toast';
import { logger } from '../logger';

export async function addActivityRecord(
  orgId: string, uid: string, data: ActivityRecordFormData
): Promise<string> {
  const parsedData = ActivityRecordFormDataSchema.parse(data);
  const ref = await addDoc(collection(db, COL), {
    ...parsedData,
    orgId,
    createdBy: uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  return ref.id;
}

export async function updateActivityRecord(
  id: string, data: Partial<ActivityRecordFormData>
): Promise<void> {
  const parsedData = ActivityRecordFormDataSchema.partial().parse(data);
  await updateDoc(doc(db, COL, id), {
    ...parsedData,
    updatedAt: serverTimestamp(),
  });
}

export async function deleteActivityRecord(id: string): Promise<void> {
  await deleteDoc(doc(db, COL, id));
}

/** 관리자가 직원 등록 기록을 확인 완료 처리 (pending_review → completed) */
export async function confirmActivityRecord(id: string): Promise<void> {
  await updateDoc(doc(db, COL, id), {
    status: 'completed',
    updatedAt: serverTimestamp(),
  });
}

/** 관리자가 직원 등록 기록의 확인을 취소 처리 (completed → pending_review) */
export async function unconfirmActivityRecord(id: string): Promise<void> {
  await updateDoc(doc(db, COL, id), {
    status: 'pending_review',
    updatedAt: serverTimestamp(),
  });
}


/** 오늘 등록된 활동기록 건수 조회 (쿼리 최적화) */
export async function getTodayActivityCount(orgId: string): Promise<number> {
  const today = new Date();
  const year = today.getFullYear();
  const month = String(today.getMonth() + 1).padStart(2, '0');
  const date = String(today.getDate()).padStart(2, '0');
  const todayStr = `${year}-${month}-${date}`;

  const q = query(
    collection(db, COL),
    where('orgId', '==', orgId),
    where('date', '==', todayStr)
  );
  
  const snap = await getCountFromServer(q);
  return snap.data().count;
}

/** 최근 활동기록 조회 (대시보드 위젯용) */
export async function getRecentActivityRecords(orgId: string, limitCount = 5): Promise<ActivityRecord[]> {
  const q = query(
    collection(db, COL),
    where('orgId', '==', orgId),
    orderBy('createdAt', 'desc'),
    limit(limitCount)
  );
  const snap = await getDocs(q);
  return snap.docs.map(d => fromDoc(d.id, d.data()));
}

/**
 * 특정 날짜에 대한 이용자 목록의 활동기록 전체 조회 (반 공유용)
 * Firestore 'in' 쿼리는 최대 10개 제한이므로 청크 분할 처리
 */
export async function getActivityRecordsByBeneficiariesAndDate(
  orgId: string,
  beneficiaryIds: string[],
  dateStr: string
): Promise<ActivityRecord[]> {
  if (beneficiaryIds.length === 0) return [];

  const CHUNK_SIZE = 10;
  const chunks: string[][] = [];
  for (let i = 0; i < beneficiaryIds.length; i += CHUNK_SIZE) {
    chunks.push(beneficiaryIds.slice(i, i + CHUNK_SIZE));
  }

  const results = await Promise.all(
    chunks.map(chunk => {
      const q = query(
        collection(db, COL),
        where('orgId', '==', orgId),
        where('beneficiaryId', 'in', chunk),
        where('date', '==', dateStr),
        orderBy('createdAt', 'asc')
      );
      return getDocs(q).then(snap => snap.docs.map(d => fromDoc(d.id, d.data())));
    })
  );

  return results.flat();
}

/** 대시보드 액션 아이템용: 관리자 확인 대기 중인(pending_review) 기록 조회 */
export async function getPendingReviewRecords(orgId: string): Promise<ActivityRecord[]> {
  const q = query(
    collection(db, COL),
    where('orgId', '==', orgId),
    where('status', '==', 'pending_review'),
    orderBy('createdAt', 'desc'),
    limit(50) // 너무 많으면 화면이 길어지므로 50개 제한
  );
  const snap = await getDocs(q);
  return snap.docs.map(d => fromDoc(d.id, d.data()));
}

/** 대시보드 모니터링용: 오늘 생성된/해당되는 활동 기록 전체 조회 */
export async function getTodayActivities(orgId: string): Promise<ActivityRecord[]> {
  const today = new Date();
  const year = today.getFullYear();
  const month = String(today.getMonth() + 1).padStart(2, '0');
  const date = String(today.getDate()).padStart(2, '0');
  const todayStr = `${year}-${month}-${date}`;

  const q = query(
    collection(db, COL),
    where('orgId', '==', orgId),
    where('date', '==', todayStr),
    orderBy('createdAt', 'desc')
  );
  const snap = await getDocs(q);
  return snap.docs.map(d => fromDoc(d.id, d.data()));
}

/**
 * 대형 기관 목록 조회용 커서 기반 페이지네이션 함수
 * 월간 달력이 아닌 순수 목록형 뷰(예: 월간 활동 기록 목록)에서 사용
 */
export async function getActivityRecordsPaginated(
  orgId: string,
  yearMonth: string,
  pageSize: number,
  lastDoc: QueryDocumentSnapshot | null
): Promise<{ records: ActivityRecord[], lastVisible: QueryDocumentSnapshot | null }> {
  let q;
  if (lastDoc) {
    q = query(
      collection(db, COL),
      where('orgId', '==', orgId),
      where('yearMonth', '==', yearMonth),
      orderBy('createdAt', 'desc'),
      startAfter(lastDoc),
      limit(pageSize)
    );
  } else {
    q = query(
      collection(db, COL),
      where('orgId', '==', orgId),
      where('yearMonth', '==', yearMonth),
      orderBy('createdAt', 'desc'),
      limit(pageSize)
    );
  }

  const snap = await getDocs(q);
  const records = snap.docs.map(d => fromDoc(d.id, d.data()));
  const lastVisible = snap.docs.length > 0 ? snap.docs[snap.docs.length - 1] : null;

  return { records, lastVisible };
}

