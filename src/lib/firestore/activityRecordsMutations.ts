import {
  collection, doc, getDoc, addDoc, updateDoc, deleteDoc,
  serverTimestamp, writeBatch, runTransaction,
  type DocumentReference, type DocumentData,
} from 'firebase/firestore';
import { db } from '../firebase';
import type { ActivityRecordFormData } from '../../types/activityRecord';
import { ActivityRecordFormDataSchema } from '../../types/activityRecord';
import { localCache } from '../localCache';
import { replaceByKeyPairsBatch, chunkUnits } from './batchReplace';
import { removeIdEverywhere, dropMonths } from '../monthCache';
import { COL } from './activityRecordsShared';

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
  localCache.invalidatePrefix('activityRecords_');
  return ref.id;
}

/**
 * 동시 편집 충돌. 다른 사용자가 먼저 수정해 서버 updatedAt 이 기대값과 달라졌을 때 던진다.
 * 호출 측은 이를 잡아 사용자에게 알리고 최신본으로 갱신해야 한다(무음 덮어쓰기 금지).
 */
export class ActivityRecordConflictError extends Error {
  constructor(public readonly serverUpdatedAt: string) {
    super('ACTIVITY_RECORD_CONFLICT');
    this.name = 'ActivityRecordConflictError';
  }
}

/** Firestore Timestamp / 문자열 / Date 를 ISO 문자열로 정규화(읽기 스키마와 동일 규칙). */
function toIsoOrEmpty(v: unknown): string {
  if (!v) return '';
  if (typeof v === 'string') return v;
  if (typeof (v as { toDate?: unknown }).toDate === 'function') return (v as { toDate(): Date }).toDate().toISOString();
  if (v instanceof Date) return v.toISOString();
  return '';
}

/**
 * 활동기록 수정.
 *
 * `expectedUpdatedAt` 를 넘기고 **온라인**이면, 트랜잭션으로 서버 문서를 재읽기해 updatedAt 이
 * 기대값과 같을 때만 수정한다(낙관적 동시성). 다르면 {@link ActivityRecordConflictError} 를 던져
 * 다른 사용자의 변경을 무음으로 덮어쓰지 않는다. 성공 시 새 updatedAt(ISO)을 반환한다
 * (같은 사용자의 연속 편집에서 false-conflict 방지용 토큰 갱신).
 *
 * `expectedUpdatedAt` 가 없거나 **오프라인**이면 기존 동작(단순 updateDoc, 네이티브 큐)으로 폴백한다.
 * 트랜잭션은 오프라인에서 동작하지 않으므로 오프라인 우선 원칙을 유지하기 위함이다.
 */
export async function updateActivityRecord(
  id: string, data: Partial<ActivityRecordFormData>, expectedUpdatedAt?: string
): Promise<string | void> {
  const parsedData = ActivityRecordFormDataSchema.partial().parse(data);
  const online = typeof navigator === 'undefined' || navigator.onLine;

  if (expectedUpdatedAt === undefined || !online) {
    await updateDoc(doc(db, COL, id), { ...parsedData, updatedAt: serverTimestamp() });
    localCache.invalidatePrefix('activityRecords_');
    return;
  }

  const ref = doc(db, COL, id);
  await runTransaction(db, async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists()) {
      throw new Error('수정하려는 기록을 찾을 수 없습니다. 새로고침 후 다시 시도해 주세요.');
    }
    const serverUpdatedAt = toIsoOrEmpty(snap.data()?.updatedAt);
    // 서버에 updatedAt 이 있고 기대값과 다르면 충돌 (값이 없는 구버전 문서는 검증 생략)
    if (serverUpdatedAt && serverUpdatedAt !== expectedUpdatedAt) {
      throw new ActivityRecordConflictError(serverUpdatedAt);
    }
    tx.update(ref, { ...parsedData, updatedAt: serverTimestamp() });
  });

  localCache.invalidatePrefix('activityRecords_');
  // 저장 성공 후 갱신된 updatedAt 토큰 반환 (연속 편집 false-conflict 방지)
  const after = await getDoc(ref);
  return toIsoOrEmpty(after.data()?.updatedAt);
}

export async function deleteActivityRecord(id: string): Promise<void> {
  await deleteDoc(doc(db, COL, id));
  // 월 델타 캐시에서도 제거 — 안 하면 다음 syncMonth 의 개수 대조가 어긋나
  // 월 전체 재페치(수천 read)로 회귀한다. localCache 무효화(→하이브리드 리스너의
  // 재동기화 트리거)보다 먼저 수행해야 재동기화가 갱신된 캐시를 읽는다.
  await removeIdEverywhere(COL, id);
  localCache.invalidatePrefix('activityRecords_');
}

/** {@link applyActivityRecordChangesBatch} 의 한 묶음 — 같은 배치로 커밋된다(보통 이용자 한 명의 그날 일정). */
export interface ActivityRecordChangeUnit {
  deletes: string[];
  updates: { id: string; data: Partial<ActivityRecordFormData> }[];
  creates: ActivityRecordFormData[];
}

/**
 * 여러 활동기록의 삭제·수정·생성을 **묶음 단위로 원자적으로** 커밋한다. 생성된 문서 ID 를 묶음 순서대로 돌려준다.
 *
 * 일정 삽입(useActivityRecordManager.handleCommonProgramSubmit)이 예전에는 delete/update/add 를 각각
 * 따로 보내(Promise.all) 하나만 실패해도 나머지는 이미 반영됐다 — 화면에는 "실패"만 뜨고, 다시 제출하면
 * 삽입 블록이 중복으로 생겼다(2026-11 P2 테스트 보강에서 발견). 이제 한 묶음은 한 배치로 커밋되고,
 * 묶음 합계가 배치 한도 안이면(반 하나의 하루 일정은 보통 그렇다) 전체가 한 번에 반영되거나 하나도
 * 반영되지 않는다. 한도를 넘으면 묶음 경계에서만 나뉜다(chunkUnits).
 *
 * 정규화(Zod parse — 필드별 .catch 폴백)는 쓰기 전에 전부 끝낸다.
 * 수정은 낙관적 동시성 검사를 하지 않는다(updateActivityRecord 의 expectedUpdatedAt 없는 경로와 같다).
 */
export async function applyActivityRecordChangesBatch(
  orgId: string, uid: string, units: ActivityRecordChangeUnit[],
): Promise<string[][]> {
  type Op = { type: 'delete' | 'update' | 'set'; ref: DocumentReference; data?: DocumentData };
  const updateSchema = ActivityRecordFormDataSchema.partial();
  const createdIds: string[][] = [];
  const opUnits: Op[][] = units.map(u => {
    const ops: Op[] = [];
    for (const id of u.deletes) ops.push({ type: 'delete', ref: doc(db, COL, id) });
    for (const { id, data } of u.updates) {
      ops.push({ type: 'update', ref: doc(db, COL, id), data: { ...updateSchema.parse(data), updatedAt: serverTimestamp() } });
    }
    const ids: string[] = [];
    for (const data of u.creates) {
      const ref = doc(collection(db, COL));
      ids.push(ref.id);
      ops.push({
        type: 'set', ref,
        data: { ...ActivityRecordFormDataSchema.parse(data), orgId, createdBy: uid, createdAt: serverTimestamp(), updatedAt: serverTimestamp() },
      });
    }
    createdIds.push(ids);
    return ops;
  });

  const committedDeleteIds: string[] = [];
  try {
    for (const chunk of chunkUnits(opUnits)) {
      const batch = writeBatch(db);
      for (const op of chunk) {
        if (op.type === 'delete') batch.delete(op.ref);
        else if (op.type === 'update') batch.update(op.ref, op.data as DocumentData);
        else batch.set(op.ref, op.data as DocumentData);
      }
      await batch.commit();
      for (const op of chunk) if (op.type === 'delete') committedDeleteIds.push(op.ref.id);
    }
  } finally {
    // 커밋된 삭제분은 월 델타 캐시에서도 지운다(deleteActivityRecord 와 같은 이유 — 개수 대조 어긋남 방지).
    // 실패해도 앞 배치는 반영됐을 수 있으므로 finally 에서. 캐시 정리 실패는 원래 결과·오류를 가리지 않는다.
    await Promise.all(committedDeleteIds.map(id => removeIdEverywhere(COL, id).catch(() => undefined)));
    localCache.invalidatePrefix('activityRecords_');
  }
  return createdIds;
}

/** 관리자가 직원 등록 기록을 확인 완료 처리 (pending_review → completed) */
export async function confirmActivityRecord(id: string): Promise<void> {
  await updateDoc(doc(db, COL, id), {
    status: 'completed',
    updatedAt: serverTimestamp(),
  });
  localCache.invalidatePrefix('activityRecords_');
}

/** 관리자가 직원 등록 기록의 확인을 취소 처리 (completed → pending_review) */
export async function unconfirmActivityRecord(id: string): Promise<void> {
  await updateDoc(doc(db, COL, id), {
    status: 'pending_review',
    updatedAt: serverTimestamp(),
  });
  localCache.invalidatePrefix('activityRecords_');
}

/**
 * 지정한 활동기록 ID 목록의 programCategory를 일괄 변경하는 배치 함수.
 * 변경 대상 기록은 호출 측에서 (반 구성원 + 활동 시간대 겹침)으로 미리 선별한다.
 * 기존 기록만 수정하며, 새로 생성하지 않는다.
 * @param timeOverride 지정 시 활동 시간(startTime/endTime)도 동일 값으로 일괄 변경. 'HH:mm'
 * @returns 업데이트된 기록 수
 */
export async function batchUpdateProgramByRecordIds(
  recordIds: string[],
  newProgram: string,
  timeOverride?: { startTime: string; endTime: string }
): Promise<number> {
  if (!recordIds || recordIds.length === 0) return 0;

  // 450개씩 배치 처리
  const CHUNK_SIZE = 450;
  for (let i = 0; i < recordIds.length; i += CHUNK_SIZE) {
    const chunk = recordIds.slice(i, i + CHUNK_SIZE);
    const batch = writeBatch(db);
    chunk.forEach(id => {
      batch.update(doc(db, COL, id), {
        programCategory: newProgram,
        ...(timeOverride
          ? { startTime: timeOverride.startTime, endTime: timeOverride.endTime }
          : {}),
        updatedAt: serverTimestamp(),
      });
    });
    await batch.commit();
  }

  return recordIds.length;
}

/**
 * 과거 실제 활동기록을 엑셀로 일괄 업로드(덮어쓰기)하는 배치 함수.
 *
 * 멱등성: 업로드에 포함된 (날짜 + 이용자) 조합의 **기존 기록을 모두 삭제한 뒤** 새로 삽입한다.
 * 즉 어떤 이용자의 특정 날짜 기록을 다시 올리면 그 날짜의 기존 기록(다른 시간대 포함)은 교체된다.
 * 1~5월 과거 데이터 이관 용도이며, 재업로드 시 중복이 쌓이지 않도록 하기 위함이다.
 *
 * `uploadExcelActivityPlansBatch`(activityPlans.ts)와 동일한 패턴을 따른다.
 * @returns 삽입된 기록 수
 */
export async function uploadActivityRecordsBatch(
  orgId: string,
  uid: string,
  records: ActivityRecordFormData[]
): Promise<number> {
  const affectedMonths = [...new Set(records.map(r => (r.date || '').slice(0, 7)).filter(m => m.length === 7))];

  // (날짜 + 이용자) 조합이 같은 기존 기록을 삭제하고 새로 삽입 — 공통 배치 헬퍼로 위임
  try {
    await replaceByKeyPairsBatch(COL, orgId, records, {
      keyFields: ['date', 'beneficiaryId'],
      keyOf: r => (r.date && r.beneficiaryId) ? [r.date, r.beneficiaryId] : null,
      buildDoc: r => {
        const parsedData = ActivityRecordFormDataSchema.parse(r);
        return {
          ...parsedData,
          orgId,
          // yearMonth: 목록형 뷰(getActivityRecordsPaginated)의 쿼리 키로도 사용된다
          yearMonth: parsedData.date ? parsedData.date.substring(0, 7) : '',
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
    localCache.invalidatePrefix('activityRecords_');
    throw error;
  }

  // 대량 교체이므로 영향받은 월의 델타 캐시는 통째로 폐기 (다음 진입 시 전체 페치 1회)
  // — uploadExcelActivityPlansBatch(activityPlans.ts)와 동일 패턴
  await dropMonths(COL, orgId, affectedMonths);
  // 메모리 TTL 캐시도 함께 무효화 — 60초 stale 방지 + 하이브리드 리스너의 재동기화 트리거
  // (이 호출이 없으면 교체-삭제된 옛 기록이 주기 재대조까지 화면에 남는다). dropMonths 이후에
  // 호출해야 무효화 구독으로 깨어난 재동기화가 폐기된 캐시를 읽고 전체 페치로 수렴한다.
  localCache.invalidatePrefix('activityRecords_');

  return records.length;
}
