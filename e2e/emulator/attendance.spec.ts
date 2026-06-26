/**
 * 활동기록관리 개별 편집의 "출결·등하원" 기능 E2E — 에뮬레이터.
 *  (1) 결석 토글+사유 저장 → timeSlot 없는 absent 레코드 1건 생성
 *  (2) 같은 날 출석 토글+등원/하원 저장 → 동일 daily 레코드가 completed+시간으로 전환(중복 없음)
 */
import { test, expect, type Page } from '@playwright/test';
import { signInAs } from './helpers';
import { ORG_ID, E2E_PROJECT_ID, AUTH_EMULATOR_HOST, FIRESTORE_EMULATOR_HOST } from './constants';

const BEN_ID = 'e2e-ben-1'; // 홍길동 (seed)

// 현재 달의 평일 날짜 하나 (달력 기본 뷰 = 현재 달)
const now = new Date();
function weekdayInCurrentMonth(): string {
  const d = new Date(now.getFullYear(), now.getMonth(), 15);
  while (d.getDay() === 0 || d.getDay() === 6) d.setDate(d.getDate() + 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
const DATE = weekdayInCurrentMonth();

// firebase-admin 으로 Firestore 직접 검증
let adminDb: import('firebase-admin/firestore').Firestore;

test.beforeAll(async () => {
  process.env.FIREBASE_AUTH_EMULATOR_HOST = AUTH_EMULATOR_HOST;
  process.env.FIRESTORE_EMULATOR_HOST = FIRESTORE_EMULATOR_HOST;
  const { initializeApp, getApps } = await import('firebase-admin/app');
  const { getFirestore } = await import('firebase-admin/firestore');
  const app = getApps()[0] ?? initializeApp({ projectId: E2E_PROJECT_ID });
  adminDb = getFirestore(app);
});

/** 해당 날짜의 timeSlot 없는(daily) 활동기록을 조회 */
async function getDailyRecords(date: string) {
  const snap = await adminDb.collection('activityRecords')
    .where('orgId', '==', ORG_ID)
    .where('beneficiaryId', '==', BEN_ID)
    .where('date', '==', date)
    .get();
  return snap.docs.map(d => d.data()).filter(d => !d.timeSlot);
}

async function gotoWithRetry(page: Page, path: string): Promise<void> {
  for (let i = 1; ; i++) {
    try { await page.goto(path); return; }
    catch (e) { if (i < 3 && String(e).includes('ERR_ABORTED')) { await page.waitForTimeout(1000); continue; } throw e; }
  }
}

test('개별 편집 출결: 결석 저장 → 등하원 전환 (daily 레코드 1건 유지)', async ({ page }) => {
  const consoleErrors: string[] = [];
  page.on('console', m => { if (m.type() === 'error') consoleErrors.push(m.text()); });
  page.on('pageerror', e => consoleErrors.push(String(e)));

  await signInAs(page, 'admin');
  await gotoWithRetry(page, '/admin/activity-records');
  await expect(page.getByRole('heading', { name: '활동기록 관리' })).toBeVisible({ timeout: 20000 });

  // 해당 날짜 셀 내부의 홍길동 칩을 직접 클릭 → 모달 열림
  const cell = page.getByRole('button', { name: `${DATE} 활동 기록 추가` });
  await cell.getByRole('button', { name: /홍길동/ }).click();
  await page.getByRole('button', { name: '수정', exact: true }).click();

  await expect(page.getByRole('heading', { name: '출결 · 등하원' })).toBeVisible({ timeout: 15000 });

  // ── (1) 결석 ──────────────────────────────────────────────
  await page.getByRole('button', { name: '결석', exact: true }).click();
  await page.getByLabel('결석 사유').fill('가족 행사');
  await page.getByRole('button', { name: '결석 저장' }).click();

  await expect.poll(async () => {
    const daily = await getDailyRecords(DATE);
    return daily.length === 1 && daily[0].status === 'absent' && daily[0].specialNote === '가족 행사'
      ? 'ok' : `${JSON.stringify(daily)} | errors: ${consoleErrors.join(' ;; ')}`;
  }, { timeout: 15000 }).toBe('ok');

  // ── (2) 출석(등하원)으로 전환 ────────────────────────────────
  await page.getByRole('button', { name: '출석(등하원)' }).click();
  await page.getByLabel('등원 시간').fill('09:05');
  await page.getByLabel('하원 시간').fill('17:40');
  await page.getByRole('button', { name: '등하원 저장' }).click();

  // 동일 daily 레코드가 1건 유지된 채 completed+시간으로 전환(중복 없음)
  await expect.poll(async () => {
    const daily = await getDailyRecords(DATE);
    return daily.length === 1
      && daily[0].status === 'completed'
      && daily[0].startTime === '09:05'
      && daily[0].endTime === '17:40'
      ? 'ok' : `${JSON.stringify(daily)} | errors: ${consoleErrors.join(' ;; ')}`;
  }, { timeout: 15000 }).toBe('ok');
});
