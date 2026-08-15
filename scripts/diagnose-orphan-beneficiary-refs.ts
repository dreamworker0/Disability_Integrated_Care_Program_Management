/**
 * 진단 스크립트(READ-ONLY) — 삭제된 이용자를 계속 가리키는 "고아 참조"를 센다.
 *
 * ## 왜 필요한가
 *
 * `deleteBeneficiary`(src/lib/firestore/beneficiaries.ts)는 이용자 문서와 그 하위
 * `hourHistories` 만 지운다. `activityRecords`·`activityPlans`·`classMatchings`·
 * `beneficiaryMonthlyActivities`·`groups` 는 그대로 남아 사라진 부모를 계속 가리킨다.
 *
 * 증상은 화면마다 다르게 나온다. 활동기록은 이름이 비정규화되어 있어 **삭제된 사람이 계속
 * 이름으로 보이고**, 반별 매칭은 이름이 없어 **문서 ID 가 그대로 노출**된다. 둘 다 원인은
 * 같은데 증상이 달라서 각각 다른 버그로 보인다.
 *
 * 이 스크립트는 고치기 전에 **피해 규모부터 센다**. 쓰기는 하지 않는다.
 *
 * ## 무엇을 읽나 (개인정보)
 *
 * `.select()` 로 필요한 필드만 가져온다 — 참조 ID, 기관 ID, 그리고 고아 ID 를 사람 이름으로
 * 되돌리기 위한 비정규화 이름 필드뿐이다. 문서 본문(활동 내용·특이사항 등)은 읽지 않고,
 * 파일도 남기지 않는다. 다만 **콘솔 출력에는 이름이 찍히므로** 그대로 공개 채널에 붙여넣지 말 것.
 *
 * ## 실행
 *
 *   npm run diagnose:orphan-refs
 *   npm run diagnose:orphan-refs -- --org=<orgId>        # 특정 기관만
 *   npm run diagnose:orphan-refs -- --limit=30           # 고아 목록 표시 개수 (기본 10)
 *   npm run diagnose:orphan-refs -- --fail-on-orphan     # 고아가 있으면 exit 1 (자동화용)
 *
 * 인증: gcloud ADC. 대상 프로젝트 고정·자격증명 대조는 scripts/lib/adminApp.ts 가 담당한다.
 */
import { getFirestore, type Query } from 'firebase-admin/firestore';
import { initAdminApp } from './lib/adminApp';
import {
    BENEFICIARY_REFERENCES,
    BENEFICIARY_SUBCOLLECTIONS,
    NAME_ONLY_REFERENCES,
    extractDenormalizedName,
    extractReferencedIds,
    type BeneficiaryReference,
} from '../src/lib/firestore/beneficiaryReferences';

const db = getFirestore(initAdminApp());

function getArg(name: string): string | undefined {
    const hit = process.argv.find(a => a.startsWith(`--${name}=`));
    return hit ? hit.slice(name.length + 3) : undefined;
}
const ONLY_ORG = getArg('org');
const SAMPLE_LIMIT = Number(getArg('limit') ?? 10);
const FAIL_ON_ORPHAN = process.argv.includes('--fail-on-orphan');

/** 참조 한 줄에 대한 스캔 결과. */
interface ScanResult {
    reference: BeneficiaryReference;
    scanned: number;
    orphanDocs: number;
    /** 참조는 살아있지만 참조하는 쪽과 기관이 다른 문서 수 (기관 격리 위반 — 고아와 별개 문제) */
    crossOrgDocs: number;
}

/** 부모가 사라진 이용자 ID 하나에 대해 모은 정보. */
interface OrphanBeneficiary {
    beneficiaryId: string;
    /** 활동기록 등에 비정규화되어 남은 이름 — 부모가 없으니 이것 말고는 알 방법이 없다 */
    recoveredName: string;
    /** 이름을 어디서 복원했는지 (출처를 안 밝히면 신뢰할 수 없는 값이 된다) */
    recoveredFrom: string;
    /** 참조 label → 문서 수 */
    countsByLabel: Map<string, number>;
    orgIds: Set<string>;
    /** 보존 대상(policy: block) 참조를 하나라도 갖고 있는가 */
    hasBlockingRefs: boolean;
    totalDocs: number;
}

const POLICY_LABEL: Record<BeneficiaryReference['policy'], string> = {
    block: '삭제차단',
    cascade: '함께삭제',
    unlink: '참조해제',
};

async function main(): Promise<void> {
    console.log('\n🔎 고아 참조 진단 (READ-ONLY)');
    console.log(`   기관 필터: ${ONLY_ORG ?? '전체'}\n`);

    // ── 1. 살아있는 이용자 ID 집합 ──────────────────────────────────────────
    // 기관 필터와 무관하게 **전수** 조회한다. 부분 집합으로 판정하면 다른 기관의 살아있는
    // 이용자를 가리키는 참조까지 "고아" 로 신고하게 된다 — 그건 고아가 아니라 기관 격리
    // 위반이고, 처방이 정반대다(지우면 안 된다).
    const benSnap = await db.collection('beneficiaries').select('orgId').get();
    const aliveOrgById = new Map<string, string>();
    benSnap.docs.forEach(d => {
        aliveOrgById.set(d.id, String(d.get('orgId') ?? ''));
    });
    console.log(`📇 살아있는 이용자: ${aliveOrgById.size.toLocaleString()}명\n`);

    // ── 2. 참조별 스캔 ──────────────────────────────────────────────────────
    const results: ScanResult[] = [];
    const orphans = new Map<string, OrphanBeneficiary>();

    for (const reference of BENEFICIARY_REFERENCES) {
        // 필요한 필드만 — 문서 본문은 읽지 않는다.
        const fields = [reference.field, reference.orgField, reference.nameField].filter(
            (f): f is string => Boolean(f),
        );
        let q: Query = db.collection(reference.collection).select(...new Set(fields));
        if (ONLY_ORG) q = q.where(reference.orgField, '==', ONLY_ORG);

        const snap = await q.get();
        const result: ScanResult = { reference, scanned: snap.size, orphanDocs: 0, crossOrgDocs: 0 };

        for (const doc of snap.docs) {
            const data = doc.data() as Record<string, unknown>;
            const docOrgId = String(data[reference.orgField] ?? '');

            for (const beneficiaryId of extractReferencedIds(reference, data)) {
                const aliveOrgId = aliveOrgById.get(beneficiaryId);

                if (aliveOrgId !== undefined) {
                    // 부모는 살아있다. 기관까지 같으면 정상.
                    if (docOrgId && aliveOrgId && docOrgId !== aliveOrgId) result.crossOrgDocs++;
                    continue;
                }

                result.orphanDocs++;
                const entry = orphans.get(beneficiaryId) ?? {
                    beneficiaryId,
                    recoveredName: '',
                    recoveredFrom: '',
                    countsByLabel: new Map<string, number>(),
                    orgIds: new Set<string>(),
                    hasBlockingRefs: false,
                    totalDocs: 0,
                };

                entry.countsByLabel.set(reference.label, (entry.countsByLabel.get(reference.label) ?? 0) + 1);
                entry.totalDocs++;
                if (docOrgId) entry.orgIds.add(docOrgId);
                if (reference.policy === 'block') entry.hasBlockingRefs = true;

                // 이름은 처음 찾은 것만 쓴다 (개명 이력이 섞였을 때 마지막 값으로 덮어쓰지 않도록).
                if (!entry.recoveredName) {
                    const name = extractDenormalizedName(reference, data);
                    if (name) {
                        entry.recoveredName = name;
                        entry.recoveredFrom = reference.label;
                    }
                }

                orphans.set(beneficiaryId, entry);
            }
        }

        results.push(result);
    }

    printScanTable(results);

    // ── 3. 고아 이용자 목록 ─────────────────────────────────────────────────
    const totalOrphanDocs = results.reduce((sum, r) => sum + r.orphanDocs, 0);
    const totalCrossOrg = results.reduce((sum, r) => sum + r.crossOrgDocs, 0);

    if (orphans.size === 0) {
        console.log('✅ 고아 참조 없음 — 사라진 이용자를 가리키는 문서가 하나도 없다.\n');
    } else {
        printOrphanList(orphans);
    }

    if (totalCrossOrg > 0) {
        console.log(`🚨 기관 격리 위반 의심: ${totalCrossOrg.toLocaleString()}건`);
        console.log('   부모 이용자는 살아있지만 참조하는 문서와 기관(orgId)이 다르다.');
        console.log('   고아와는 다른 문제이고 처방도 반대다 — 지우지 말고 어느 쪽 기관이 맞는지 먼저 확인할 것.\n');
    }

    // ── 4. 서브컬렉션 잔여물 ────────────────────────────────────────────────
    await reportOrphanSubcollections(aliveOrgById);

    // ── 5. 검사할 수 없는 영역 ──────────────────────────────────────────────
    console.log('ℹ️  ID 가 없어 이 진단으로는 검사할 수 없는 곳:');
    for (const ref of NAME_ONLY_REFERENCES) {
        console.log(`   · ${ref.collection}.${ref.field} — ${ref.why}`);
    }
    console.log('');

    if (totalOrphanDocs > 0) {
        console.log('👉 다음 단계');
        console.log('   1. 위 목록에서 "삭제차단" 표시가 붙은 이용자는 애초에 하드 삭제되면 안 됐던 사람이다.');
        console.log('      (활동기록·활동계획은 정산·보고 증빙이라 보존 대상)');
        console.log('   2. 정리는 별도 스크립트로 — 이 스크립트는 절대 쓰지 않는다.');
        console.log('   3. 재발 방지는 삭제 가드(저장 계층)로. 화면에 검사를 두면 일괄 경로가 우회한다.\n');
    }

    if (FAIL_ON_ORPHAN && (totalOrphanDocs > 0 || totalCrossOrg > 0)) process.exit(1);
}

/**
 * 터미널에서 차지하는 칸 수. 한글·한자·가나는 두 칸을 먹으므로 `String.length` 로 맞추면
 * 한글이 섞인 표가 어긋난다.
 */
function displayWidth(s: string): number {
    let width = 0;
    for (const ch of s) {
        const code = ch.codePointAt(0) ?? 0;
        const isWide =
            (code >= 0x1100 && code <= 0x115f) ||
            (code >= 0x2e80 && code <= 0xa4cf) ||
            (code >= 0xac00 && code <= 0xd7a3) ||
            (code >= 0xf900 && code <= 0xfaff) ||
            (code >= 0xfe30 && code <= 0xfe6f) ||
            (code >= 0xff00 && code <= 0xff60) ||
            (code >= 0xffe0 && code <= 0xffe6);
        width += isWide ? 2 : 1;
    }
    return width;
}

function padRight(s: string, width: number): string {
    return s + ' '.repeat(Math.max(0, width - displayWidth(s)));
}

function padLeft(s: string, width: number): string {
    return ' '.repeat(Math.max(0, width - displayWidth(s))) + s;
}

function printScanTable(results: ScanResult[]): void {
    // 컬렉션명은 길이 편차가 커서(activityPlans ↔ beneficiaryMonthlyActivities) 폭을 고정하면
    // 반드시 어긋난다. 실제 값에서 계산한다.
    const colWidth = Math.max(displayWidth('컬렉션'), ...results.map(r => displayWidth(r.reference.collection)));
    const fieldWidth = Math.max(displayWidth('필드'), ...results.map(r => displayWidth(r.reference.field)));
    const scannedWidth = Math.max(displayWidth('스캔'), ...results.map(r => r.scanned.toLocaleString().length));
    const orphanWidth = Math.max(displayWidth('고아'), ...results.map(r => r.orphanDocs.toLocaleString().length));

    console.log('📊 참조별 스캔');
    console.log(
        `     ${padRight('컬렉션', colWidth)}  ${padRight('필드', fieldWidth)}  ` +
            `${padLeft('스캔', scannedWidth)}  ${padLeft('고아', orphanWidth)}  정책`,
    );
    for (const r of results) {
        const mark = r.orphanDocs > 0 ? '●' : '·';
        console.log(
            `   ${mark} ${padRight(r.reference.collection, colWidth)}  ${padRight(r.reference.field, fieldWidth)}  ` +
                `${padLeft(r.scanned.toLocaleString(), scannedWidth)}  ${padLeft(r.orphanDocs.toLocaleString(), orphanWidth)}  ` +
                `${POLICY_LABEL[r.reference.policy]}`,
        );
    }
    console.log('');
}

function printOrphanList(orphans: Map<string, OrphanBeneficiary>): void {
    const sorted = [...orphans.values()].sort((a, b) => b.totalDocs - a.totalDocs);
    const shown = sorted.slice(0, SAMPLE_LIMIT);

    console.log(`🧭 부모 문서가 없는 이용자 ID: ${sorted.length}명`);
    console.log('   (반별 매칭 화면에 이름 대신 그대로 노출되는 값이 이 ID 다)\n');

    for (const o of shown) {
        const name = o.recoveredName
            ? `"${o.recoveredName}" (${o.recoveredFrom}에서 이름 복원)`
            : '이름 복원 불가 — 이름을 남긴 참조가 하나도 없다';
        console.log(`   ┌ ${o.beneficiaryId}  ${name}`);
        const parts = [...o.countsByLabel.entries()].map(([label, n]) => `${label} ${n.toLocaleString()}건`);
        console.log(`   │  ${parts.join(' · ')}`);
        if (o.orgIds.size > 0) console.log(`   │  기관: ${[...o.orgIds].join(', ')}`);
        if (o.hasBlockingRefs) console.log('   │  ⚠ 삭제차단 대상 참조 보유 — 하드 삭제되면 안 됐던 이용자다');
        console.log('   └');
    }

    if (sorted.length > shown.length) {
        console.log(`   … 외 ${sorted.length - shown.length}명 (--limit=${sorted.length} 로 전체 표시)\n`);
    } else {
        console.log('');
    }
}

/**
 * 이용자 서브컬렉션의 잔여물 — 부모가 사라졌는데 남아 있는 문서.
 * `deleteBeneficiary` 가 배치로 함께 지우므로 정상이면 0건이고, 0이 아니면 배치가 중간에
 * 실패했다는 뜻이다.
 */
async function reportOrphanSubcollections(aliveOrgById: Map<string, string>): Promise<void> {
    for (const sub of BENEFICIARY_SUBCOLLECTIONS) {
        // select() 를 인자 없이 부르면 문서 본문 없이 참조만 받는다 — 가장 싸고 개인정보에 닿지 않는다.
        const snap = await db.collectionGroup(sub).select().get();
        const orphanParents = new Set<string>();
        let orphanDocs = 0;

        for (const doc of snap.docs) {
            const parentId = doc.ref.parent.parent?.id;
            if (!parentId) continue;
            if (aliveOrgById.has(parentId)) continue;
            orphanParents.add(parentId);
            orphanDocs++;
        }

        if (orphanDocs === 0) {
            console.log(`✅ 서브컬렉션 ${sub}: 부모 없는 문서 없음 (스캔 ${snap.size.toLocaleString()}건)\n`);
        } else {
            console.log(
                `⚠️  서브컬렉션 ${sub}: 부모 없는 문서 ${orphanDocs.toLocaleString()}건 ` +
                    `(이용자 ${orphanParents.size}명분)`,
            );
            console.log('   deleteBeneficiary 의 배치 삭제가 중간에 실패한 흔적이다.\n');
        }
    }
}

main().catch(error => {
    console.error('❌ diagnose-orphan-beneficiary-refs 실패:', error);
    process.exit(1);
});
