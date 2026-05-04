/**
 * 일회성 정리 스크립트: 잘못 저장된 voucherPayments 삭제
 *
 * 2월 데이터를 업로드했으나 yearMonth가 "2026-05"로 저장된 문서를 삭제.
 * (approvedAt은 "2026-02-xx"이지만 yearMonth가 "2026-05"인 문서 대상)
 *
 * 사용법:
 *   npx ts-node scripts/deleteWrongVoucherPayments.ts
 */
import { initializeApp, cert, ServiceAccount } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import * as path from 'path';
import * as fs from 'fs';

const keyPath =
    process.env.GOOGLE_APPLICATION_CREDENTIALS ||
    path.resolve(__dirname, '../serviceAccountKey.json');

let app;
try {
    const serviceAccountStr = fs.readFileSync(keyPath, 'utf-8');
    const serviceAccount = JSON.parse(serviceAccountStr) as ServiceAccount;
    app = initializeApp({ credential: cert(serviceAccount) });
} catch {
    app = initializeApp();
}

const db = getFirestore(app);

const TARGET_YEAR_MONTH = '2026-05';   // 잘못 저장된 월
const TARGET_ORG_ID     = 'v20wtHE7BXrY0yfq29yL';  // 기관 ID
const BATCH_SIZE        = 400;         // Firestore writeBatch 안전 한도

async function deleteBadVouchers() {
    console.log('=== voucherPayments 잘못 저장 데이터 삭제 시작 ===\n');
    console.log(`  대상 조건: orgId = ${TARGET_ORG_ID}, yearMonth = ${TARGET_YEAR_MONTH}\n`);

    // 전체 조회
    const snap = await db
        .collection('voucherPayments')
        .where('orgId', '==', TARGET_ORG_ID)
        .where('yearMonth', '==', TARGET_YEAR_MONTH)
        .get();

    if (snap.empty) {
        console.log('  삭제 대상 문서가 없습니다. 이미 삭제되었거나 조건이 맞지 않습니다.');
        return;
    }

    console.log(`  삭제 대상: ${snap.size}건`);

    // 샘플 5건 출력
    console.log('\n  [샘플 확인]');
    snap.docs.slice(0, 5).forEach((d, i) => {
        const data = d.data();
        console.log(`  ${i + 1}. ${data.beneficiaryName} | approvedAt: ${data.approvedAt} | yearMonth: ${data.yearMonth} | ${data.amount?.toLocaleString()}원`);
    });
    console.log('');

    // 배치 삭제
    let deleted = 0;
    const docs = snap.docs;

    for (let i = 0; i < docs.length; i += BATCH_SIZE) {
        const chunk = docs.slice(i, i + BATCH_SIZE);
        const batch = db.batch();
        chunk.forEach(d => batch.delete(d.ref));
        await batch.commit();
        deleted += chunk.length;
        console.log(`  진행: ${deleted} / ${docs.length}건 삭제 완료`);
    }

    console.log(`\n=== 삭제 완료: 총 ${deleted}건 ===`);
    console.log('\n다음 단계: 바우처 결제 업로드 화면에서 2월 엑셀 파일을 다시 올려주세요.');
}

deleteBadVouchers().catch(console.error);
