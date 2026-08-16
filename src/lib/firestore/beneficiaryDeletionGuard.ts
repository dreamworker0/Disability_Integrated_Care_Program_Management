/**
 * 이용자 하드 삭제 가드 — 고아 참조를 만들지 않고 지우게 한다.
 *
 * ## 왜 저장 계층에 두나
 *
 * 화면마다 검사를 흩뿌리면 일괄 업로드·다른 삭제 경로가 반드시 우회한다. `deleteBeneficiary`
 * **자신이** 이 가드를 부르므로 호출부가 빠뜨릴 수 없다. 새 삭제 화면을 만들어도 자동으로 보호된다.
 *
 * ## 실패 방향은 fail-closed
 *
 * 확인에 실패했을 때(네트워크 끊김, 권한 부족, 쿼리 오류) **막는 쪽**으로 실패한다.
 * 비용이 비대칭이기 때문이다 — 잘못 허용하면 되돌릴 수 없는 영구 고아가 남고, 잘못 막으면
 * 사용자가 잠시 후 다시 누르면 된다. (같은 코드베이스라도 *저장* 은 반대다. 현장에서 기록을
 * 잃는 쪽이 더 비싸므로 fail-open 이어야 한다.)
 *
 * ## 순서는 "되돌릴 수 있는 실패" 쪽으로
 *
 * 참조를 먼저 정리하고 부모를 나중에 지운다. 반대로 하면 중간에 실패했을 때 부모가 사라진
 * 고아가 남지만, 이 순서면 부모가 남아 있어 다시 시도하거나 화면에서 재배정하면 된다.
 *
 * ## 무엇을 막고 무엇을 지우는지는 여기서 정하지 않는다
 *
 * 판단 기준은 `beneficiaryReferences.ts` 한 곳에만 있다. 이 파일은 그 정책을 실행만 한다.
 * 새 컬렉션이 이용자를 참조하기 시작하면 그 목록에 줄을 추가하는 것만으로 여기가 함께 커버된다.
 */
import {
  arrayRemove,
  collection,
  getCountFromServer,
  getDocs,
  query,
  where,
  writeBatch,
  type QueryDocumentSnapshot,
} from 'firebase/firestore';
import { db } from '../firebase';
import {
  BENEFICIARY_REFERENCES,
  blockingReferences,
  cascadeReferences,
  extractReferencedIds,
  unlinkReferences,
  type BeneficiaryReference,
} from './beneficiaryReferences';
import { localCache } from '../localCache';
import { logger } from '../logger';

/** Firestore 배치 한도(500)보다 넉넉히 낮게 — 부모 삭제분을 남겨 둔다. */
const BATCH_CHUNK = 400;

export type DeletionFailureReason =
  /** 보존 대상 참조가 남아 있어 삭제하면 안 된다 */
  | 'blocked'
  /** 검사 자체를 못 했다 — 확인 못 한 삭제는 허용하지 않는다 */
  | 'check-failed'
  /** 참조 정리에 실패했다. 부모는 그대로 살아 있으므로 재시도할 수 있다 */
  | 'cleanup-failed';

export interface BlockingCount {
  /** 사람이 읽는 참조 이름 (예: '활동기록') */
  label: string;
  count: number;
}

export class BeneficiaryDeletionError extends Error {
  constructor(
    readonly reason: DeletionFailureReason,
    message: string,
    readonly blocking: BlockingCount[] = [],
    readonly detail?: unknown,
  ) {
    super(message);
    this.name = 'BeneficiaryDeletionError';
  }
}

/**
 * 차단 사유를 사용자에게 보여줄 한 문장으로 만든다.
 *
 * 순수 함수로 뺀 이유: 문구는 자주 손대는데 Firestore 를 띄우지 않고 테스트하고 싶고,
 * "무엇이 몇 건 남아서 막혔는지" 를 안 알려주는 차단 메시지는 사용자가 손쓸 방법이 없다.
 */
export function formatBlockingMessage(blocking: BlockingCount[], beneficiaryName?: string): string {
  const who = beneficiaryName ? `'${beneficiaryName}' 이용자` : '이 이용자';
  const detail = blocking.map(b => `${b.label} ${b.count.toLocaleString()}건`).join(', ');
  return (
    `${who}는 ${detail}이(가) 남아 있어 삭제할 수 없습니다. ` +
    '활동기록·활동계획은 정산과 사업 보고의 증빙이라 보존해야 합니다. ' +
    '삭제 대신 추가정보에서 종결일자를 입력하거나 비활성으로 전환해 주세요.'
  );
}

/** 참조 한 줄에 걸리는 문서 수를 센다. 본문을 읽지 않는 집계 쿼리다. */
async function countReference(
  reference: BeneficiaryReference,
  orgId: string,
  beneficiaryId: string,
): Promise<number> {
  const q = query(
    collection(db, reference.collection),
    where(reference.orgField, '==', orgId),
    where(reference.field, '==', beneficiaryId),
  );
  const snap = await getCountFromServer(q);
  return snap.data().count;
}

/**
 * 보존 대상(policy: block) 참조가 몇 건 남아 있는지 조사한다.
 *
 * 하나라도 세지 못하면 **전체를 실패로 처리한다**. "3개 중 2개만 확인했는데 0건이더라" 는
 * 삭제해도 된다는 근거가 못 된다 — 못 본 하나에 1,000건이 있을 수 있다.
 */
export async function findBlockingReferences(orgId: string, beneficiaryId: string): Promise<BlockingCount[]> {
  const references = blockingReferences();
  const counts: BlockingCount[] = [];

  for (const reference of references) {
    let count: number;
    try {
      count = await countReference(reference, orgId, beneficiaryId);
    } catch (error) {
      logger.error(`[deletion-guard] ${reference.collection}.${reference.field} 집계 실패`, error);
      throw new BeneficiaryDeletionError(
        'check-failed',
        `삭제 전 확인에 실패했습니다(${reference.label}). 네트워크 상태를 확인하고 잠시 후 다시 시도해 주세요.`,
        [],
        error,
      );
    }
    if (count > 0) counts.push({ label: reference.label, count });
  }

  return counts;
}

/**
 * 삭제해도 되는지 확인하고, 안 되면 던진다.
 *
 * 이 함수가 조용히 통과하는 경우는 "확인했고 보존 대상이 없다" 뿐이다.
 * 확인하지 못한 경우는 통과가 아니라 예외다.
 */
export async function assertBeneficiaryDeletable(
  orgId: string,
  beneficiaryId: string,
  beneficiaryName?: string,
): Promise<void> {
  const blocking = await findBlockingReferences(orgId, beneficiaryId);
  if (blocking.length === 0) return;

  throw new BeneficiaryDeletionError('blocked', formatBlockingMessage(blocking, beneficiaryName), blocking);
}

export interface ReferenceCleanupSummary {
  /** 참조 label → 삭제한 문서 수 */
  deleted: Record<string, number>;
  /** 참조 label → 참조만 떼어낸 문서 수 */
  unlinked: Record<string, number>;
}

/** 배치를 한도 이하로 쪼개 커밋한다. */
async function commitInChunks(
  operations: ((batch: ReturnType<typeof writeBatch>) => void)[],
): Promise<void> {
  for (let i = 0; i < operations.length; i += BATCH_CHUNK) {
    const batch = writeBatch(db);
    for (const apply of operations.slice(i, i + BATCH_CHUNK)) apply(batch);
    await batch.commit();
  }
}

/**
 * 부모를 지우기 **전에** 자식 참조를 정리한다.
 *
 * - cascade: 부모 없이 의미가 없는 문서를 지운다 (반별 매칭, 월별 활동정보)
 * - unlink : 문서는 두고 배열에서 ID 만 뺀다 (반 편성)
 *
 * 실패하면 던진다. 부모는 아직 살아 있으므로 재시도가 안전하다.
 *
 * 주의: `classMatchings` 삭제는 firestore.rules 상 `beneficiaries` 가 아니라 **classMatching
 * 메뉴 쓰기 권한**을 요구한다. 기관 관리자는 두 권한을 모두 갖지만, 이용자 관리 권한만 위임받은
 * 직원은 여기서 permission-denied 를 받는다. 그 경우에도 fail-closed 로 멈추는 것이 맞다 —
 * 권한이 없는 사람이 반 배정을 정리하지 못한 채 이용자만 지우면 정확히 이 고아 문제가 생긴다.
 */
export async function clearBeneficiaryReferences(
  orgId: string,
  beneficiaryId: string,
): Promise<ReferenceCleanupSummary> {
  const summary: ReferenceCleanupSummary = { deleted: {}, unlinked: {} };
  const operations: ((batch: ReturnType<typeof writeBatch>) => void)[] = [];

  try {
    for (const reference of cascadeReferences()) {
      const snap = await getDocs(
        query(
          collection(db, reference.collection),
          where(reference.orgField, '==', orgId),
          where(reference.field, '==', beneficiaryId),
        ),
      );
      for (const found of snap.docs) {
        operations.push(batch => batch.delete(found.ref));
      }
      summary.deleted[reference.label] = (summary.deleted[reference.label] ?? 0) + snap.size;
    }

    for (const reference of unlinkReferences()) {
      // array-contains 는 다른 필터와 함께 쓰면 복합 인덱스를 요구한다. 기관 단위로만 조회하고
      // 배열 확인은 메모리에서 한다 — 인덱스 배포가 코드보다 늦으면 가드 전체가 fail-closed 로
      // 잠겨 삭제가 막히므로, 배포 순서에 의존하지 않는 쪽을 택했다.
      const snap = await getDocs(
        query(collection(db, reference.collection), where(reference.orgField, '==', orgId)),
      );
      const hits = snap.docs.filter((found: QueryDocumentSnapshot) =>
        extractReferencedIds(reference, found.data() as Record<string, unknown>).includes(beneficiaryId),
      );
      for (const found of hits) {
        operations.push(batch => batch.update(found.ref, { [reference.field]: arrayRemove(beneficiaryId) }));
      }
      summary.unlinked[reference.label] = (summary.unlinked[reference.label] ?? 0) + hits.length;
    }

    await commitInChunks(operations);
  } catch (error) {
    logger.error('[deletion-guard] 참조 정리 실패', error);
    throw new BeneficiaryDeletionError(
      'cleanup-failed',
      '이용자와 연결된 자료를 정리하지 못해 삭제를 중단했습니다. ' +
        '이용자는 그대로 남아 있으니 권한과 네트워크를 확인한 뒤 다시 시도해 주세요.',
      [],
      error,
    );
  }

  return summary;
}

/**
 * 이용자와 얽힌 컬렉션들의 로컬 캐시를 모두 무효화한다.
 *
 * 참조를 지워도 캐시가 살아 있으면 화면에는 유령이 그대로 남는다 — 반별 매칭 캐시는 TTL 이
 * 60초라, 삭제 직후 새로고침해도 지워진 배정이 다시 그려졌다. 캐시 키가
 * `{컬렉션}_{orgId}...` 규칙이므로 참조 목록에서 그대로 유도한다.
 */
export function invalidateBeneficiaryReferenceCaches(orgId: string): void {
  const collections = new Set(BENEFICIARY_REFERENCES.map(r => r.collection));
  for (const name of collections) {
    localCache.invalidatePrefix(`${name}_${orgId}`);
    // 기관 접미사 없이 저장된 레거시 키까지 확실히 털어낸다.
    localCache.invalidatePrefix(`${name}_`);
  }
}
