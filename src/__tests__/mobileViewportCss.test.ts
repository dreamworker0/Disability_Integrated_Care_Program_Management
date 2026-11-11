import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/**
 * 모바일 뷰포트 CSS 회귀 가드 (src/index.css).
 * jsdom 은 레이아웃·캐스케이드 레이어를 계산하지 않으므로 규칙이 그대로 있는지만 확인한다.
 */
const css = readFileSync('src/index.css', 'utf8').replace(/\r\n/g, '\n');

describe('safe-area 이중 패딩 방지', () => {
    it('safe-area 를 직접 처리하는 레이아웃이 있으면 body 의 상·하단 패딩을 끈다', () => {
        expect(css).toMatch(/body:has\(\[data-safe-area-top\]\)\s*\{\s*padding-top:\s*0;/);
        expect(css).toMatch(/body:has\(\[data-safe-area-bottom\]\)\s*\{\s*padding-bottom:\s*0;/);
    });

    it('레이아웃 세 곳이 표식을 단다', () => {
        for (const file of [
            'src/components/admin/AdminLayout.tsx',
            'src/components/superAdmin/SuperAdminLayout.tsx',
            'src/components/employee/EmployeeLayout.tsx',
        ]) {
            const src = readFileSync(file, 'utf8');
            expect(src, file).toContain('data-safe-area-top=""');
            // safe-top 과 h-14 를 한 상자에 같이 두면 노치 기기에서 inset 이 h-14 를 잠식한다
            expect(src, file).not.toMatch(/className="[^"]*\bh-14\b[^"]*\bsafe-top\b[^"]*"/);
            expect(src, file).not.toMatch(/className="[^"]*\bsafe-top\b[^"]*\bh-14\b[^"]*"/);
        }
    });
});

describe('iOS 입력창 자동 확대 방지', () => {
    const mobileBlock = css.match(/@media screen and \(max-width: 639\.98px\) \{([\s\S]*?)\n {2}\}\n/)?.[1] ?? '';

    it('640px 미만에서 글자 입력류에 16px 하한을 둔다', () => {
        expect(mobileBlock).not.toBe('');
        expect(mobileBlock).toMatch(/textarea\s*\{\s*font-size:\s*16px;/);
    });

    it('text-xs/text-sm 유틸리티·글자 크기 설정(!important)보다 우선하도록 !important 로 올린다', () => {
        expect(mobileBlock).toMatch(/textarea:is\(\.text-xs, \.text-sm\)\s*\{\s*font-size:\s*16px !important;/);
        // 레이어 안 !important 여야 레이어 밖 html.font-small … !important 를 이긴다
        const baseStart = css.indexOf('@layer base {');
        const componentsStart = css.indexOf('@layer components {');
        const blockStart = css.indexOf('@media screen and (max-width: 639.98px)');
        expect(blockStart).toBeGreaterThan(baseStart);
        expect(blockStart).toBeLessThan(componentsStart);
    });
});
