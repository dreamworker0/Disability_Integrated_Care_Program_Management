/**
 * 정리 스크립트 — 화면 편의로 만들어져 내용 없이 저장된 문서 잔재 제거
 *
 * ## 배경
 *
 * 두 화면이 "일단 만들어 두는" 껍데기 문서를 서버에 기록하고 있었다. 그 문서들은
 * 나중에 삭제 가드·출력 점검·집계에서 실제 데이터처럼 세어져 가짜 경고를 만들었다.
 * 만드는 쪽은 이미 막았고(아래 target 별 설명 참고), 이 스크립트는 그 이전에
 * 쌓인 잔재만 정리한다.
 *
 * ## 대상 (--target)
 *
 *   activityRecords  활동기록 모달의 일괄 완료가 손대지 않은 시간대까지 만들던 빈 기록.
 *                    status:'hidden' tombstone 은 **지우지 않는다** — "이 슬롯을 숨겼다"는
 *                    사용자 의도를 담고 있어서, 지우면 숨긴 슬롯이 화면에 되살아난다.
 *                    'pending_review'(검토 대기)·'absent'(결석)도 그 자체가 사실이라 보존.
 *
 *   classMatchings   반별 매칭 화면이 미배정 이용자 전원에게 만들던 빈 매칭
 *                    (group·담당자·사유가 모두 빈 문서). 화면은 이 문서 없이도
 *                    미배정 영역을 그리므로 지워도 표시에 변화가 없다.
 *
 * ## 먼저 배포할 것
 *
 * 껍데기를 **만드는 쪽**의 수정이 배포되기 전에 정리부터 하면, 사용자가 화면을 쓰는
 * 즉시 같은 문서가 다시 쌓인다. 반드시 앱 배포가 끝난 뒤에 실행한다.
 *
 * ## 실행
 *
 *   # ① 에뮬레이터 드라이런 (기본 — 아무 설정 없이)
 *   npx tsx scripts/cleanup-empty-records.ts --target=activityRecords
 *
 *   # ② 운영 드라이런 — 기관 하나부터 (백업 먼저: npm run db-export)
 *   #    gcloud ADC 사용 시:
 *   npx tsx scripts/cleanup-empty-records.ts --target=classMatchings --org=<orgId> --prod
 *   #    서비스 계정 키 사용 시(--prod 불필요):
 *   GOOGLE_APPLICATION_CREDENTIALS=<sa.json> \
 *     npx tsx scripts/cleanup-empty-records.ts --target=classMatchings --org=<orgId>
 *
 *   # ③ 운영 실제 삭제
 *   FIREBASE_MIGRATION_PROD_CONFIRM=YES \
 *     npx tsx scripts/cleanup-empty-records.ts --target=classMatchings --org=<orgId> --prod --execute
 *
 *   --target   activityRecords | classMatchings (필수)
 *   --org      특정 기관만 (권장: 소수 기관부터 --execute 검증 후 전체)
 *   --month    특정 월(YYYY-MM)만
 *   --prod     운영 프로젝트를 대상으로 한다 (gcloud ADC 를 쓸 때 필요).
 *              GOOGLE_APPLICATION_CREDENTIALS 를 지정했다면 생략해도 된다.
 *   --execute  실제 삭제 수행. 없으면 드라이런(쓰기 없음)
 *
 * 어느 쪽을 향하는지는 시작 로그로 확인한다 —
 * `🧪 에뮬레이터 모드` 또는 `🔗 대상 프로젝트: disability-integrated-care`.
 *
 * --execute 시 삭제 대상 원본 전체를 `backups/` 아래 JSON 으로 먼저 저장한다(롤백 보조).
 * `backups/` 는 .gitignore 에 있어 운영 문서가 저장소로 새지 않는다.
 */
import { getFirestore, type DocumentData, type Query, type QueryDocumentSnapshot } from 'firebase-admin/firestore';
import { initAdminApp } from './lib/adminApp';
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

function getArg(name: string): string | undefined {
  const prefix = `--${name}=`;
  const hit = process.argv.find(a => a.startsWith(prefix));
  return hit ? hit.slice(prefix.length) : undefined;
}
const hasFlag = (name: string) => process.argv.includes(`--${name}`);

/** 문자열 필드에 사람이 넣은 내용이 있는지 */
const hasText = (v: unknown): boolean => typeof v === 'string' && v.trim() !== '';

/**
 * createdAt 을 ISO 문자열로 — 이 저장소는 컬렉션마다 저장 형상이 다르다.
 * classMatchings 는 'YYYY-MM-DD' 문자열(toLocalDateStr), activityRecords 는
 * Firestore Timestamp 다. 판정 불가면 undefined.
 */
function toIsoStamp(v: unknown): string | undefined {
  if (typeof v === 'string' && v.trim()) return v.trim();
  if (v && typeof v === 'object' && typeof (v as { toDate?: unknown }).toDate === 'function') {
    return (v as { toDate: () => Date }).toDate().toISOString();
  }
  return undefined;
}

interface CleanupTarget {
  collection: string;
  /** 이 컬렉션의 조직 격리 필드 이름 (컬렉션마다 다르다) */
  orgField: 'orgId' | 'organizationId';
  /** 문서에서 월(YYYY-MM)을 뽑는다 — --month 필터와 분포 출력용 */
  monthOf: (data: DocumentData) => string;
  /** 지워도 되는 껍데기인지 */
  isEmpty: (data: DocumentData) => boolean;
  description: string;
}

const TARGETS: Record<string, CleanupTarget> = {
  activityRecords: {
    collection: 'activityRecords',
    orgField: 'orgId',
    monthOf: d => String(d.date ?? '').slice(0, 7),
    description: '내용 없이 저장된 활동기록',
    isEmpty: d => {
      // 검토 대기·결석·숨김은 그 자체가 의미를 가진 상태다 — 건드리지 않는다.
      if (d.status && d.status !== 'completed') return false;
      const contentFields = [
        'programCategory', 'supportContent', 'specialNote', 'activityNote',
        'bodyTemp', 'substituteStaffId', 'substituteStaffName', 'substituteStaffNameOverride',
      ];
      return contentFields.every(f => !hasText(d[f]));
    },
  },
  classMatchings: {
    collection: 'classMatchings',
    orgField: 'organizationId',
    monthOf: d => String(d.yearMonth ?? ''),
    description: '반·담당자·사유가 모두 빈 반별 매칭',
    isEmpty: d => {
      const staffIds = Array.isArray(d.staffIds) ? d.staffIds : [];
      return !hasText(d.group)
        && !hasText(d.staffId)
        && staffIds.length === 0
        && !hasText(d.staffNameOverride)
        && !hasText(d.reasonForReducedHours);
    },
  },
};

const TARGET_KEY = getArg('target');
const target = TARGET_KEY ? TARGETS[TARGET_KEY] : undefined;
if (!target) {
  console.error(`\n🛑 --target 을 지정하세요: ${Object.keys(TARGETS).join(' | ')}\n`);
  process.exit(1);
}

const ONLY_ORG = getArg('org');
const ONLY_MONTH = getArg('month');
const EXECUTE = hasFlag('execute');

// 운영 대상 판정: 서비스 계정 키(GOOGLE_APPLICATION_CREDENTIALS)를 지정했거나,
// gcloud ADC 를 쓰면서 --prod 를 명시했을 때. ADC 는 환경변수를 남기지 않으므로
// (db-count 등 이 저장소의 조회 스크립트가 쓰는 방식) 키 파일 유무만 보면
// ADC 사용자가 운영을 겨냥하고도 조용히 에뮬레이터에 붙는다.
const isProduction = !!process.env.GOOGLE_APPLICATION_CREDENTIALS || hasFlag('prod');
if (isProduction && EXECUTE && process.env.FIREBASE_MIGRATION_PROD_CONFIRM !== 'YES') {
  console.error('\n🛑 운영 데이터 삭제가 감지되었습니다.');
  console.error('   FIREBASE_MIGRATION_PROD_CONFIRM=YES 를 함께 전달해 2차 컨펌하세요.');
  console.error('   실행 전 백업: npm run db-export\n');
  process.exit(1);
}
if (!isProduction) {
  // 자격증명도 --prod 도 없으면 에뮬레이터로 간다 (migrate-template 과 동일한 기본값)
  process.env.FIRESTORE_EMULATOR_HOST ??= '127.0.0.1:8080';
  process.env.FIREBASE_PROJECT_ID ??= 'demo-project';
}

// projectId 고정 + 자격증명 프로젝트 대조는 initAdminApp 이 담당한다.
const db = getFirestore(initAdminApp());

const BATCH_LIMIT = 450; // Firestore 배치 상한(500) 여유
const PAGE_SIZE = 1000;

async function main(): Promise<void> {
  console.log(`\n🧹 ${target!.description} 정리 — ${EXECUTE ? '🔴 LIVE (실제 삭제)' : '🔵 DRY-RUN (쓰기 없음)'}`);
  console.log(`   컬렉션  : ${target!.collection}`);
  if (ONLY_ORG) console.log(`   대상 기관: ${ONLY_ORG}`);
  if (ONLY_MONTH) console.log(`   대상 월  : ${ONLY_MONTH}`);

  const baseQuery = (): Query => {
    const col = db.collection(target!.collection);
    const scoped = ONLY_ORG ? col.where(target!.orgField, '==', ONLY_ORG) : col;
    return scoped.orderBy('__name__').limit(PAGE_SIZE);
  };

  const victims: { id: string; data: DocumentData }[] = [];
  let scanned = 0;
  let cursor: QueryDocumentSnapshot | undefined;

  // 커서 페이징 — 전체를 한 번에 메모리에 올리지 않는다.
  for (;;) {
    const page = cursor ? await baseQuery().startAfter(cursor).get() : await baseQuery().get();
    if (page.empty) break;
    for (const doc of page.docs) {
      scanned++;
      const data = doc.data();
      if (ONLY_MONTH && target!.monthOf(data) !== ONLY_MONTH) continue;
      if (target!.isEmpty(data)) victims.push({ id: doc.id, data });
    }
    cursor = page.docs[page.docs.length - 1];
    if (page.size < PAGE_SIZE) break;
  }

  console.log(`\n   스캔: ${scanned}건 / 삭제 대상: ${victims.length}건`);

  if (victims.length === 0) {
    console.log('   ✅ 정리할 문서가 없습니다.\n');
    return;
  }

  // 기관·월별 분포를 보여 준다 — 예상 밖의 기관이 섞였으면 여기서 멈출 수 있다.
  const byOrg = new Map<string, number>();
  for (const v of victims) {
    const org = v.data[target!.orgField] ?? `(${target!.orgField} 없음)`;
    const key = `${org} / ${target!.monthOf(v.data) || '(월 없음)'}`;
    byOrg.set(key, (byOrg.get(key) ?? 0) + 1);
  }
  console.log('\n   기관 / 월별 분포:');
  for (const [key, n] of [...byOrg.entries()].sort()) console.log(`     ${key.padEnd(44)} ${n}건`);

  // 문서가 **언제 만들어졌는지** 함께 보여 준다. 월 필드(yearMonth·date)는 "어느 달의
  // 데이터인가"일 뿐 "언제 입력했는가"가 아니라서, 둘을 혼동하면 최근 작업물을 지우는
  // 것처럼 보인다. 삭제 판단은 내용(isEmpty)으로 하지만, 확인은 이 값으로 한다.
  const stamps = victims
    .map(v => toIsoStamp(v.data.createdAt))
    .filter((s): s is string => !!s)
    .sort();
  console.log('\n   생성 시각(createdAt):');
  if (stamps.length === 0) {
    console.log('     (기록 없음 — 이 문서들에는 createdAt 이 없다)');
  } else {
    console.log(`     가장 오래된 것: ${stamps[0]}`);
    console.log(`     가장 최근 것  : ${stamps[stamps.length - 1]}`);
    if (stamps.length < victims.length) {
      console.log(`     (${victims.length - stamps.length}건은 createdAt 없음)`);
    }
  }

  if (!EXECUTE) {
    console.log('\n   🔵 드라이런이라 아무것도 삭제하지 않았습니다. 실제 삭제는 --execute 를 붙이세요.\n');
    return;
  }

  // 삭제 전 원본 백업 (backups/ 는 .gitignore 대상)
  const stamp = new Date().toISOString().replace(/[-:]/g, '').slice(0, 15);
  const backupDir = join(process.cwd(), 'backups');
  mkdirSync(backupDir, { recursive: true });
  const backupPath = join(backupDir, `empty-${target!.collection}-${stamp}.json`);
  writeFileSync(backupPath, JSON.stringify(victims, null, 2), 'utf-8');
  console.log(`\n   💾 원본 백업: ${backupPath}`);

  let deleted = 0;
  for (let i = 0; i < victims.length; i += BATCH_LIMIT) {
    const batch = db.batch();
    for (const v of victims.slice(i, i + BATCH_LIMIT)) {
      batch.delete(db.collection(target!.collection).doc(v.id));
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
