// bulk-absence.spec.ts 전용 정리 — 별도 tsx 프로세스로 실행한다.
// (playwright 로더 컨텍스트에서 firebase-admin 을 import 하면 gaxios→uuid(ESM override)
//  require 링킹이 깨지므로, 시드처럼 자식 프로세스로 분리한다.)
//
// 스펙은 결석을 등록했다가 스스로 되돌리지만, 그 사이에서 실패하면 결석 기록이 남는다.
// 재시도(CI retries)는 같은 에뮬레이터 데이터를 다시 쓰므로, 남은 기록 때문에 "기존 기록 건너뜀"으로
// 등록할 날짜가 0이 되어 연쇄 실패하지 않도록 시작 전에 전용 이용자의 기록을 비운다.
// 전용 이용자(DEDICATED_GROUPS.bulkAbsence)만 건드리므로 다른 스펙과 경합하지 않는다.
import {
    AUTH_EMULATOR_HOST,
    FIRESTORE_EMULATOR_HOST,
    E2E_PROJECT_ID,
    ORG_ID,
    DEDICATED_GROUPS,
} from './constants';

async function main() {
    process.env.FIREBASE_AUTH_EMULATOR_HOST = AUTH_EMULATOR_HOST;
    process.env.FIRESTORE_EMULATOR_HOST = FIRESTORE_EMULATOR_HOST;

    const { initializeApp, getApps } = await import('firebase-admin/app');
    const { getFirestore } = await import('firebase-admin/firestore');
    const app = getApps()[0] ?? initializeApp({ projectId: E2E_PROJECT_ID });
    const db = getFirestore(app);

    const snap = await db
        .collection('activityRecords')
        .where('orgId', '==', ORG_ID)
        .where('beneficiaryId', '==', DEDICATED_GROUPS.bulkAbsence.beneficiary.id)
        .get();
    const batch = db.batch();
    snap.docs.forEach((d) => batch.delete(d.ref));
    await batch.commit();
}

main()
    .then(() => process.exit(0))
    .catch((err) => {
        console.error('[bulk-absence.setup] 실패:', err);
        process.exit(1);
    });
