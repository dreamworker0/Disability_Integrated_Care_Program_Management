// firebase-admin 14 + ESM 에서는 admin.apps / admin.firestore() 같은 구 네임스페이스 API 가
// 런타임에 존재하지 않는다. 모듈러 API 를 쓴다.
import { getApps } from 'firebase-admin/app';
import { getFirestore, type QueryDocumentSnapshot } from 'firebase-admin/firestore';
import * as fs from 'fs';
import * as path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import { initAdminApp } from './lib/adminApp';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Firebase Admin 초기화 — projectId 를 고정하고 자격증명 불일치를 검사한다.
// (initAdminApp 이 없으면 GOOGLE_APPLICATION_CREDENTIALS 가 가리키는 다른 프로젝트를
//  그대로 덤프할 수 있다. scripts/lib/adminApp.ts 주석 참고)
const app = getApps().length ? getApps()[0] : initAdminApp();

const db = getFirestore(app);

// 백업할 대상 컬렉션 목록 (조직 핵심 데이터 — 컬렉션명은 .agent/rules/coding-conventions.md §3.3 대조표 기준)
// 주의: 서브컬렉션(예: organizations/{id}/cityHoursSettings)은 이 스크립트가 내려받지 않는다.
const TARGET_COLLECTIONS = [
  'organizations',
  'users',
  'beneficiaries',
  'groups',
  'classMatchings',
  'programs',
  'activityPlans',
  'activityRecords',
  'voucherPayments'
];

async function exportCollection(collectionName: string, outputDir: string) {
  const snapshot = await db.collection(collectionName).get();
  const data: Record<string, unknown> = {};

  snapshot.forEach((doc: QueryDocumentSnapshot) => {
    // Firestore Timestamp 등의 특수 타입 처리도 필요하다면 직렬화 처리를 추가할 수 있습니다.
    data[doc.id] = doc.data();
  });

  const filePath = path.join(outputDir, `${collectionName}.json`);
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf-8');
  console.log(`✅ [${collectionName}] ${snapshot.size}개의 문서를 추출했습니다.`);
}

async function main() {
  console.log('🔄 Firestore 데이터 백업 시작...');
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  const seedsDir = path.resolve(__dirname, '../seeds', timestamp);

  if (!fs.existsSync(seedsDir)) {
    fs.mkdirSync(seedsDir, { recursive: true });
  }

  for (const collection of TARGET_COLLECTIONS) {
    try {
      await exportCollection(collection, seedsDir);
    } catch (error) {
      console.error(`❌ [${collection}] 추출 중 오류 발생:`, error);
    }
  }

  console.log(`\n🎉 모든 백업이 완료되었습니다!\n백업 경로: ${seedsDir}`);
}

main().catch(console.error);
