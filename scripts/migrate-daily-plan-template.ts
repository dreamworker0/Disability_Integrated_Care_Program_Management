/**
 * 마이그레이션 스크립트: organization.dailyPlanTemplate → 서브컬렉션 dailyPlanTemplates
 *
 * 실행 방법:
 *   ts-node scripts/migrate-daily-plan-template.ts
 *
 * 필요 환경변수:
 *   GOOGLE_APPLICATION_CREDENTIALS=<service-account.json 경로>
 *   FIREBASE_PROJECT_ID=<프로젝트 ID>
 *
 * 동작:
 *  1. organizations 전체 조회
 *  2. dailyPlanTemplate 배열이 있는 기관 → 서브컬렉션 dailyPlanTemplates/{docId} 에 '기본형'으로 복사
 *  3. 해당 기관의 모든 beneficiaries 에 dailyPlanTemplateId 기록
 *  4. 이미 서브컬렉션이 존재하는 기관은 건너뜀
 */
// firebase-admin 14 + ESM 에서는 admin.firestore() 가 런타임에 존재하지 않는다 — 모듈러 API 사용
import { initializeApp } from 'firebase-admin/app';
import { getFirestore, FieldValue, type QueryDocumentSnapshot } from 'firebase-admin/firestore';

const PROJECT_ID = process.env.FIREBASE_PROJECT_ID;
if (!PROJECT_ID) throw new Error('FIREBASE_PROJECT_ID 환경변수가 설정되지 않았습니다.');

const app = initializeApp({ projectId: PROJECT_ID });
const db = getFirestore(app);

interface LegacySlot {
  id: string;
  name: string;
  startTime: string;
  endTime: string;
}

async function migrate() {
  console.log('🚀 하루 계획틀 마이그레이션 시작...\n');

  const orgsSnap = await db.collection('organizations').get();
  let migratedOrgs = 0;
  let skippedOrgs = 0;
  let totalBeneficiaries = 0;

  for (const orgDoc of orgsSnap.docs) {
    const orgId = orgDoc.id;
    const data = orgDoc.data();
    const slots: LegacySlot[] = data.dailyPlanTemplate ?? [];

    // 기존 데이터가 없으면 건너뜀
    if (!slots || slots.length === 0) {
      console.log(`⏭  [${orgId}] dailyPlanTemplate 없음 — 건너뜀`);
      skippedOrgs++;
      continue;
    }

    // 이미 서브컬렉션이 있으면 건너뜀
    const existingSubCol = await db
      .collection('organizations')
      .doc(orgId)
      .collection('dailyPlanTemplates')
      .limit(1)
      .get();

    if (!existingSubCol.empty) {
      console.log(`⏭  [${orgId}] 이미 마이그레이션됨 — 건너뜀`);
      skippedOrgs++;
      continue;
    }

    // 서브컬렉션에 '기본형' 문서 생성
    const tmplRef = await db
      .collection('organizations')
      .doc(orgId)
      .collection('dailyPlanTemplates')
      .add({
        label: '기본형',
        slots,
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });

    const templateId = tmplRef.id;
    console.log(`✅ [${orgId}] '기본형' 계획틀 생성 (templateId: ${templateId})`);

    // 해당 기관의 이용자에게 dailyPlanTemplateId 부여
    const benSnap = await db
      .collection('beneficiaries')
      .where('orgId', '==', orgId)
      .get();

    const batch = db.batch();
    benSnap.docs.forEach((benDoc: QueryDocumentSnapshot) => {
      if (!benDoc.data().dailyPlanTemplateId) {
        batch.update(benDoc.ref, {
          dailyPlanTemplateId: templateId,
          updatedAt: FieldValue.serverTimestamp(),
        });
      }
    });
    await batch.commit();

    console.log(`   → ${benSnap.size}명의 이용자에게 계획틀 연결 완료`);
    totalBeneficiaries += benSnap.size;
    migratedOrgs++;
  }

  console.log('\n=== 마이그레이션 완료 ===');
  console.log(`✅ 마이그레이션된 기관: ${migratedOrgs}개`);
  console.log(`⏭  건너뛴 기관: ${skippedOrgs}개`);
  console.log(`👥 연결된 이용자: ${totalBeneficiaries}명`);
}

migrate().catch(err => {
  console.error('❌ 마이그레이션 실패:', err);
  process.exit(1);
});
