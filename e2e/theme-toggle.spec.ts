import { test, expect } from '@playwright/test';

// 공개 화면(랜딩·로그인·기관 신청)은 사용자의 다크 모드 선호와 무관하게 라이트로 그린다(useForceLightMode).
//
// 다크 모드 **토글** 시나리오는 로그인 후 레이아웃에만 버튼이 있어 e2e/emulator/theme-toggle.spec.ts(실인증)로
// 옮겼다. 예전 이 파일은 공개 화면에 없는 버튼을 찾다가 못 찾으면 `if (isVisible)` 로 본문을 건너뛰어,
// 아무것도 검증하지 않고 항상 통과했다.
test.describe('공개 화면 — 라이트 모드 고정', () => {
    // 다크 선호를 저장해 두고, 시스템 선호도 다크로 둔다 — 이 조건에서도 라이트여야 한다.
    test.use({ colorScheme: 'dark' });
    test.beforeEach(async ({ page }) => {
        await page.addInitScript(() => {
            window.localStorage.setItem('theme-preference', 'dark');
        });
    });

    // '/'(랜딩)는 디자인 자체가 어두운 화면이라 body 도 같은 어두운 색으로 칠한다(data-dark-page — 상태 표시줄
    // 뒤까지 같은 색). 그래서 '/'의 body 가 어둡다는 것은 다크 모드가 아니라 랜딩 디자인이다. 다크 모드 여부는
    // html.dark 로 보고, body 배경은 화면마다 기대값(라이트 / 랜딩 디자인색)과 비교한다.
    const cases: { path: string; expect: 'light' | 'landing-dark' }[] = [
        { path: '/', expect: 'landing-dark' },
        { path: '/login', expect: 'light' },
        { path: '/apply', expect: 'light' },
    ];
    for (const { path, expect: bg } of cases) {
        test(`${path} 는 다크 선호가 저장돼 있어도 html.dark 없이 화면 고유의 배경으로 렌더된다`, async ({ page }) => {
            await page.goto(path);
            // 경량 엔트리가 실제 화면을 그릴 때까지(로딩 스피너 이후) 기다린다
            await expect(page.locator('h1, h2').first()).toBeVisible({ timeout: 15000 });

            await expect(page.locator('html')).not.toHaveClass(/(^|\s)dark(\s|$)/);
            const luminance = await page.locator('body').evaluate((el) => {
                // Tailwind v4 는 oklch() 를 내보내고 computed style 도 oklch 로 남는다 — 캔버스에 칠해 sRGB 로 읽는다
                const ctx = document.createElement('canvas').getContext('2d');
                if (!ctx) throw new Error('canvas 2d 컨텍스트 없음');
                ctx.fillStyle = window.getComputedStyle(el).backgroundColor;
                ctx.fillRect(0, 0, 1, 1);
                const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data;
                return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
            });
            if (bg === 'light') {
                expect(luminance).toBeGreaterThan(0.8);
            } else {
                // 랜딩 디자인색(surface-950) — 다크 선호와 무관하게 늘 같은 색이다
                expect(luminance).toBeLessThan(0.15);
                await expect(page.locator('[data-dark-page]')).toBeAttached();
            }
        });
    }
});
