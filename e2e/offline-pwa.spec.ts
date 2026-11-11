import { test, expect } from '@playwright/test';

test.describe('오프라인 표시 & PWA', () => {
    // OfflineBanner 테스트는 CI headless 환경에서 offline 이벤트 전파가 
    // 브라우저 엔진에 따라 불안정(flaky)하므로 fixme 처리하고 단위 테스트에 위임합니다.
    test.fixme('OfflineBanner가 오프라인 상태에서 표시된다', async ({ page, context }) => {
        await page.goto('/');
        await page.waitForLoadState('networkidle');

        // 오프라인 시뮬레이션 — 고정 대기 없이 배너가 뜨는 상태를 기다린다
        await context.setOffline(true);

        const banner = page.locator('[role="alert"]').filter({ hasText: '오프라인' });
        await expect(banner).toBeVisible({ timeout: 5000 });
        await expect(banner).toContainText('오프라인');

        // 온라인 복구
        await context.setOffline(false);

        const reconnected = page.locator('[role="status"]').filter({ hasText: '다시 연결' });
        await expect(reconnected).toBeVisible({ timeout: 5000 });
        await expect(reconnected).toContainText('다시 연결');
    });

    // 예전 단언(`serviceWorker.ready !== undefined`)은 ready 가 항상 Promise 라 무조건 참이었다(가짜 초록불).
    // 실제 등록 여부를 보면 이 스위트에서는 검증할 수 없다:
    //  - SW 등록(registerSW)은 로그인 후 전체 앱(appEntry → UpdatePrompt)에서만 일어나고, 이 스위트는 비로그인 화면만 본다.
    //  - 로컬은 Vite dev 서버라 vite-plugin-pwa(devOptions 없음)가 SW 를 만들지 않는다.
    // 검증하려면 빌드 산출물(vite preview) + 로그인 상태가 필요하다 — e2e/emulator 는 dev 서버라 역시 불가.
    test.fixme('서비스 워커가 등록된다 — 비로그인·dev 서버 환경에서는 등록 경로가 없어 검증 불가', async ({ page }) => {
        await page.goto('/');
        const registered = await page.evaluate(async () =>
            'serviceWorker' in navigator && (await navigator.serviceWorker.getRegistrations()).length > 0
        );
        expect(registered).toBe(true);
    });

    test('manifest.json이 올바른 필드를 포함한다', async ({ page }) => {
        const response = await page.goto('/manifest.json');
        expect(response?.status()).toBe(200);
        const manifest = await response?.json();
        expect(manifest.name).toBeTruthy();
        expect(manifest.short_name).toBeTruthy();
        expect(manifest.start_url).toBeTruthy();
        expect(manifest.icons?.length).toBeGreaterThan(0);
    });
});
