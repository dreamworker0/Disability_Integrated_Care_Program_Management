/**
 * 고아 참조 스캔 — 진단·정리가 **같은 눈**으로 보게 하는 공용 모듈.
 *
 * ## 왜 공용인가
 *
 * 참조 목록을 한 곳에 뒀어도 스캔을 각자 구현하면 결국 갈라진다. "진단은 찾는데 정리는 못
 * 찾는" 상태는 "가드는 막았는데 정리는 못 찾는" 것과 똑같이 위험하다 — 운영자는 진단 결과를
 * 믿고 정리했다고 생각하는데 실제로는 남아 있다. 스캔도 한 곳에 둔다.
 *
 * ## 두 층으로 나눈 이유
 *
 * - `scanOrphanReferences` — Firestore 를 읽는다. 운영 데이터가 필요해 테스트가 어렵다.
 * - `planOrphanCleanup`   — 순수 함수. "무엇을 지우고 무엇을 건드리지 않을지" 의 판단이
 *   전부 여기 있으므로, Firestore 없이 단위 테스트로 못 박을 수 있다.
 *   (scripts/lib/adminApp.ts 의 projectMismatchReason 과 같은 분리다)
 */
import type { Firestore, Query } from 'firebase-admin/firestore';
import {
  BENEFICIARY_REFERENCES,
  BENEFICIARY_SUBCOLLECTIONS,
  extractDenormalizedName,
  extractReferencedIds,
  type BeneficiaryReference,
} from '../../src/lib/firestore/beneficiaryReferences';

/** 사라진 이용자를 가리키는 문서 하나. */
export interface OrphanHit {
    reference: BeneficiaryReference;
    docId: string;
    path: string;
    /** 참조하는 문서 자신의 기관 ID */
    orgId: string;
    beneficiaryId: string;
    /** 백업용 원본 데이터. includeDocumentData=false 로 스캔하면 선택한 필드만 들어 있다. */
    data: Record<string, unknown>;
}

/** 부모가 사라진 서브컬렉션 문서. */
export interface OrphanSubDoc {
    subcollection: string;
    path: string;
    parentId: string;
    data: Record<string, unknown>;
}

export interface ReferenceScanStat {
    reference: BeneficiaryReference;
    scanned: number;
    orphanDocs: number;
    /** 부모는 살아있는데 기관이 다른 문서 수 — 고아가 아니라 기관 격리 위반이다 */
    crossOrgDocs: number;
}

/**
 * 문서는 살아 있는데 **앱의 이용자 목록에는 안 잡히는** 이용자.
 * 화면에서는 삭제된 것과 똑같이 보이지만(이름 자리에 문서 ID), 고아가 아니라서
 * 참조 검사로는 절대 안 걸린다.
 */
export interface InvisibleBeneficiary {
    id: string;
    orgId: string;
    /** 왜 목록에서 빠지는지 */
    reason: string;
}

export interface OrphanScan {
    aliveCount: number;
    stats: ReferenceScanStat[];
    hits: OrphanHit[];
    subcollectionLeftovers: OrphanSubDoc[];
    /** 고아 ID → 비정규화 이름으로 복원한 값과 그 출처 */
    recoveredNames: Map<string, { name: string; from: string }>;
    /** 살아 있지만 앱이 못 보는 이용자 — 이름 대신 ID 가 뜨는 또 다른 원인 */
    invisibleToApp: InvisibleBeneficiary[];
}

export interface ScanOptions {
    /** 특정 기관만 훑는다. 생략하면 전 기관. */
    orgId?: string;
    /**
     * 문서 본문 전체를 가져올지. 정리 스크립트는 백업을 남겨야 하므로 true,
     * 진단은 개인정보를 최소로 읽기 위해 false(필요한 필드만 select).
     */
    includeDocumentData?: boolean;
}

/**
 * 살아있는 이용자 ID → 그 이용자의 기관 ID.
 *
 * 기관 필터와 **무관하게 전수 조회**한다. 부분 집합으로 판정하면 다른 기관의 살아있는
 * 이용자를 가리키는 참조까지 고아로 신고하게 되고, 정리 스크립트가 그걸 지우면
 * 멀쩡한 데이터를 잃는다.
 */
async function loadAliveBeneficiaries(db: Firestore): Promise<Map<string, string>> {
    const snap = await db.collection('beneficiaries').select('orgId').get();
    const alive = new Map<string, string>();
    snap.docs.forEach(d => alive.set(d.id, String(d.get('orgId') ?? '')));
    return alive;
}

export async function scanOrphanReferences(db: Firestore, options: ScanOptions = {}): Promise<OrphanScan> {
    const alive = await loadAliveBeneficiaries(db);

    const stats: ReferenceScanStat[] = [];
    const hits: OrphanHit[] = [];
    const recoveredNames = new Map<string, { name: string; from: string }>();

    for (const reference of BENEFICIARY_REFERENCES) {
        let q: Query = db.collection(reference.collection);
        if (!options.includeDocumentData) {
            const fields = [reference.field, reference.orgField, reference.nameField].filter(
                (f): f is string => Boolean(f),
            );
            q = q.select(...new Set(fields));
        }
        if (options.orgId) q = q.where(reference.orgField, '==', options.orgId);

        const snap = await q.get();
        const stat: ReferenceScanStat = { reference, scanned: snap.size, orphanDocs: 0, crossOrgDocs: 0 };

        for (const found of snap.docs) {
            const data = found.data() as Record<string, unknown>;
            const docOrgId = String(data[reference.orgField] ?? '');

            for (const beneficiaryId of extractReferencedIds(reference, data)) {
                const aliveOrgId = alive.get(beneficiaryId);

                if (aliveOrgId !== undefined) {
                    // 빈 값을 비교에서 빼면 안 된다. 이용자 문서의 orgId 가 비어 있는 경우가
                    // 정확히 가장 위험한 조합이기 때문이다 — 문서는 살아 있어서 고아로 안 잡히는데,
                    // 앱의 `where('orgId','==',…)` 에는 걸리지 않아 화면에는 이름 대신 ID 가 뜬다.
                    // (2026-08-15: `docOrgId && aliveOrgId &&` 로 걸러 이 경우를 통째로 놓쳤다)
                    if (docOrgId !== aliveOrgId) stat.crossOrgDocs++;
                    continue;
                }

                stat.orphanDocs++;
                hits.push({
                    reference,
                    docId: found.id,
                    path: found.ref.path,
                    orgId: docOrgId,
                    beneficiaryId,
                    data,
                });

                // 이름은 처음 찾은 것만 쓴다 (개명 이력이 섞였을 때 마지막 값으로 덮어쓰지 않도록).
                if (!recoveredNames.has(beneficiaryId)) {
                    const name = extractDenormalizedName(reference, data);
                    if (name) recoveredNames.set(beneficiaryId, { name, from: reference.label });
                }
            }
        }

        stats.push(stat);
    }

    const subcollectionLeftovers = await scanSubcollectionLeftovers(db, alive);
    const invisibleToApp = await scanInvisibleBeneficiaries(db, alive);

    return { aliveCount: alive.size, stats, hits, subcollectionLeftovers, recoveredNames, invisibleToApp };
}

/**
 * 문서는 있는데 앱의 이용자 목록에서 빠지는 이용자를 찾는다.
 *
 * 앱은 `getBeneficiaries` 에서 `orderBy('name')` 으로 조회한다. Firestore 는 **정렬 필드가
 * 없는 문서를 결과에서 제외**하므로, `name` 필드가 통째로 없는 이용자 문서는 목록에 안 잡힌다.
 * 그러면 반별 매칭의 이름 조회(`nameMap.get(id) || id`)가 실패해 **문서 ID 가 그대로 노출된다** —
 * 삭제됐을 때와 증상이 똑같은데 원인은 전혀 다르다.
 *
 * 그래서 판정을 추측하지 않고 `orderBy('name')` 을 실제로 돌려 그 결과와 전수 조회를 비교한다.
 * Firestore 의 정렬 의미론을 코드로 흉내 내면 그 흉내가 틀렸을 때 조용히 놓친다.
 */
async function scanInvisibleBeneficiaries(
    db: Firestore,
    alive: Map<string, string>,
): Promise<InvisibleBeneficiary[]> {
    const orderedSnap = await db.collection('beneficiaries').orderBy('name').select().get();
    const visible = new Set(orderedSnap.docs.map(d => d.id));

    const invisible: InvisibleBeneficiary[] = [];
    for (const [id, orgId] of alive) {
        // 앱의 조회는 `where('orgId','==',내기관).orderBy('name')` 이다. 두 조건 중 **하나라도**
        // 걸리면 목록에서 빠지므로 둘 다 본다. orgId 가 비어 있는 문서는 어느 기관 목록에도
        // 안 잡히는데, 문서 자체는 살아 있어 고아 검사에는 걸리지 않는다.
        if (!orgId) {
            invisible.push({
                id,
                orgId,
                reason: "orgId 가 비어 있어 기관별 목록(where orgId == …)에 잡히지 않는다",
            });
            continue;
        }
        if (!visible.has(id)) {
            invisible.push({
                id,
                orgId,
                reason: "name 필드가 없어 orderBy('name') 결과에서 빠진다",
            });
        }
    }
    return invisible;
}

/**
 * 부모가 사라졌는데 남아 있는 이용자 서브컬렉션 문서.
 * `deleteBeneficiary` 가 배치로 함께 지우므로 정상이면 0건이고, 0이 아니면 그 배치가
 * 중간에 실패했다는 뜻이다.
 */
async function scanSubcollectionLeftovers(
    db: Firestore,
    alive: Map<string, string>,
): Promise<OrphanSubDoc[]> {
    const leftovers: OrphanSubDoc[] = [];

    for (const subcollection of BENEFICIARY_SUBCOLLECTIONS) {
        const snap = await db.collectionGroup(subcollection).get();
        for (const found of snap.docs) {
            const parentId = found.ref.parent.parent?.id;
            if (!parentId || alive.has(parentId)) continue;
            leftovers.push({
                subcollection,
                path: found.ref.path,
                parentId,
                data: found.data() as Record<string, unknown>,
            });
        }
    }

    return leftovers;
}

// ─────────────────────────────────────────────────────────────────────────────
// 여기서부터는 순수 함수 — Firestore 없이 테스트한다.
// ─────────────────────────────────────────────────────────────────────────────

export interface PlannedDelete {
    collection: string;
    path: string;
    label: string;
    beneficiaryId: string;
    data: Record<string, unknown>;
}

export interface PlannedUnlink {
    collection: string;
    path: string;
    label: string;
    field: string;
    beneficiaryId: string;
    /** 되돌릴 수 있도록 변경 전 배열 전체를 남긴다 */
    before: string[];
}

export interface CleanupPlan {
    deletes: PlannedDelete[];
    unlinks: PlannedUnlink[];
    subcollectionDeletes: OrphanSubDoc[];
    /** 보존 대상(활동기록·활동계획) 참조를 가진 고아 이용자 — 그 문서는 절대 건드리지 않는다 */
    blockedBeneficiaryIds: string[];
    /** skipBlocked 로 이번 정리에서 제외한 이용자 */
    skippedBeneficiaryIds: string[];
    /** 정리 대상이 된 이용자 */
    targetBeneficiaryIds: string[];
}

export interface PlanOptions {
    /** 보존 대상 참조를 가진 이용자는 아예 건드리지 않는다 (보수적 모드) */
    skipBlocked?: boolean;
    /** 지정하면 이 이용자 ID 들만 정리한다 */
    onlyBeneficiaryIds?: string[];
}

/**
 * 스캔 결과에서 "무엇을 지우고 무엇을 남길지" 를 정한다.
 *
 * **불변 조건: policy 가 'block' 인 참조는 어떤 옵션에서도 삭제 목록에 오르지 않는다.**
 * 활동기록·활동계획은 정산과 사업 보고의 증빙이고, 부모가 사라졌다는 이유로 증빙을 지우면
 * 고아 문제를 훨씬 나쁜 문제로 바꾸는 것이다. 이 함수가 그 선을 지키는 유일한 지점이므로
 * 테스트로 못 박혀 있다.
 */
export function planOrphanCleanup(scan: OrphanScan, options: PlanOptions = {}): CleanupPlan {
    const blocked = new Set(
        scan.hits.filter(h => h.reference.policy === 'block').map(h => h.beneficiaryId),
    );

    const onlyFilter = options.onlyBeneficiaryIds ? new Set(options.onlyBeneficiaryIds) : null;
    const allOrphanIds = new Set(scan.hits.map(h => h.beneficiaryId));
    for (const leftover of scan.subcollectionLeftovers) allOrphanIds.add(leftover.parentId);

    const skipped: string[] = [];
    const targets = new Set<string>();
    for (const id of allOrphanIds) {
        if (onlyFilter && !onlyFilter.has(id)) continue;
        if (options.skipBlocked && blocked.has(id)) {
            skipped.push(id);
            continue;
        }
        targets.add(id);
    }

    const deletes: PlannedDelete[] = [];
    const unlinks: PlannedUnlink[] = [];

    for (const hit of scan.hits) {
        if (!targets.has(hit.beneficiaryId)) continue;

        // 보존 대상은 어떤 경우에도 건드리지 않는다.
        if (hit.reference.policy === 'block') continue;

        if (hit.reference.policy === 'cascade') {
            deletes.push({
                collection: hit.reference.collection,
                path: hit.path,
                label: hit.reference.label,
                beneficiaryId: hit.beneficiaryId,
                data: hit.data,
            });
        } else {
            const before = extractReferencedIds(hit.reference, hit.data);
            unlinks.push({
                collection: hit.reference.collection,
                path: hit.path,
                label: hit.reference.label,
                field: hit.reference.field,
                beneficiaryId: hit.beneficiaryId,
                before,
            });
        }
    }

    const subcollectionDeletes = scan.subcollectionLeftovers.filter(l => targets.has(l.parentId));

    return {
        deletes,
        unlinks,
        subcollectionDeletes,
        blockedBeneficiaryIds: [...blocked].sort(),
        skippedBeneficiaryIds: skipped.sort(),
        targetBeneficiaryIds: [...targets].sort(),
    };
}

/** 계획에 담긴 총 쓰기 연산 수 (배치 분할·보고용). */
export function countPlannedOperations(plan: CleanupPlan): number {
    return plan.deletes.length + plan.unlinks.length + plan.subcollectionDeletes.length;
}
