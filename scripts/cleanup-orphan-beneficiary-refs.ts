/**
 * 정리 스크립트 — 삭제된 이용자를 가리키는 고아 참조를 제거한다.
 *
 * ⚠️ 운영 데이터를 **삭제**합니다. 기본은 DRY-RUN 이며, 실제 쓰기는 `--execute` 와
 *    `--confirm=<projectId>` 가 함께 있을 때만 수행합니다.
 *
 * ## 무엇을 지우고 무엇을 안 지우나
 *
 * 판단은 `src/lib/firestore/beneficiaryReferences.ts` 의 정책을 그대로 따른다.
 *   - cascade(반별 매칭, 당사자 월별 활동정보) → 삭제
 *   - unlink (반 편성)                        → 배열에서 ID 만 제거
 *   - block  (활동기록, 활동계획)              → **절대 건드리지 않는다**
 *
 * 마지막 줄이 핵심이다. 부모가 사라졌다는 이유로 정산·보고 증빙을 지우면 고아 문제를 훨씬
 * 나쁜 문제로 바꾸는 것이다. 그 문서들은 남고, 이 스크립트는 남았다는 사실을 보고한다.
 * 활동기록이 남은 이용자는 애초에 하드 삭제되면 안 됐던 사람이므로, 정리 후에도 그 이름이
 * 화면에 보이는 편이 맞다 — 활동기록에는 이름이 비정규화되어 있어 ID 노출 증상도 없다.
 *
 * ## 안전 설계
 *
 *   1) DRY-RUN 기본. `--execute` 없으면 무엇을 할지 출력만 하고 끝난다.
 *   2) 오타 방지. `--execute` 는 `--confirm=<projectId>` 없이는 거부된다.
 *   3) 백업 우선. 쓰기 전에 삭제 대상 문서 원본과 배열 변경 전 상태를 JSON 으로 남긴다.
 *      백업 파일이 있다는 것 자체가 `--execute` 가 돌았다는 증거다(드라이런은 파일을 안 만든다).
 *   4) 살아있는 이용자는 전 기관 전수 조회로 판정한다. 기관 필터로 좁힌 목록으로 판정하면
 *      멀쩡한 참조를 고아로 오인해 지운다.
 *   5) 멱등. 다시 돌리면 이미 지운 것은 스캔에 안 잡히므로 0건으로 끝난다.
 *   6) 배치 상한(500) 아래로 쪼개 커밋한다.
 *
 * ## 실행
 *
 *   # 드라이런(기본)
 *   GOOGLE_APPLICATION_CREDENTIALS=<sa.json> npm run cleanup:orphan-refs
 *
 *   # 특정 이용자만
 *   npm run cleanup:orphan-refs -- --only=<benId1>,<benId2>
 *
 *   # 실제 적용
 *   npm run cleanup:orphan-refs -- --execute --confirm=disability-integrated-care
 *
 *   --org=<orgId>       특정 기관만
 *   --only=<id,id>      특정 고아 이용자 ID 만
 *   --skip-blocked      활동기록·활동계획이 남은 이용자는 아예 건드리지 않는다 (보수적 모드)
 *   --execute           실제 쓰기. 없으면 드라이런.
 *   --confirm=<id>      --execute 와 함께 필수. 대상 프로젝트 ID 를 직접 타이핑한다.
 *
 * 인증: gcloud ADC. 대상 프로젝트 고정·자격증명 대조는 scripts/lib/adminApp.ts 가 담당한다.
 */
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { DEFAULT_PROJECT_ID, initAdminApp } from './lib/adminApp';
import { executionRefusalReason } from './lib/orphanCleanupGate';
import {
    countPlannedOperations,
    planOrphanCleanup,
    scanOrphanReferences,
    type CleanupPlan,
} from './lib/orphanBeneficiaryScan';

function getArg(name: string): string | undefined {
    const prefix = `--${name}=`;
    const hit = process.argv.find(a => a.startsWith(prefix));
    return hit ? hit.slice(prefix.length) : undefined;
}
const hasFlag = (name: string) => process.argv.includes(`--${name}`);

const ONLY_ORG = getArg('org');
const ONLY_IDS = getArg('only')?.split(',').map(s => s.trim()).filter(Boolean);
const SKIP_BLOCKED = hasFlag('skip-blocked');
const EXECUTE = hasFlag('execute');
const CONFIRM = getArg('confirm');
const TARGET_PROJECT = process.env.FIREBASE_PROJECT_ID ?? DEFAULT_PROJECT_ID;
const TAG = `cleanup-${new Date().toISOString().replace(/[-:]/g, '').slice(0, 15)}`;

/** Firestore 배치 상한(500) 여유 */
const BATCH_LIMIT = 450;

const db = getFirestore(initAdminApp());

function writeBackup(plan: CleanupPlan): string {
    const dir = join(process.cwd(), 'backups');
    mkdirSync(dir, { recursive: true });
    const file = join(dir, `orphan-beneficiary-refs-${TAG}.json`);
    writeFileSync(
        file,
        JSON.stringify(
            {
                tag: TAG,
                createdAt: new Date().toISOString(),
                projectId: TARGET_PROJECT,
                orgFilter: ONLY_ORG ?? null,
                onlyBeneficiaryIds: ONLY_IDS ?? null,
                skipBlocked: SKIP_BLOCKED,
                deletedDocs: plan.deletes.map(d => ({ path: d.path, collection: d.collection, data: d.data })),
                unlinkedArrays: plan.unlinks.map(u => ({
                    path: u.path,
                    collection: u.collection,
                    field: u.field,
                    removed: u.beneficiaryId,
                    before: u.before,
                })),
                deletedSubcollectionDocs: plan.subcollectionDeletes.map(s => ({ path: s.path, data: s.data })),
            },
            null,
            2,
        ),
        'utf8',
    );
    return file;
}

async function applyPlan(plan: CleanupPlan): Promise<void> {
    let batch = db.batch();
    let ops = 0;

    const flush = async () => {
        if (ops === 0) return;
        await batch.commit();
        batch = db.batch();
        ops = 0;
    };

    for (const item of [...plan.deletes, ...plan.subcollectionDeletes]) {
        if (ops >= BATCH_LIMIT) await flush();
        batch.delete(db.doc(item.path));
        ops++;
    }

    for (const unlink of plan.unlinks) {
        if (ops >= BATCH_LIMIT) await flush();
        batch.update(db.doc(unlink.path), {
            [unlink.field]: FieldValue.arrayRemove(unlink.beneficiaryId),
        });
        ops++;
    }

    await flush();
}

function printPlan(plan: CleanupPlan, recoveredNames: Map<string, { name: string; from: string }>): void {
    const byLabel = new Map<string, number>();
    for (const d of plan.deletes) byLabel.set(`${d.label} 삭제`, (byLabel.get(`${d.label} 삭제`) ?? 0) + 1);
    for (const u of plan.unlinks) byLabel.set(`${u.label} 참조해제`, (byLabel.get(`${u.label} 참조해제`) ?? 0) + 1);
    if (plan.subcollectionDeletes.length > 0) {
        byLabel.set('이용자 서브컬렉션 삭제', plan.subcollectionDeletes.length);
    }

    console.log('📋 정리 계획');
    if (byLabel.size === 0) {
        console.log('   (없음)\n');
    } else {
        for (const [label, count] of byLabel) {
            console.log(`   · ${label.padEnd(28)} ${String(count).padStart(6)}건`);
        }
        console.log('');
    }

    console.log(`🧭 대상 이용자: ${plan.targetBeneficiaryIds.length}명`);
    for (const id of plan.targetBeneficiaryIds) {
        const recovered = recoveredNames.get(id);
        const name = recovered ? `"${recovered.name}"` : '이름 복원 불가';
        const blocked = plan.blockedBeneficiaryIds.includes(id) ? '  ⚠ 활동기록·활동계획 잔존(보존)' : '';
        console.log(`   · ${id}  ${name}${blocked}`);
    }
    console.log('');

    if (plan.skippedBeneficiaryIds.length > 0) {
        console.log(`⏭  --skip-blocked 로 제외: ${plan.skippedBeneficiaryIds.length}명`);
        console.log(`   ${plan.skippedBeneficiaryIds.join(', ')}\n`);
    }
}

async function main(): Promise<void> {
    const refusal = executionRefusalReason({
        execute: EXECUTE,
        confirm: CONFIRM,
        targetProjectId: TARGET_PROJECT,
    });
    if (refusal) {
        console.error(`\n❌ ${refusal}\n`);
        process.exit(1);
    }

    console.log('\n🧹 고아 참조 정리');
    console.log(
        `   모드: ${EXECUTE ? '⚠ EXECUTE(실제 삭제)' : 'DRY-RUN(쓰기 없음)'}` +
            ` | 프로젝트: ${TARGET_PROJECT} | 기관: ${ONLY_ORG ?? '전체'}` +
            ` | 대상: ${ONLY_IDS ? ONLY_IDS.join(',') : '전체 고아'}${SKIP_BLOCKED ? ' | skip-blocked' : ''}\n`,
    );

    // 백업을 남겨야 하므로 문서 본문까지 읽는다.
    const scan = await scanOrphanReferences(db, { orgId: ONLY_ORG, includeDocumentData: true });
    console.log(`📇 살아있는 이용자: ${scan.aliveCount.toLocaleString()}명`);
    console.log(`🔎 고아 참조 문서: ${scan.hits.length.toLocaleString()}건\n`);

    const plan = planOrphanCleanup(scan, {
        skipBlocked: SKIP_BLOCKED,
        onlyBeneficiaryIds: ONLY_IDS,
    });
    printPlan(plan, scan.recoveredNames);

    const blockedInTargets = plan.targetBeneficiaryIds.filter(id => plan.blockedBeneficiaryIds.includes(id));
    if (blockedInTargets.length > 0) {
        console.log('ℹ️  활동기록·활동계획은 삭제하지 않습니다 (정산·사업 보고 증빙).');
        console.log('   위 ⚠ 표시 이용자는 배정 정보만 정리되고 기록은 그대로 남습니다.');
        console.log('   그 기록에는 이름이 비정규화되어 있어 화면에 ID 로 노출되지는 않습니다.\n');
    }

    const totalOps = countPlannedOperations(plan);
    if (totalOps === 0) {
        console.log('✅ 정리할 것이 없습니다.\n');
        return;
    }

    if (!EXECUTE) {
        console.log(`ℹ️  DRY-RUN 입니다. 쓰기 ${totalOps.toLocaleString()}건이 예정되어 있습니다.`);
        console.log(`   실제 적용: npm run cleanup:orphan-refs -- --execute --confirm=${TARGET_PROJECT}\n`);
        return;
    }

    // ── EXECUTE ── 쓰기 전에 백업부터.
    const backupFile = writeBackup(plan);
    console.log(`💾 백업 저장: ${backupFile}`);

    await applyPlan(plan);
    console.log(`✅ 정리 완료 — 쓰기 ${totalOps.toLocaleString()}건`);
    console.log('   진단을 다시 돌려 0건인지 확인하세요: npm run diagnose:orphan-refs\n');
}

main().catch(error => {
    console.error('❌ cleanup-orphan-beneficiary-refs 실패:', error);
    process.exit(1);
});
