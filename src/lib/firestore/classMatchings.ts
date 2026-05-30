import { collection, doc, getDocs, query, where, deleteDoc } from 'firebase/firestore';
import { db } from '../firebase';
import { ClassMatchingSchema, type ClassMatching } from '../../types/classMatching';
import { fromFirestore } from '../../schemas/common';
import { localCache } from '../localCache';

const COLLECTION_NAME = 'classMatchings';

export async function getClassMatchings(organizationId: string, yearMonth: string): Promise<ClassMatching[]> {
  const cacheKey = `${COLLECTION_NAME}_${organizationId}_${yearMonth}`;
  return localCache.getOrFetch(cacheKey, async () => {
    const q = query(
      collection(db, COLLECTION_NAME),
      where('organizationId', '==', organizationId),
      where('yearMonth', '==', yearMonth)
    );
    const snapshot = await getDocs(q);
    return snapshot.docs.map(doc => fromFirestore(doc, ClassMatchingSchema));
  }, 60000);
}

export async function saveClassMatchings(organizationId: string, matchings: ClassMatching[]): Promise<void> {
  // 간단하게 일괄 처리를 위해 batch를 사용할 수 있지만, 여기서는 setDoc과 deleteDoc을 조합하거나
  // 편의상 넘어온 matchings를 각각 upsert.
  // 주의: 삭제된 항목 동기화가 필요하면 기존 항목을 가져와서 비교해야 함.
  
  const { writeBatch } = await import('firebase/firestore');
  const wb = writeBatch(db);

  for (const match of matchings) {
    if (!match.id) {
      match.id = doc(collection(db, COLLECTION_NAME)).id;
    }
    const docRef = doc(db, COLLECTION_NAME, match.id);
    wb.set(docRef, match);
  }

  await wb.commit();
  localCache.invalidatePrefix(`${COLLECTION_NAME}_${organizationId}`);
}

export async function deleteClassMatching(id: string): Promise<void> {
  await deleteDoc(doc(db, COLLECTION_NAME, id));
  localCache.invalidatePrefix(`${COLLECTION_NAME}_`);
}
