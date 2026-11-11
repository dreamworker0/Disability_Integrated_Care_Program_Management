import { test, expect, type Page } from '@playwright/test';

/** 랜딩이 로딩 스피너(main.tsx) 다음 실제 화면까지 그려졌는지 — 고정 대기 대신 이 상태를 기다린다. */
async function gotoLanding(page: Page) {
    await page.goto('/');
    await expect(page.locator('h1')).toBeVisible({ timeout: 15000 });
}

test.describe('접근성 심화 검증', () => {
    test('모달(useDialogA11y)에서 Tab·Shift+Tab 포커스가 모달 안에서 순환한다', async ({ page }) => {
        // 로그인 없이 열 수 있는 모달: 랜딩의 '이용 문의하기' → PublicFeedbackModal.
        // ConfirmModal 과 같은 포커스 트랩 훅(useDialogA11y)을 쓴다.
        await gotoLanding(page);
        await page.getByRole('button', { name: '이용 문의하기' }).click();

        const dialog = page.getByRole('dialog', { name: '문의하기 / 의견 보내기' });
        await expect(dialog).toBeVisible();

        // 열리면 포커스가 모달 안으로 들어온다
        const focusInDialog = () =>
            dialog.evaluate((el) => el.contains(document.activeElement) && document.activeElement !== document.body);
        await expect.poll(focusInDialog).toBe(true);

        // 모달 안 포커스 가능 요소보다 많이 Tab 해도 밖으로 나가지 않는다(순환)
        const focusableCount = await dialog.locator('button:not([disabled]), input:not([disabled]), textarea:not([disabled])').count();
        expect(focusableCount).toBeGreaterThan(1);
        for (let i = 0; i < focusableCount + 2; i++) {
            await page.keyboard.press('Tab');
            expect(await focusInDialog(), `Tab ${i + 1}회째에 포커스가 모달 밖으로 나갔다`).toBe(true);
        }
        for (let i = 0; i < focusableCount + 2; i++) {
            await page.keyboard.press('Shift+Tab');
            expect(await focusInDialog(), `Shift+Tab ${i + 1}회째에 포커스가 모달 밖으로 나갔다`).toBe(true);
        }
    });

    test('네비게이션에 aria-label이 있다', async ({ page }) => {
        await gotoLanding(page);
        await expect(page.locator('nav[aria-label]').first()).toBeAttached();
    });

    test('aria-live 영역이 존재한다', async ({ page }) => {
        await gotoLanding(page);
        // 토스트 라이브 영역(ToastProvider)은 토스트가 없어도 항상 DOM 에 있어야 한다 —
        // 토스트와 함께 영역째 삽입되면 스크린리더가 변경을 감지하지 못한다.
        await expect(page.locator('[role="status"][aria-live="polite"]').first()).toBeAttached();
    });

    test('인터랙티브 요소에 키보드 접근이 가능하다', async ({ page }) => {
        await gotoLanding(page);

        // 로컬 dev 서버는 첫 실행 때 의존성 재최적화로 페이지를 한 번 리로드할 수 있다(예전엔 2초 고정 대기가
        // 이를 가렸다). 리로드로 evaluate 컨텍스트가 깨지면 다시 시도하되, 매 시도는 포커스를 비운 상태에서
        // Tab 한 번으로 시작해 '첫 Tab 이 인터랙티브 요소로 간다'는 원래 단언을 그대로 지킨다.
        await expect(async () => {
            await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
            await page.keyboard.press('Tab');
            const focused = await page.evaluate(() => document.activeElement?.tagName?.toLowerCase());
            // 포커스가 body가 아닌 인터랙티브 요소로 이동해야 함
            expect(['a', 'button', 'input', 'select', 'textarea']).toContain(focused);
        }).toPass({ timeout: 15000 });
    });

    test('html lang 속성이 설정되어 있다', async ({ page }) => {
        await page.goto('/');
        const lang = await page.locator('html').getAttribute('lang');
        expect(lang).toBe('ko');
    });

    test('DNS prefetch 링크가 존재한다', async ({ page }) => {
        await page.goto('/');
        const dnsPrefetch = page.locator('link[rel="dns-prefetch"]');
        const count = await dnsPrefetch.count();
        expect(count).toBeGreaterThanOrEqual(1);
    });
});
