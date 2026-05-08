import * as admin from 'firebase-admin';

// 실행 전 주의: 서비스 계정 키(serviceAccountKey.json) 환경 변수 설정 필요
// export GOOGLE_APPLICATION_CREDENTIALS="path/to/serviceAccountKey.json"

if (require.main === module) {
  admin.initializeApp({
    credential: admin.credential.applicationDefault()
  });

  const db = admin.firestore();

  async function migratePrograms() {
    const snap = await db.collection('programs').get();
    let updated = 0;
    const batch = db.batch();

    for (const doc of snap.docs) {
      const data = doc.data();
      let needsUpdate = false;

      if (data.midCategory === undefined) {
        data.midCategory = '';
        needsUpdate = true;
      }
      if (data.isActive === undefined) {
        data.isActive = true;
        needsUpdate = true;
      }

      if (needsUpdate) {
        batch.update(doc.ref, { 
          midCategory: data.midCategory,
          isActive: data.isActive
        });
        updated++;
      }
    }

    if (updated > 0) {
      await batch.commit();
      console.log(`Updated ${updated} legacy programs.`);
    } else {
      console.log('No legacy programs needed migration.');
    }
  }

  async function migrateBeneficiaries() {
    const snap = await db.collection('beneficiaries').get();
    let updated = 0;
    const batch = db.batch();

    for (const doc of snap.docs) {
      const data = doc.data();
      let needsUpdate = false;

      if (data.isActive === undefined) {
        data.isActive = true;
        needsUpdate = true;
      }
      if (!Array.isArray(data.assignedStaffUids)) {
        data.assignedStaffUids = [];
        needsUpdate = true;
      }
      
      // Zod 검증에서 number union (132 | 176)을 기대하지만 문자열로 저장된 경우
      if (typeof data.allottedHours === 'string') {
        data.allottedHours = Number(data.allottedHours);
        if (data.allottedHours !== 132 && data.allottedHours !== 176) {
          data.allottedHours = 132; // 기본값
        }
        needsUpdate = true;
      }

      if (needsUpdate) {
        batch.update(doc.ref, { 
          isActive: data.isActive,
          assignedStaffUids: data.assignedStaffUids,
          allottedHours: data.allottedHours
        });
        updated++;
      }
    }

    if (updated > 0) {
      await batch.commit();
      console.log(`Updated ${updated} legacy beneficiaries.`);
    } else {
      console.log('No legacy beneficiaries needed migration.');
    }
  }

  async function runAll() {
    console.log('Starting data migration...');
    try {
      await migratePrograms();
      await migrateBeneficiaries();
      console.log('Migration completed successfully.');
    } catch (e) {
      console.error('Migration failed:', e);
    }
  }

  runAll();
}
