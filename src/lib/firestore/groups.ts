import {
  collection, doc, getDocs, addDoc, updateDoc, deleteDoc,
  query, where, orderBy, serverTimestamp, Timestamp
} from 'firebase/firestore';
import { db } from '../firebase';
import type { Group, GroupFormData } from '../../types/group';

const COL = 'groups';

function toDate(v: Timestamp | string | undefined): string {
  if (!v) return '';
  if (v instanceof Timestamp) return v.toDate().toISOString();
  return v;
}

function fromDoc(id: string, data: Record<string, unknown>): Group {
  return {
    id,
    orgId: data.orgId as string,
    yearMonth: data.yearMonth as string,
    groupName: data.groupName as string,
    beneficiaryIds: (data.beneficiaryIds as string[]) ?? [],
    staffIds: (data.staffIds as string[]) ?? [],
    planHoursReductionReason: data.planHoursReductionReason as string | undefined,
    createdAt: toDate(data.createdAt as Timestamp),
    updatedAt: toDate(data.updatedAt as Timestamp),
  };
}

/** 월별 반 목록 조회 */
export async function getGroupsByMonth(orgId: string, yearMonth: string): Promise<Group[]> {
  const q = query(
    collection(db, COL),
    where('orgId', '==', orgId),
    where('yearMonth', '==', yearMonth),
    orderBy('groupName')
  );
  const snap = await getDocs(q);
  return snap.docs.map(d => fromDoc(d.id, d.data()));
}

export async function addGroup(orgId: string, data: GroupFormData): Promise<string> {
  const ref = await addDoc(collection(db, COL), {
    ...data,
    orgId,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  return ref.id;
}

export async function updateGroup(id: string, data: Partial<GroupFormData>): Promise<void> {
  await updateDoc(doc(db, COL, id), {
    ...data,
    updatedAt: serverTimestamp(),
  });
}

export async function deleteGroup(id: string): Promise<void> {
  await deleteDoc(doc(db, COL, id));
}
