import { test, expect } from '@playwright/test';

test.describe('접근성 기본 검증', () => {
    test('랜딩 페이지에 h1 태그가 정확히 1개 존재한다', async ({ page }) => {
        await page.goto('/');
        const h1 = page.locator('h1');
        await expect(h1).toHaveCount(1);
    });

    test('모든 이미지에 대체 텍스트가 있다', async ({ page }) => {
        await page.goto('/');
        // 고정 대기 대신 랜딩이 로딩 스피너 다음 실제 화면까지 그려진 상태를 기다린다
        await expect(page.locator('h1')).toBeVisible({ timeout: 15000 });

        // 랜딩에는 <img> 가 없고 그림 이모지를 role="img" + aria-label 로 쓴다. <img> 만 세면 0개를 돌며
        // 항상 통과하므로, 두 형태를 함께 보고 검사 대상이 실제로 있는지부터 확인한다.
        const graphics = page.locator('img, [role="img"]');
        const count = await graphics.count();
        expect(count).toBeGreaterThan(0);
        for (let i = 0; i < count; i++) {
            const el = graphics.nth(i);
            const tag = await el.evaluate((node) => node.tagName.toLowerCase());
            if (tag === 'img') {
                // alt 속성이 존재해야 함 (빈 문자열은 데코레이션 이미지로 허용)
                expect(await el.getAttribute('alt'), `<img> ${i}번째에 alt 없음`).not.toBeNull();
            } else {
                const name = (await el.getAttribute('aria-label')) ?? (await el.getAttribute('aria-labelledby'));
                expect(name?.trim(), `role="img" ${i}번째에 aria-label 없음`).toBeTruthy();
            }
        }
    });

    test('버튼에 접근 가능한 텍스트가 있다', async ({ page }) => {
        await page.goto('/');
        await expect(page.locator('h1')).toBeVisible({ timeout: 15000 });
        const buttons = page.locator('button:visible');
        const count = await buttons.count();
        expect(count).toBeGreaterThan(0);
        for (let i = 0; i < count; i++) {
            const btn = buttons.nth(i);
            const text = await btn.textContent();
            const ariaLabel = await btn.getAttribute('aria-label');
            const title = await btn.getAttribute('title');
            // 텍스트, aria-label, title 중 최소 하나는 있어야 함
            const hasLabel = (text && text.trim().length > 0) || ariaLabel || title;
            expect(hasLabel).toBeTruthy();
        }
    });

    test('input 필드에 적절한 label이 있다', async ({ page }) => {
        await page.goto('/apply');
        // 폼이 렌더링될 때까지 대기
        await expect(page.getByPlaceholder('홍길동')).toBeVisible({ timeout: 10000 });
        const inputs = page.locator('input:visible');
        const count = await inputs.count();
        for (let i = 0; i < count; i++) {
            const input = inputs.nth(i);
            const type = await input.getAttribute('type');
            // checkbox는 label 검사에서 제외 (별도의 텍스트 레이블이 있음)
            if (type === 'checkbox') continue;
            const id = await input.getAttribute('id');
            const ariaLabel = await input.getAttribute('aria-label');
            const placeholder = await input.getAttribute('placeholder');
            const name = await input.getAttribute('name');
            // id, aria-label, placeholder, name 중 하나는 존재해야 함
            const hasAccessibleName = id || ariaLabel || placeholder || name;
            expect(hasAccessibleName).toBeTruthy();
        }
    });
});
