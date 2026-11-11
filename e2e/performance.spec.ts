import { test, expect } from '@playwright/test';

test.describe('성능 기본 검증', () => {
    test('초기 페이지 로드가 5초 이내에 완료된다', async ({ page }) => {
        const start = Date.now();
        await page.goto('/', { waitUntil: 'domcontentloaded' });
        const loadTime = Date.now() - start;
        expect(loadTime).toBeLessThan(5000);
    });

    test('메타 태그가 존재한다', async ({ page }) => {
        await page.goto('/');
        // viewport 메타 태그
        const viewport = page.locator('meta[name="viewport"]');
        await expect(viewport).toHaveCount(1);
        // theme-color 메타 태그
        const themeColor = page.locator('meta[name="theme-color"]');
        await expect(themeColor).toHaveCount(1);
    });

    // 'service worker가 등록된다'는 지웠다 — `typeof 결과 === 'boolean'` 만 보던 항상 통과 테스트였고,
    // 같은 검증은 offline-pwa.spec.ts 에 검증 불가 사유와 함께 test.fixme 로 남겨 두었다.
});
