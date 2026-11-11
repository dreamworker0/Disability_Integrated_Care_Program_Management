// 다크 모드 토글 E2E (실인증).
//
// 토글 스위치(ThemeToggleSwitch, aria-label="다크 모드")는 로그인 후 레이아웃(AdminLayout 등)에만 있다.
// 공개 화면은 useForceLightMode 로 라이트 고정이라, 예전 mock 스펙(e2e/theme-toggle.spec.ts)은
// 버튼을 찾지 못하면 본문을 건너뛰는 조건문 때문에 실제로는 아무것도 검증하지 않고 통과했다.
//
// 전용 계정(themeAdmin)을 쓰는 이유: 테마는 users/{uid}.theme 로 Firestore 에 동기화되고 다음 로그인 때
// 그 값으로 덮어쓴다(useAppInitialization). 공유 admin 으로 토글하면 병렬로 도는 다른 관리자 스펙이
// 다크 모드로 로그인하게 된다.
import { test, expect, type Page } from '@playwright/test';
import { signInAs } from './helpers';
import { E2E_PROJECT_ID, E2E_USERS, FIRESTORE_EMULATOR_HOST } from './constants';

// 시스템 선호를 라이트로 고정해 첫 상태를 결정적으로 만든다(저장된 선호가 없으면 시스템 선호를 따른다).
test.use({ colorScheme: 'light' });

// 에뮬레이터 REST 로 users/{uid} 를 직접 읽고 쓴다. `Bearer owner` 는 에뮬레이터 전용 관리자 토큰으로 rules 를 우회한다.
const USER_DOC_URL =
    `http://${FIRESTORE_EMULATOR_HOST}/v1/projects/${E2E_PROJECT_ID}/databases/(default)/documents/users/${E2E_USERS.themeAdmin.uid}`;
const OWNER = { Authorization: 'Bearer owner' };

async function dbTheme(): Promise<string | undefined> {
    const res = await fetch(USER_DOC_URL, { headers: OWNER });
    if (!res.ok) throw new Error(`users 문서 조회 실패: HTTP ${res.status}`);
    const doc = (await res.json()) as { fields?: { theme?: { stringValue?: string } } };
    return doc.fields?.theme?.stringValue;
}

async function setDbTheme(theme: 'light' | 'dark'): Promise<void> {
    const res = await fetch(`${USER_DOC_URL}?updateMask.fieldPaths=theme`, {
        method: 'PATCH',
        headers: { ...OWNER, 'Content-Type': 'application/json' },
        body: JSON.stringify({ fields: { theme: { stringValue: theme } } }),
    });
    if (!res.ok) throw new Error(`users 문서 갱신 실패: HTTP ${res.status}`);
}

const bodyBackground = (page: Page) =>
    page.locator('body').evaluate((el) => window.getComputedStyle(el).backgroundColor);

test('관리자 화면에서 다크 모드를 켜고 끄면 html.dark·배경·저장값이 함께 바뀌고 새로고침 후에도 유지된다', async ({ page }) => {
    // 이전 시도(재시도)가 다크로 끝났더라도 로그인 시 DB 값이 로컬을 덮어쓰므로, 시작 상태를 라이트로 맞춘다.
    await setDbTheme('light');
    await signInAs(page, 'themeAdmin');

    const html = page.locator('html');
    const toggle = page.getByRole('button', { name: '다크 모드', exact: true });
    await expect(toggle).toBeVisible({ timeout: 20000 });

    // 1. 초기: 라이트
    await expect(toggle).toHaveAttribute('aria-pressed', 'false');
    await expect(html).not.toHaveClass(/(^|\s)dark(\s|$)/);
    const lightBg = await bodyBackground(page);

    // 2. 켜기 → html.dark + 배경색 변경 + 선호 저장
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-pressed', 'true');
    await expect(html).toHaveClass(/(^|\s)dark(\s|$)/);
    await expect.poll(() => bodyBackground(page)).not.toBe(lightBg);
    expect(await page.evaluate(() => localStorage.getItem('theme-preference'))).toBe('dark');
    // 계정 DB 에도 동기화된다. 이 쓰기가 끝나기 전에 새로고침하면(에뮬레이터는 메모리 캐시라 대기 중 쓰기가
    // 사라진다) 로그인 동기화가 옛 DB 값(light)으로 되돌리므로, 고정 대기 대신 DB 상태를 기다린다.
    await expect.poll(dbTheme, { timeout: 10000 }).toBe('dark');

    // 3. 새로고침해도 다크 유지
    await page.reload();
    await expect(toggle).toBeVisible({ timeout: 20000 });
    await expect(toggle).toHaveAttribute('aria-pressed', 'true');
    await expect(html).toHaveClass(/(^|\s)dark(\s|$)/);

    // 4. 끄기 → 라이트 복귀 (배경도 처음 값으로, 계정 DB 테마도 light 로)
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-pressed', 'false');
    await expect(html).not.toHaveClass(/(^|\s)dark(\s|$)/);
    await expect.poll(() => bodyBackground(page)).toBe(lightBg);
    expect(await page.evaluate(() => localStorage.getItem('theme-preference'))).toBe('light');
    await expect.poll(dbTheme, { timeout: 10000 }).toBe('light');
});
