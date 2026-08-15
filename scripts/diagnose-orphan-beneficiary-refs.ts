/**
 * 진단 스크립트(READ-ONLY) — 삭제된 이용자를 계속 가리키는 "고아 참조"를 센다.
 *
 * ## 왜 필요한가
 *
 * 이용자를 하드 삭제해도 이를 참조하는 문서들은 남는다. 증상은 화면마다 다르게 나온다 —
 * 활동기록은 이름이 비정규화되어 있어 **삭제된 사람이 계속 이름으로 보이고**, 반별 매칭은
 * 이름이 없어 **문서 ID 가 그대로 노출**된다. 원인은 같은데 증상이 달라 각각 다른 버그로 보인다.
 *
 * 삭제 가드(beneficiaryDeletionGuard)가 붙은 뒤로는 새로 생기지 않지만, 가드 이전에 쌓인
 * 고아는 그대로 남아 있다. 이 스크립트는 고치기 전에 **규모부터 센다**. 쓰기는 하지 않는다.
 *
 * 스캔 자체는 정리 스크립트와 같은 모듈(`lib/orphanBeneficiaryScan.ts`)을 쓴다. 진단과 정리가
 * 서로 다른 것을 찾으면, 운영자는 정리했다고 믿는데 실제로는 남아 있는 상태가 된다.
 *
 * ## 무엇을 읽나 (개인정보)
 *
 * 필요한 필드만 select 한다 — 참조 ID, 기관 ID, 그리고 고아 ID 를 사람 이름으로 되돌리기 위한
 * 비정규화 이름 필드뿐이다. 문서 본문(활동 내용·특이사항 등)은 읽지 않고 파일도 남기지 않는다.
 * 다만 **콘솔 출력에는 이름이 찍히므로** 그대로 공개 채널에 붙여넣지 말 것.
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
import { getFirestore } from 'firebase-admin/firestore';
import { initAdminApp } from './lib/adminApp';
import { NAME_ONLY_REFERENCES } from '../src/lib/firestore/beneficiaryReferences';
import { scanOrphanReferences, type OrphanScan, type ReferenceScanStat } from './lib/orphanBeneficiaryScan';

const db = getFirestore(initAdminApp());

function getArg(name: string): string | undefined {
    const hit = process.argv.find(a => a.startsWith(`--${name}=`));
    return hit ? hit.slice(name.length + 3) : undefined;
}
const ONLY_ORG = getArg('org');
const SAMPLE_LIMIT = Number(getArg('limit') ?? 10);
const FAIL_ON_ORPHAN = process.argv.includes('--fail-on-orphan');

const POLICY_LABEL = {
    block: '삭제차단',
    cascade: '함께삭제',
    unlink: '참조해제',
} as const;

/** 부모가 사라진 이용자 ID 하나에 대해 모은 정보. */
interface OrphanBeneficiary {
    beneficiaryId: string;
    recoveredName: string;
    recoveredFrom: string;
    countsByLabel: Map<string, number>;
    orgIds: Set<string>;
    hasBlockingRefs: boolean;
    totalDocs: number;
}

/** 참조 문서 단위 스캔 결과를 이용자 단위로 뒤집는다. */
function groupByBeneficiary(scan: OrphanScan): OrphanBeneficiary[] {
    const byId = new Map<string, OrphanBeneficiary>();

    for (const hit of scan.hits) {
        const entry = byId.get(hit.beneficiaryId) ?? {
            beneficiaryId: hit.beneficiaryId,
            recoveredName: scan.recoveredNames.get(hit.beneficiaryId)?.name ?? '',
            recoveredFrom: scan.recoveredNames.get(hit.beneficiaryId)?.from ?? '',
            countsByLabel: new Map<string, number>(),
            orgIds: new Set<string>(),
            hasBlockingRefs: false,
            totalDocs: 0,
        };

        const label = hit.reference.label;
        entry.countsByLabel.set(label, (entry.countsByLabel.get(label) ?? 0) + 1);
        entry.totalDocs++;
        if (hit.orgId) entry.orgIds.add(hit.orgId);
        if (hit.reference.policy === 'block') entry.hasBlockingRefs = true;

        byId.set(hit.beneficiaryId, entry);
    }

    return [...byId.values()].sort((a, b) => b.totalDocs - a.totalDocs);
}

async function main(): Promise<void> {
    console.log('\n🔎 고아 참조 진단 (READ-ONLY)');
    console.log(`   기관 필터: ${ONLY_ORG ?? '전체'}\n`);

    // 진단은 개인정보를 최소로 읽는다 — 본문 없이 필요한 필드만.
    const scan = await scanOrphanReferences(db, { orgId: ONLY_ORG, includeDocumentData: false });
    console.log(`📇 살아있는 이용자: ${scan.aliveCount.toLocaleString()}명\n`);

    printScanTable(scan.stats);

    const orphans = groupByBeneficiary(scan);
    const totalOrphanDocs = scan.stats.reduce((sum, s) => sum + s.orphanDocs, 0);
    const totalCrossOrg = scan.stats.reduce((sum, s) => sum + s.crossOrgDocs, 0);

    if (orphans.length === 0) {
        console.log('✅ 고아 참조 없음 — 사라진 이용자를 가리키는 문서가 하나도 없다.\n');
    } else {
        printOrphanList(orphans);
    }

    if (totalCrossOrg > 0) {
        console.log(`🚨 기관 격리 위반 의심: ${totalCrossOrg.toLocaleString()}건`);
        console.log('   부모 이용자는 살아있지만 참조하는 문서와 기관(orgId)이 다르다.');
        console.log('   고아와는 다른 문제이고 처방도 반대다 — 지우지 말고 어느 쪽 기관이 맞는지 먼저 확인할 것.\n');
    }

    if (scan.subcollectionLeftovers.length === 0) {
        console.log('✅ 이용자 서브컬렉션: 부모 없는 문서 없음\n');
    } else {
        const parents = new Set(scan.subcollectionLeftovers.map(l => l.parentId));
        console.log(
            `⚠️  이용자 서브컬렉션: 부모 없는 문서 ${scan.subcollectionLeftovers.length.toLocaleString()}건 ` +
                `(이용자 ${parents.size}명분)`,
        );
        console.log('   deleteBeneficiary 의 배치 삭제가 중간에 실패한 흔적이다.\n');
    }

    // 고아가 아닌데도 화면에 ID 가 뜨는 경우 — 원인이 전혀 다르므로 따로 보고한다.
    if (scan.invisibleToApp.length === 0) {
        console.log('✅ 앱 목록에서 빠지는 이용자 없음\n');
    } else {
        console.log(`🚨 문서는 있는데 앱 목록에 안 잡히는 이용자: ${scan.invisibleToApp.length}명`);
        console.log('   삭제된 것과 증상이 같지만(이름 자리에 문서 ID) 고아가 아니라서 위 참조 검사에는 안 걸린다.');
        for (const b of scan.invisibleToApp) {
            console.log(`   · ${b.id}  (기관 ${b.orgId || '미상'}) — ${b.reason}`);
        }
        console.log('   → 정리 스크립트로 지울 대상이 아니다. 위 사유대로 문서를 고치면(name 또는 orgId 채우기)');
        console.log('      즉시 정상 표시된다. 지우면 오히려 살아 있는 데이터를 잃는다.\n');
    }

    console.log('ℹ️  ID 가 없어 이 진단으로는 검사할 수 없는 곳:');
    for (const ref of NAME_ONLY_REFERENCES) {
        console.log(`   · ${ref.collection}.${ref.field} — ${ref.why}`);
    }
    console.log('');

    if (totalOrphanDocs > 0 || scan.subcollectionLeftovers.length > 0) {
        console.log('👉 다음 단계');
        console.log('   1. "삭제차단" 표시가 붙은 이용자는 애초에 하드 삭제되면 안 됐던 사람이다.');
        console.log('      (활동기록·활동계획은 정산·보고 증빙이라 보존 대상이고, 정리 스크립트도 건드리지 않는다)');
        console.log('   2. 정리는 npm run cleanup:orphan-refs (기본 DRY-RUN, 백업 후 삭제).');
        console.log('   3. 재발 방지는 이미 삭제 가드가 맡고 있다 — deleteBeneficiary 가 직접 호출한다.\n');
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

function printScanTable(stats: ReferenceScanStat[]): void {
    // 컬렉션명은 길이 편차가 커서(activityPlans ↔ beneficiaryMonthlyActivities) 폭을 고정하면
    // 반드시 어긋난다. 실제 값에서 계산한다.
    const colWidth = Math.max(displayWidth('컬렉션'), ...stats.map(s => displayWidth(s.reference.collection)));
    const fieldWidth = Math.max(displayWidth('필드'), ...stats.map(s => displayWidth(s.reference.field)));
    const scannedWidth = Math.max(displayWidth('스캔'), ...stats.map(s => s.scanned.toLocaleString().length));
    const orphanWidth = Math.max(displayWidth('고아'), ...stats.map(s => s.orphanDocs.toLocaleString().length));

    console.log('📊 참조별 스캔');
    console.log(
        `     ${padRight('컬렉션', colWidth)}  ${padRight('필드', fieldWidth)}  ` +
            `${padLeft('스캔', scannedWidth)}  ${padLeft('고아', orphanWidth)}  정책`,
    );
    for (const s of stats) {
        const mark = s.orphanDocs > 0 ? '●' : '·';
        console.log(
            `   ${mark} ${padRight(s.reference.collection, colWidth)}  ${padRight(s.reference.field, fieldWidth)}  ` +
                `${padLeft(s.scanned.toLocaleString(), scannedWidth)}  ${padLeft(s.orphanDocs.toLocaleString(), orphanWidth)}  ` +
                `${POLICY_LABEL[s.reference.policy]}`,
        );
    }
    console.log('');
}

function printOrphanList(orphans: OrphanBeneficiary[]): void {
    const shown = orphans.slice(0, SAMPLE_LIMIT);

    console.log(`🧭 부모 문서가 없는 이용자 ID: ${orphans.length}명`);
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

    if (orphans.length > shown.length) {
        console.log(`   … 외 ${orphans.length - shown.length}명 (--limit=${orphans.length} 로 전체 표시)\n`);
    } else {
        console.log('');
    }
}

main().catch(error => {
    console.error('❌ diagnose-orphan-beneficiary-refs 실패:', error);
    process.exit(1);
});
