import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

/**
 * axe-core 자동 접근성 검사 — mock E2E 가 이미 방문하는 비로그인 공개 화면만 대상으로 한다.
 * serious/critical 위반이 하나라도 있으면 실패한다(moderate/minor 는 로그만 남긴다).
 *
 * 검사 기준은 WCAG 2.0/2.1 A·AA 태그. 로그인 이후 화면은 실인증이 필요하므로
 * e2e/emulator/ 스위트의 몫이다.
 */
const PAGES: { name: string; path: string; ready: (page: Page) => Promise<void> }[] = [
    {
        name: '랜딩',
        path: '/',
        ready: async (page) => {
            await expect(page.locator('h1')).toBeVisible({ timeout: 15000 });
        },
    },
    {
        name: '로그인',
        path: '/login',
        ready: async (page) => {
            await expect(page.getByRole('button', { name: /google/i }).first()).toBeVisible({ timeout: 15000 });
        },
    },
];

const BLOCKING_IMPACTS = new Set(['serious', 'critical']);

for (const { name, path, ready } of PAGES) {
    test(`${name}(${path}) 화면에 serious/critical axe 위반이 없다`, async ({ page }) => {
        // dev 서버 첫 컴파일(콜드 스타트)이 느려 기본 30초를 넘길 수 있다
        test.setTimeout(60_000);
        // 스크롤 진입 애니메이션(opacity 전환 중 측정)으로 대비가 오판되지 않게 움직임을 줄인다
        await page.emulateMedia({ reducedMotion: 'reduce' });
        await page.goto(path);
        await ready(page);
        await page.waitForLoadState('networkidle').catch(() => undefined);

        const results = await new AxeBuilder({ page })
            .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
            .analyze();

        const blocking = results.violations.filter((v) => BLOCKING_IMPACTS.has(v.impact ?? ''));
        const summary = results.violations.map(
            (v) => `[${v.impact}] ${v.id}: ${v.help} — ${v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(' | ')}`,
        );
        if (summary.length > 0) console.log(`axe(${path}):\n${summary.join('\n')}`);
        // 실패 원인을 CI 로그에서 바로 고칠 수 있게 차단 위반 노드를 자세히 남긴다
        for (const v of blocking) {
            for (const n of v.nodes) console.log(`  ✗ ${v.id} ${n.target.join(' ')}\n    ${n.html}\n    ${n.failureSummary ?? ''}`);
        }

        expect(blocking.map((v) => `${v.id} (${v.impact}): ${v.nodes.length}건`)).toEqual([]);
    });
}
