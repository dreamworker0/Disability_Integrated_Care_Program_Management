// firebase-admin 14 + ESM 에서는 admin.apps / admin.firestore() 가 런타임에 존재하지 않는다 —
// 모듈러 API 를 쓴다.
import { initializeApp, getApps, type App } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import dotenv from 'dotenv';
import { initAdminApp } from './lib/adminApp';

dotenv.config();

// Firebase Admin 초기화 (로컬 에뮬레이터 자동 대응)
//
// ⚠️ 분기 기준이 GOOGLE_APPLICATION_CREDENTIALS 의 존재 여부라는 점에 주의한다.
//    그 변수가 머신에 상시 설정돼 있으면 에뮬레이터를 의도했어도 **항상 프로덕션 분기**를 탄다.
//    에뮬레이터를 원하면 FIRESTORE_EMULATOR_HOST 를 직접 설정하거나 그 변수를 해제한다.
//    프로덕션 분기는 initAdminApp 이 projectId 를 고정하고 자격증명 불일치 시 중단한다.
function resolveApp(): App {
  const existing = getApps();
  if (existing.length) return existing[0];
  try {
    if (!process.env.GOOGLE_APPLICATION_CREDENTIALS) {
      process.env.FIRESTORE_EMULATOR_HOST = '127.0.0.1:8080';
      const app = initializeApp({ projectId: 'demo-project' });
      console.log('ℹ️ 로컬 Firestore 에뮬레이터에 연결되었습니다 (demo-project).');
      return app;
    }
    const app = initAdminApp();
    console.log('ℹ️ 프로덕션 Firestore 데이터베이스에 연결되었습니다.');
    return app;
  } catch (error) {
    console.error('❌ Firebase Admin 초기화 실패:', error);
    process.exit(1);
  }
}

const db = getFirestore(resolveApp());

async function main() {
  console.log('🔄 기존 당사자(이용자) 히스토리 데이터 마이그레이션 시작...');
  
  const beneficiariesRef = db.collection('beneficiaries');
  const snapshot = await beneficiariesRef.get();
  
  if (snapshot.empty) {
    console.log('ℹ️ 마이그레이션 대상 당사자가 존재하지 않습니다.');
    return;
  }
  
  console.log(`📊 전체 조회된 당사자 수: ${snapshot.size}명`);
  
  let successCount = 0;
  let skipCount = 0;
  let errorCount = 0;
  
  const now = new Date();
  const currentYM = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  
  for (const doc of snapshot.docs) {
    const data = doc.data();
    const name = data.name || '이름 없음';
    
    // 멱등성 유지: 이미 history 필드가 존재하고 데이터가 들어있는 경우 스킵
    if (data.history && Array.isArray(data.history) && data.history.length > 0) {
      console.log(`⏭️  [스킵] ${name} (ID: ${doc.id}) - 이미 히스토리 데이터가 존재합니다.`);
      skipCount++;
      continue;
    }
    
    try {
      // appliedYearMonth 결정 로직
      let appliedYearMonth = currentYM;
      
      if (data.registrationDate && typeof data.registrationDate === 'string' && data.registrationDate.length >= 7) {
        appliedYearMonth = data.registrationDate.substring(0, 7);
      } else if (data.createdAt) {
        // serverTimestamp이거나 Timestamp 객체인 경우 처리
        let createdDate: Date | null = null;
        if (typeof data.createdAt.toDate === 'function') {
          createdDate = data.createdAt.toDate();
        } else if (data.createdAt._seconds) {
          createdDate = new Date(data.createdAt._seconds * 1000);
        } else if (typeof data.createdAt === 'string') {
          createdDate = new Date(data.createdAt);
        }
        
        if (createdDate && !isNaN(createdDate.getTime())) {
          appliedYearMonth = `${createdDate.getFullYear()}-${String(createdDate.getMonth() + 1).padStart(2, '0')}`;
        }
      }
      
      const initialHistory = [{
        appliedYearMonth: appliedYearMonth,
        allottedHours: data.allottedHours !== undefined ? Number(data.allottedHours) : 132,
        cityHours: data.cityHours !== undefined && data.cityHours !== null ? Number(data.cityHours) : null,
        isActive: data.isActive !== false,
        updatedAt: now.toISOString(),
        reason: '최초 시스템 등록 (마이그레이션)'
      }];
      
      await beneficiariesRef.doc(doc.id).update({
        history: initialHistory
      });
      
      console.log(`✅ [성공] ${name} (ID: ${doc.id}) -> 최초 히스토리 (${appliedYearMonth} 적용분) 생성 완료.`);
      successCount++;
    } catch (err) {
      console.error(`❌ [에러] ${name} (ID: ${doc.id}) 마이그레이션 중 오류 발생:`, err);
      errorCount++;
    }
  }
  
  console.log('\n==================================================');
  console.log('🎉 마이그레이션 작업이 완료되었습니다.');
  console.log(`- 전체 대상: ${snapshot.size}명`);
  console.log(`- 성공: ${successCount}명`);
  console.log(`- 스킵: ${skipCount}명`);
  console.log(`- 실패: ${errorCount}명`);
  console.log('==================================================');
}

main().catch((error) => {
  console.error('❌ 마이그레이션 스크립트 실행 실패:', error);
  process.exit(1);
});
