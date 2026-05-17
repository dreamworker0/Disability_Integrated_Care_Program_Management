import admin from 'firebase-admin';
import dotenv from 'dotenv';

dotenv.config();

if (!admin.apps || admin.apps.length === 0) {
  try {
    admin.initializeApp({ credential: admin.credential.applicationDefault() });
  } catch (error) {
    console.error('❌ Firebase Admin 초기화 실패. gcloud auth application-default login 확인.', error);
    process.exit(1);
  }
}

const db = admin.firestore();

const DEPRECATED = [
  'vehicles',
  'reservations',
  'driveLogs',
  'fuelLogs',
  'hipassCards',
  'hipassCharges',
  'maintenanceRecords',
];

async function main() {
  console.log('📊 폐기 컬렉션 잔존 데이터 점검');
  console.log('═'.repeat(50));
  let totalDocs = 0;
  for (const name of DEPRECATED) {
    const snap = await db.collection(name).count().get();
    const count = snap.data().count;
    totalDocs += count;
    const marker = count === 0 ? '✅' : '⚠️ ';
    console.log(`${marker} ${name.padEnd(20)} ${count} docs`);
  }
  console.log('═'.repeat(50));
  if (totalDocs === 0) {
    console.log('✅ 잔존 데이터 없음 — 추가 정리 불필요.');
  } else {
    console.log(`⚠️  총 ${totalDocs}개 문서 남아있음 — 별도 정리 스크립트 검토 필요.`);
  }
  process.exit(0);
}

main().catch((err) => {
  console.error('실패:', err);
  process.exit(1);
});
