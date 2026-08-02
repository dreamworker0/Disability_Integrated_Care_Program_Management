/**
 * 컬렉션 문서 수 조회 (npm run db-count).
 *
 * "이 기능이 운영에서 실제로 쓰이고 있나?" 를 판단할 때 쓴다 — 스키마를 좁히거나
 * 저장 형상을 바꾸거나 App Check 를 강제하기 전에, 영향받는 문서가 0건인지 확인하는 용도다.
 * (2026-08-02 에 voucherPayments·activityPlans·orders 를 세 번 따로 세느라 만들었다.)
 *
 * **집계 쿼리(count)만 쓴다 — 문서 본문을 읽지 않는다.** 따라서 개인정보에 닿지 않고,
 * 수천 건이어도 읽기 비용이 문서 수에 비례하지 않는다. db-export 와 달리 파일도 남기지 않는다.
 *
 * 실행:
 *   npm run db-count                    # 기본 목록
 *   npm run db-count -- orders payments  # 지정한 컬렉션만
 *
 * 인증: gcloud ADC. 대상 프로젝트 고정·자격증명 대조는 scripts/lib/adminApp.ts 가 담당한다.
 */
import { getFirestore } from 'firebase-admin/firestore';
import { initAdminApp } from './lib/adminApp';

const db = getFirestore(initAdminApp());

/** 인자가 없을 때 세는 컬렉션. 다기관 격리 필드가 섞여 있어 여기서는 전체 건수만 본다. */
const DEFAULT_COLLECTIONS = [
    'organizations',
    'users',
    'beneficiaries',
    'programs',
    'groups',
    'classMatchings',
    'activityPlans',
    'activityRecords',
    'voucherPayments',
    'orders',
    'payments',
    'notifications',
];

async function main(): Promise<void> {
    const requested = process.argv.slice(2).filter(a => !a.startsWith('-'));
    const collections = requested.length > 0 ? requested : DEFAULT_COLLECTIONS;

    console.log(`\n📊 문서 수 (집계 쿼리 — 본문 미조회)\n`);

    let failures = 0;
    for (const name of collections) {
        try {
            const snap = await db.collection(name).count().get();
            const n = snap.data().count;
            console.log(`   ${n === 0 ? '·' : '●'} ${name.padEnd(20)} ${String(n).padStart(7)}`);
        } catch (error) {
            failures++;
            const message = error instanceof Error ? error.message : String(error);
            console.log(`   ✗ ${name.padEnd(20)} 조회 실패: ${message}`);
        }
    }

    console.log('');
    if (failures > 0) process.exit(1);
}

main().catch(error => {
    console.error('❌ db-count 실패:', error);
    process.exit(1);
});
