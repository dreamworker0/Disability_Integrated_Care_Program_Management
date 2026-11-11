// 연속 결석 일괄 등록 → 되돌리기 E2E (실인증 + firestore.rules).
//
// 예전 e2e/bulk-absence.spec.ts(mock 스위트)는 로그인 화면을 띄울 수 없어 본문이
// `expect(true).toBe(true)` 뿐인 가짜 초록불이었다. 관리자 로그인이 필요한 화면이라 여기로 옮겼다.
//
// 검증하는 것:
//  1) 모달에서 이용인·기간·사유를 넣고 저장하면 기간 내 평일 수만큼 결석 처리된다(성공 토스트의 일수).
//  2) 그 기록이 실제로 Firestore 에 쓰였다 — 되돌리기 탭은 서버를 다시 조회(getDocs)해 지우고
//     지운 건수를 알려 주므로, 0건이 아니고 날짜당 같은 수(슬롯별 hidden + absent 1건)여야 한다.
//
// 공유 시드(홍길동/김이음)는 다른 스펙이 달력·기록지에서 읽으므로 건드리지 않고,
// 전용 반·이용자(DEDICATED_GROUPS.bulkAbsence)만 쓴다. 이 스펙이 만든 기록은 스스로 되돌린다.
import { test, expect } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { gotoWithRetry, signInAs } from './helpers';
import { DEDICATED_GROUPS } from './constants';

const BEN_NAME = DEDICATED_GROUPS.bulkAbsence.beneficiary.name;

const pad = (n: number) => String(n).padStart(2, '0');
const toYmd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const isWeekend = (d: Date) => d.getDay() === 0 || d.getDay() === 6;

/**
 * 당월 15일 이후 첫 평일부터 5일간(주말 포함 가능). 5일 연속이면 평일이 최소 3일이다.
 * 에뮬레이터에는 공휴일 문서(system/holidays)를 시드하지 않아 공휴일 제외는 일어나지 않는다.
 */
function absenceRange() {
    const now = new Date();
    const start = new Date(now.getFullYear(), now.getMonth(), 15);
    while (isWeekend(start)) start.setDate(start.getDate() + 1);
    const end = new Date(start);
    end.setDate(end.getDate() + 4);
    let weekdays = 0;
    for (const d = new Date(start); d <= end; d.setDate(d.getDate() + 1)) {
        if (!isWeekend(d)) weekdays++;
    }
    return { start: toYmd(start), end: toYmd(end), weekdays };
}

test.beforeAll(() => {
    // 이전 시도(재시도 포함)가 남긴 전용 이용자의 기록을 비운다 — bulk-absence.setup.ts 주석 참고.
    const setup = fileURLToPath(new URL('./bulk-absence.setup.ts', import.meta.url));
    execFileSync('npx', ['tsx', setup], { stdio: 'inherit', shell: true });
});

test('연속 결석을 일괄 등록하고, 되돌리기로 서버에 쓰인 기록을 지운다', async ({ page }) => {
    const { start, end, weekdays } = absenceRange();

    await signInAs(page, 'admin');
    await gotoWithRetry(page, '/admin/activity-records');
    await expect(page.getByRole('heading', { name: '활동기록 관리' })).toBeVisible({ timeout: 20000 });

    const openModal = page.getByRole('button', { name: '연속 결석 등록' });
    const dialog = page.getByRole('dialog', { name: '연속 결석 등록' });

    // ── 1. 등록 ──
    await openModal.click();
    await expect(dialog).toBeVisible({ timeout: 10000 });

    // 이용인 목록은 반편성(activeClients)이 로드돼야 채워진다 — selectOption 은 옵션이 생길 때까지 기다린다
    await dialog.getByLabel('이용인 선택').selectOption({ label: BEN_NAME });
    await dialog.getByLabel('시작일').fill(start);
    await dialog.getByLabel('종료일').fill(end);
    await dialog.getByRole('button', { name: '여행', exact: true }).click();
    await dialog.getByRole('button', { name: '다음', exact: true }).click();

    // 확인 단계: 기간 내 평일 수를 그대로 결석 처리 대상으로 잡았는지
    await expect(dialog.getByText('결석 등록 확인')).toBeVisible();
    await expect(dialog.getByText(new RegExp(`평일\\s*${weekdays}\\s*일을`))).toBeVisible();

    // '결석 등록' 이름의 버튼이 두 개다(상단 탭 + 확인 단계의 제출). 제출 버튼만 아이콘(svg)을 가진다.
    await dialog
        .getByRole('button', { name: '결석 등록', exact: true })
        .filter({ has: page.locator('svg') })
        .click();

    await expect(page.getByText(`${weekdays}일 결석 처리가 완료되었습니다.`)).toBeVisible({ timeout: 15000 });
    await expect(dialog).toBeHidden();

    // ── 2. 되돌리기 — 서버 재조회로 지운 건수가 등록한 기록을 증명한다 ──
    await openModal.click();
    await expect(dialog).toBeVisible({ timeout: 10000 });
    await dialog.getByRole('button', { name: '되돌리기', exact: true }).click();
    await dialog.getByLabel('이용인 선택').selectOption({ label: BEN_NAME });
    await dialog.getByLabel('시작일').fill(start);
    await dialog.getByLabel('종료일').fill(end);
    await dialog.getByRole('button', { name: '결석 되돌리기', exact: true }).click();

    const reverted = page.getByText(/^\d+건의 결석 기록이 되돌려졌습니다\.$/);
    await expect(reverted).toBeVisible({ timeout: 15000 });
    const deleted = Number.parseInt((await reverted.textContent()) ?? '', 10);
    // 날짜마다 슬롯별 hidden + '기타' absent 1건 → 평일 수의 배수이고, 날짜당 최소 2건
    expect(deleted % weekdays).toBe(0);
    expect(deleted).toBeGreaterThanOrEqual(weekdays * 2);
});
