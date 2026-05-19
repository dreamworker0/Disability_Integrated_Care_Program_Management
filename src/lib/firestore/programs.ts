import {
  collection, doc, getDocs, addDoc, updateDoc, deleteDoc,
  query, where, serverTimestamp, Timestamp, writeBatch
} from 'firebase/firestore';
import { db } from '../firebase';
import type { Program, ProgramFormData } from '../../types/program';
import { ProgramSchema, ProgramFormDataSchema } from '../../types/program';
import { toast } from 'react-hot-toast';
import { logger } from '../logger';

const COL = 'programs';

function toDate(v: Timestamp | string | undefined): string {
  if (!v) return '';
  if (v instanceof Timestamp) return v.toDate().toISOString();
  return v;
}

function fromDoc(id: string, data: Record<string, unknown>): Program {
  const rawData = {
    id,
    orgId: data.orgId as string,
    subCategory: data.subCategory as string,
    midCategory: (data.midCategory as string) ?? '',
    mainCategory: data.mainCategory as string,
    isActive: (data.isActive as boolean) ?? true,
    createdAt: toDate(data.createdAt as Timestamp),
  };
  const parsed = ProgramSchema.safeParse(rawData);
  if (!parsed.success) {
    logger.error(`[Zod Validation Error] Program ID: ${id}`, parsed.error.format());
    toast.error(`[Zod Validation Error] Program ID: ${id}`);
    return rawData as Program;
  }
  return parsed.data;
}

export async function getPrograms(orgId: string): Promise<Program[]> {
  const q = query(
    collection(db, COL),
    where('orgId', '==', orgId)
  );
  const snap = await getDocs(q);
  return snap.docs
    .map(d => fromDoc(d.id, d.data()))
    .sort((a, b) => {
      if (a.mainCategory !== b.mainCategory) return a.mainCategory.localeCompare(b.mainCategory);
      if (a.midCategory !== b.midCategory) return a.midCategory.localeCompare(b.midCategory);
      return a.subCategory.localeCompare(b.subCategory);
    });
}

export async function addProgram(orgId: string, data: ProgramFormData): Promise<string> {
  const parsedData = ProgramFormDataSchema.parse(data);
  const ref = await addDoc(collection(db, COL), {
    ...parsedData,
    orgId,
    createdAt: serverTimestamp(),
  });
  return ref.id;
}

export async function updateProgram(id: string, data: Partial<ProgramFormData>): Promise<void> {
  const parsedData = ProgramFormDataSchema.partial().parse(data);
  await updateDoc(doc(db, COL, id), parsedData);
}

export async function deleteProgram(id: string): Promise<void> {
  await deleteDoc(doc(db, COL, id));
}

/**
 * 엑셀에서 파싱된 프로그램 행을 일괄 추가.
 * 기존 데이터와 (대분류+중분류+소분류) 조합이 동일한 행은 스킵.
 * @returns { addedCount, skippedCount }
 */
export async function bulkAddPrograms(
  orgId: string,
  rows: ProgramFormData[]
): Promise<{ addedCount: number; skippedCount: number }> {
  // 기존 데이터 소분류 집합 생성
  const existing = await getPrograms(orgId);
  const existingKeys = new Set(
    existing.map(p => p.subCategory)
  );

  const toAdd = rows.filter(
    r => !existingKeys.has(r.subCategory)
  );

  if (toAdd.length === 0) {
    return { addedCount: 0, skippedCount: rows.length };
  }

  // Firestore writeBatch 보수적 제한 처리
  const BATCH_SIZE = 250;
  const totalChunks = Math.ceil(toAdd.length / BATCH_SIZE);
  for (let i = 0; i < toAdd.length; i += BATCH_SIZE) {
    const batch = writeBatch(db);
    const chunk = toAdd.slice(i, i + BATCH_SIZE);
    chunk.forEach(r => {
      const parsedData = ProgramFormDataSchema.parse(r);
      const ref = doc(collection(db, COL));
      batch.set(ref, { ...parsedData, orgId, createdAt: serverTimestamp() });
    });
    logger.info(`[Batch] Committing programs upload chunk ${Math.floor(i / BATCH_SIZE) + 1}/${totalChunks}...`);
    await batch.commit();
  }

  return { addedCount: toAdd.length, skippedCount: rows.length - toAdd.length };
}

