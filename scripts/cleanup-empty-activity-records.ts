/**
 * 정리 스크립트 — 내용 없이 저장된 activityRecords 잔재 제거
 *
 * ## 배경
 *
 * 활동기록 모달의 [저장 및 닫기](useActivityRecordModal.handleSaveAll)가 화면의 모든
 * 시간대에 대해 기록을 만들던 시절, 사용자가 손대지 않은 슬롯까지 내용 없는 문서가
 * 저장됐다. 이 껍데기 문서는 나중에 두 곳에서 실제 활동처럼 세어졌다:
 *
 *   - 프로그램 삭제 가드(countProgramUsage) → "활동기록 N건에서 사용 중" 가짜 경고
 *   - 기록지 출력 점검(computeReportReadiness) → "기록은 있는데 반편성 없음" 오탐
 *
 * 만드는 쪽은 이미 막았다(계획 없는 슬롯은 기록을 만들지 않는다). 이 스크립트는
 * 그 이전에 쌓인 잔재만 정리한다.
 *
 * ## 삭제 대상 (모두 만족해야 함)
 *
 *   - status 가 'completed' 또는 없음  (pending_review = 검토 대기 중인 진짜 작업물,
 *                                      absent = 결석이라는 확정된 사실, 둘 다 보존)
 *   - programCategory / supportContent / specialNote 가 모두 비어 있음
 *   - 대체인력·체온 등 부가 입력 흔적도 없음 (사용자가 뭔가 입력한 문서는 남긴다)
 *
 * status:'hidden' tombstone 은 **삭제하지 않는다** — "이 슬롯을 숨겼다"는 사용자 의도를
 * 담고 있어서, 지우면 숨긴 슬롯이 화면에 되살아난다. 집계에서 제외하는 것으로 충분하다.
 *
 * ## 실행
 *
 *   # ① 에뮬레이터 드라이런 (기본 — 아무 설정 없이)
 *   npx tsx scripts/cleanup-empty-activity-records.ts
 *
 *   # ② 운영 드라이런 — 기관 하나부터 (백업 먼저: npm run db-export)
 *   GOOGLE_APPLICATION_CREDENTIALS=<sa.json> \
 *     npx tsx scripts/cleanup-empty-activity-records.ts --org=<orgId>
 *
 *   # ③ 운영 실제 삭제
 *   GOOGLE_APPLICATION_CREDENTIALS=<sa.json> FIREBASE_MIGRATION_PROD_CONFIRM=YES \
 *     npx tsx scripts/cleanup-empty-activity-records.ts --org=<orgId> --execute
 *
 *   --org      특정 기관만 (권장: 소수 기관부터 --execute 검증 후 전체)
 *   --month    특정 월(YYYY-MM)만
 *   --execute  실제 삭제 수행. 없으면 드라이런(쓰기 없음)
 *
 * --execute 시 삭제 대상 원본 전체를 `backups/` 아래 JSON 으로 먼저 저장한다(롤백 보조).
 * `backups/` 는 .gitignore 에 있어 운영 문서가 저장소로 새지 않는다.
 */
import { getFirestore, type DocumentData } from 'firebase-admin/firestore';
import { initAdminApp } from './lib/adminApp';
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

function getArg(name: string): string | undefined {
  const prefix = `--${name}=`;
  const hit = process.argv.find(a => a.startsWith(prefix));
  return hit ? hit.slice(prefix.length) : undefined;
}
const hasFlag = (name: string) => process.argv.includes(`--${name}`);

const ONLY_ORG = getArg('org');
const ONLY_MONTH = getArg('month');
const EXECUTE = hasFlag('execute');

const isProduction = !!process.env.GOOGLE_APPLICATION_CREDENTIALS;
if (isProduction && EXECUTE && process.env.FIREBASE_MIGRATION_PROD_CONFIRM !== 'YES') {
  console.error('\n🛑 운영 데이터 삭제가 감지되었습니다.');
  console.error('   FIREBASE_MIGRATION_PROD_CONFIRM=YES 를 함께 전달해 2차 컨펌하세요.');
  console.error('   실행 전 백업: npm run db-export\n');
  process.exit(1);
}
if (!isProduction) {
  // 자격증명이 없으면 에뮬레이터로 간다 (템플릿과 동일한 기본값)
  process.env.FIRESTORE_EMULATOR_HOST ??= '127.0.0.1:8080';
  process.env.FIREBASE_PROJECT_ID ??= 'demo-project';
}

// projectId 고정 + 자격증명 프로젝트 대조는 initAdminApp 이 담당한다.
const db = getFirestore(initAdminApp());

const BATCH_LIMIT = 450; // Firestore 배치 상한(500) 여유

/** 사용자가 입력했을 수 있는 모든 내용 필드 — 하나라도 차 있으면 보존한다. */
const CONTENT_FIELDS = [
  'programCategory',
  'supportContent',
  'specialNote',
  'activityNote',
  'bodyTemp',
  'substituteStaffId',
  'substituteStaffName',
  'substituteStaffNameOverride',
] as const;

/** 내용이 하나도 없는 껍데기 기록인지 판정한다. */
export function isEmptyRecord(data: DocumentData): boolean {
  const status = data.status;
  // 검토 대기·결석·숨김은 그 자체가 의미를 가진 상태다 — 건드리지 않는다.
  if (status && status !== 'completed') return false;
  return CONTENT_FIELDS.every(f => {
    const v = data[f];
    return v === undefined || v === null || (typeof v === 'string' && v.trim() === '');
  });
}

async function main(): Promise<void> {
  console.log(`\n🧹 빈 활동기록 정리 — ${EXECUTE ? '🔴 LIVE (실제 삭제)' : '🔵 DRY-RUN (쓰기 없음)'}`);
  if (ONLY_ORG) console.log(`   대상 기관: ${ONLY_ORG}`);
  if (ONLY_MONTH) console.log(`   대상 월  : ${ONLY_MONTH}`);

  let ref = db.collection('activityRecords').orderBy('__name__').limit(1000) as FirebaseFirestore.Query;
  if (ONLY_ORG) ref = db.collection('activityRecords').where('orgId', '==', ONLY_ORG).orderBy('__name__').limit(1000);

  const victims: { id: string; data: DocumentData }[] = [];
  let scanned = 0;
  let cursor: FirebaseFirestore.QueryDocumentSnapshot | undefined;

  // 커서 페이징 — 전체를 한 번에 메모리에 올리지 않는다.
  for (;;) {
    const page = cursor ? await ref.startAfter(cursor).get() : await ref.get();
    if (page.empty) break;
    for (const doc of page.docs) {
      scanned++;
      const data = doc.data();
      if (ONLY_MONTH && !String(data.date ?? '').startsWith(ONLY_MONTH)) continue;
      if (isEmptyRecord(data)) victims.push({ id: doc.id, data });
    }
    cursor = page.docs[page.docs.length - 1];
    if (page.size < 1000) break;
  }

  console.log(`\n   스캔: ${scanned}건 / 삭제 대상: ${victims.length}건`);

  if (victims.length === 0) {
    console.log('   ✅ 정리할 문서가 없습니다.\n');
    return;
  }

  // 기관·월별 분포를 보여 준다 — 예상 밖의 기관이 섞였으면 여기서 멈출 수 있다.
  const byOrg = new Map<string, number>();
  for (const v of victims) {
    const key = `${v.data.orgId ?? '(orgId 없음)'} / ${String(v.data.date ?? '').slice(0, 7) || '(date 없음)'}`;
    byOrg.set(key, (byOrg.get(key) ?? 0) + 1);
  }
  console.log('\n   기관 / 월별 분포:');
  for (const [key, n] of [...byOrg.entries()].sort()) console.log(`     ${key.padEnd(40)} ${n}건`);

  if (!EXECUTE) {
    console.log('\n   🔵 드라이런이라 아무것도 삭제하지 않았습니다. 실제 삭제는 --execute 를 붙이세요.\n');
    return;
  }

  // 삭제 전 원본 백업 (backups/ 는 .gitignore 대상)
  const stamp = new Date().toISOString().replace(/[-:]/g, '').slice(0, 15);
  const backupDir = join(process.cwd(), 'backups');
  mkdirSync(backupDir, { recursive: true });
  const backupPath = join(backupDir, `empty-activity-records-${stamp}.json`);
  writeFileSync(backupPath, JSON.stringify(victims, null, 2), 'utf-8');
  console.log(`\n   💾 원본 백업: ${backupPath}`);

  let deleted = 0;
  for (let i = 0; i < victims.length; i += BATCH_LIMIT) {
    const batch = db.batch();
    for (const v of victims.slice(i, i + BATCH_LIMIT)) {
      batch.delete(db.collection('activityRecords').doc(v.id));
    }
    await batch.commit();
    deleted += Math.min(BATCH_LIMIT, victims.length - i);
    console.log(`   삭제 진행: ${deleted}/${victims.length}`);
    await new Promise(r => setTimeout(r, 100));
  }

  console.log(`\n   ✅ ${deleted}건 삭제 완료.\n`);
}

main().catch(err => {
  console.error('\n❌ 실패:', err);
  process.exit(1);
});
