import { collection, doc, getDocs, query, where, deleteDoc, runTransaction, serverTimestamp } from 'firebase/firestore';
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

/**
 * "아직 서버에 없는데 내용도 없는" 매칭인지 — 저장할 가치가 없는 껍데기다.
 *
 * 반별 매칭 화면(useClassMatchingManager.fetchData)은 그달 활성 이용자 **전원**에게
 * 화면 표시용 임시 매칭(temp- ID, group='')을 만들어 둔다. 미배정 영역을 그리기 위한
 * 편의 장치인데, 예전에는 [저장] 시 이 임시 항목까지 전부 문서로 기록돼 매달
 * 이용자 수만큼 빈 문서가 쌓였다(트랜잭션 크기도 함께 커졌다).
 *
 * **이미 존재하는 문서는 비어도 저장한다** — 사용자가 방금 반에서 빼낸 경우이고,
 * 그 변경을 기록하지 않으면 미배정 처리가 반영되지 않는다. 새로 만들어진(temp-)
 * 항목만 걸러 낸다.
 */
export function isEmptyNewMatching(match: ClassMatching): boolean {
  const isNew = !match.id || match.id.startsWith('temp-');
  if (!isNew) return false;
  return !match.group
    && !match.staffId
    && !(match.staffIds && match.staffIds.length > 0)
    && !match.staffNameOverride?.trim()
    && !match.reasonForReducedHours?.trim();
}

/**
 * 값이 undefined 인 키를 뺀 저장용 객체. Firestore 는 undefined 값을 거부하는데(ignoreUndefinedProperties
 * 미설정), ClassMatchingSchema 의 선택 필드는 `.optional().catch(undefined)` 라 저장된 값이 오염돼 있으면
 * 키는 남고 값만 undefined 가 된다 — 그 매칭을 그대로 다시 저장하면(퇴사자 인수인계 등) 배치 전체가
 * 실패했다(2026-10-14 테스트 확충 중 발견).
 */
function withoutUndefined(obj: object): Record<string, unknown> {
  return Object.fromEntries(Object.entries(obj).filter(([, value]) => value !== undefined));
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
    // organizationId 는 페이로드 신뢰 대신 함수 인자(신뢰된 값)로 강제 — 교차 기관 오염 방지(rules 방어와 이중화)
    wb.set(docRef, withoutUndefined({ ...match, organizationId }));
  }

  await wb.commit();
  localCache.invalidatePrefix(`${COLLECTION_NAME}_${organizationId}`);
}

export async function saveClassMatchingsAndGroups(
  organizationId: string,
  matchings: ClassMatching[],
  deletedMatchingIds: string[],
  groups: string[],
  groupHistory: { yearMonth: string; groups: string[] }[]
): Promise<void> {
  const orgRef = doc(db, 'organizations', organizationId);

  await runTransaction(db, async (transaction) => {
    // 1. 반 정보 업데이트 (organizations 문서)
    transaction.update(orgRef, {
      beneficiaryGroups: groups,
      groupHistory: groupHistory,
      updatedAt: serverTimestamp(),
    });

    // 2. 삭제 대상 매칭 제거
    for (const delId of deletedMatchingIds) {
      const docRef = doc(db, COLLECTION_NAME, delId);
      transaction.delete(docRef);
    }

    // 3. 신규 및 수정 매칭 저장 (내용 없는 신규 항목은 문서를 만들지 않는다)
    for (const match of matchings) {
      if (isEmptyNewMatching(match)) continue;
      let matchId = match.id;
      if (!matchId || matchId.startsWith('temp-')) {
        matchId = doc(collection(db, COLLECTION_NAME)).id;
      }
      const docRef = doc(db, COLLECTION_NAME, matchId);
      // organizationId 는 함수 인자(신뢰된 값)로 강제 — 교차 기관 오염 방지
      const toSave = withoutUndefined({ ...match, id: matchId, organizationId });
      transaction.set(docRef, toSave);
    }
  });

  localCache.invalidatePrefix(`${COLLECTION_NAME}_${organizationId}`);
  // 이 트랜잭션은 organizations 문서(beneficiaryGroups·groupHistory)도 함께 바꾼다.
  // 다만 getOrganization 은 localCache 를 쓰지 않으므로 여기서 무효화할 캐시가 없다.
  // 나중에 기관 문서에 캐시를 붙인다면 그 키를 여기서 함께 비워야 한다
  // (예전에는 `organizations_${organizationId}` 를 비우는 줄이 있었지만, 그런 키로
  //  읽는 곳이 없어 아무 일도 하지 않는 죽은 호출이었다).
}

export async function deleteClassMatching(id: string): Promise<void> {
  await deleteDoc(doc(db, COLLECTION_NAME, id));
  localCache.invalidatePrefix(`${COLLECTION_NAME}_`);
}
