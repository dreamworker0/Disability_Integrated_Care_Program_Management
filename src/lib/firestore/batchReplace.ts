import {
  collection, doc, getDocs, query, where, writeBatch,
  type DocumentReference, type DocumentData,
} from 'firebase/firestore';
import { db } from '../firebase';

/**
 * "2개 필드 조합이 같은 기존 문서를 삭제하고 새 문서로 교체"하는 공통 배치 로직.
 *
 * `uploadActivityRecordsBatch`(activityRecords.ts)와 `uploadExcelActivityPlansBatch`(activityPlans.ts)가
 * 각각 복제하던 "키 수집 → 기존 문서 조회 → 삭제+삽입 작업 구성 → 450개 청크 커밋" 스켈레톤을 한 곳으로 모은다.
 * 컬렉션별로 다른 부분(키 필드/페이로드/필터)만 콜백으로 주입한다. 커밋 후 캐시 처리·반환값은 호출측에 남긴다.
 *
 * @param col 컬렉션명
 * @param orgId 조직 ID — where('orgId','==',orgId) 로 격리
 * @param items 업로드할 원본 아이템들 (삽입 순서 보존)
 * @param opts.keyFields 교체 판정에 쓸 두 필드명 (예: ['date','beneficiaryId'])
 * @param opts.keyOf   아이템에서 [f1값, f2값] 을 뽑는다. null 이면 교체키 수집에서 제외(해당 조합의 기존 문서는 유지)
 * @param opts.buildDoc set 할 문서 페이로드를 만든다. null 이면 그 아이템 저장 생략
 */
export async function replaceByKeyPairsBatch<T>(
  col: string,
  orgId: string,
  items: T[],
  opts: {
    keyFields: [string, string];
    keyOf: (item: T) => [string, string] | null;
    buildDoc: (item: T) => DocumentData | null;
  },
): Promise<void> {
  const [field1, field2] = opts.keyFields;

  // 1. 교체 대상 키(2필드 조합) 수집 — 중복 제거
  const uniquePairs = new Map<string, [string, string]>();
  for (const item of items) {
    const key = opts.keyOf(item);
    if (key) uniquePairs.set(`${key[0]}\u0000${key[1]}`, key);
  }

  // 2. 기존 문서 조회 (조합별) — 서로 독립인 쿼리이므로 병렬 실행한다.
  //    대형 업로드에서 조합 수만큼 직렬 왕복하면 수십 초가 걸리므로, 연결 폭주를 피할
  //    수준(20개)씩 청크로 나눠 Promise.all 한다. (순서는 Promise.all이 보존 → 결과 동일)
  const docsToDelete: { ref: DocumentReference; key: string }[] = [];
  const pairs = [...uniquePairs.entries()];
  const LOOKUP_CHUNK = 20;
  for (let i = 0; i < pairs.length; i += LOOKUP_CHUNK) {
    const snaps = await Promise.all(
      pairs.slice(i, i + LOOKUP_CHUNK).map(([key, [v1, v2]]) => getDocs(query(
        collection(db, col),
        where('orgId', '==', orgId),
        where(field1, '==', v1),
        where(field2, '==', v2),
      )).then(snap => ({ key, snap })))
    );
    snaps.forEach(({ key, snap }) => snap.docs.forEach(d => docsToDelete.push({ ref: d.ref, key })));
  }

  // 3. (f1, f2) 키 단위로 "기존 문서 삭제 + 새 문서 생성"을 한 묶음(unit)으로 만든다.
  //    한 단위는 같은 배치로 커밋해, 배치가 나뉘어 중간에 실패해도 그 키는 옛 문서가 남거나
  //    새 문서로 바뀔 뿐 **비지 않게** 한다. 예전에는 삭제를 전부 앞에 몰아 450건씩 잘라,
  //    삭제+삽입 합계가 450건을 넘는 업로드에서 뒤 배치가 실패하면 삭제만 반영돼 기록이
  //    사라졌다(2026-11 감사 P0-3). upsertCommonSlotActivityPlansBatch(activityPlans.ts)와 같은 방식.
  const units = new Map<string, BatchOp[]>();
  const unitOf = (key: string) => {
    let unit = units.get(key);
    if (!unit) { unit = []; units.set(key, unit); }
    return unit;
  };
  const pairKey = (v1: string, v2: string) => `${v1}\u0000${v2}`;
  docsToDelete.forEach(({ ref, key }) => unitOf(key).push({ type: 'delete', ref }));
  let standalone = 0;
  for (const item of items) {
    const data = opts.buildDoc(item);
    if (!data) continue;
    const key = opts.keyOf(item);
    // 교체키가 없는 아이템은 지울 기존 문서가 없으므로 혼자 한 단위다
    const unitKey = key ? pairKey(key[0], key[1]) : `\u0001${standalone++}`;
    unitOf(unitKey).push({ type: 'set', ref: doc(collection(db, col)), data });
  }

  // 4. 단위를 쪼개지 않고 450건 이하 배치로 묶어 순차 커밋
  for (const chunk of chunkUnits([...units.values()])) {
    const batch = writeBatch(db);
    chunk.forEach(op => {
      if (op.type === 'delete') batch.delete(op.ref);
      else batch.set(op.ref, op.data as DocumentData);
    });
    await batch.commit();
  }
}

export type BatchOp = { type: 'delete' | 'set'; ref: DocumentReference; data?: DocumentData };

/** Firestore 배치 한도(500)에 안전 마진을 둔 크기 */
export const BATCH_CHUNK_SIZE = 450;

/**
 * 작업 묶음(unit)들을 **단위를 쪼개지 않고** 배치 크기 이하로 나눈다.
 *
 * 한 단위가 혼자서 배치 크기를 넘으면 어쩔 수 없이 나누되, 쓰기(set)를 삭제보다 먼저 둔다 —
 * 중간 실패 시 "옛 문서 + 새 문서가 잠시 겹침"이 되어 재업로드로 정리되며, "둘 다 없음"이 되지 않는다.
 * (삭제 대상은 조회된 기존 문서, 쓰기는 새 ID 라 순서를 바꿔도 서로 지우지 않는다.)
 */
export function chunkUnits<T extends { type: 'delete' | 'set' | 'update' }>(
  units: T[][],
  size: number = BATCH_CHUNK_SIZE,
): T[][] {
  const chunks: T[][] = [];
  let current: T[] = [];
  const flush = () => { if (current.length > 0) { chunks.push(current); current = []; } };
  for (const unit of units) {
    if (unit.length > size) {
      flush();
      // 쓰기(set·update)를 먼저, 삭제를 마지막에 — 중간 실패 시 "둘 다 없음"이 되지 않게
      const ordered = [...unit.filter(op => op.type !== 'delete'), ...unit.filter(op => op.type === 'delete')];
      for (let i = 0; i < ordered.length; i += size) chunks.push(ordered.slice(i, i + size));
      continue;
    }
    if (current.length + unit.length > size) flush();
    current.push(...unit);
  }
  flush();
  return chunks;
}
