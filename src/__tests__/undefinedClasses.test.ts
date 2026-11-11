// @vitest-environment node
// className 에 쓴 클래스가 실제로 CSS 를 만드는지 고정한다.
// 배경(2026-11): `card`·`input-field`·`shadow-soft`·`safe-area-pb`·`animate-in fade-in zoom-in`(미설치
// 플러그인)·`text-surface-750`·`border-surface-150`·`dark:text-emerald-450` 처럼 어디에도 정의되지 않은 클래스가
// 오류 없이 무시돼, 카드 배경·그림자·안전 영역 여백·입장 애니메이션·다크 테두리/글자색이 조용히 빠져 있었다.
// Tailwind 는 모르는 클래스를 경고 없이 버리므로 이 테스트가 유일한 신호다.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { __unstable__loadDesignSystem } from 'tailwindcss';
import { describe, expect, it } from 'vitest';

const require = createRequire(join(process.cwd(), 'package.json'));

function listFiles(dir: string, ext: RegExp): string[] {
    return readdirSync(dir).flatMap((name) => {
        const full = join(dir, name);
        if (statSync(full).isDirectory()) return name === '__tests__' || name === 'stories' ? [] : listFiles(full, ext);
        return ext.test(name) && !/\.(test|stories)\./.test(name) ? [full] : [];
    });
}

/** 컴포넌트 안 <style> 블록(인쇄 화면 등)과 src 의 .css 파일에 직접 정의된 클래스 */
function classesDefinedInCss(): Set<string> {
    const sources = [
        ...listFiles('src', /\.css$/).map((f) => readFileSync(f, 'utf8')),
        ...listFiles('src', /\.tsx$/).flatMap((f) =>
            [...readFileSync(f, 'utf8').matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[1]),
        ),
    ];
    const defined = new Set<string>();
    for (const css of sources) {
        for (const m of css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/\.(-?[A-Za-z_][\w-]*)/g)) defined.add(m[1]);
    }
    return defined;
}

/** className="…" / className={…} 안의 문자열 리터럴(템플릿 리터럴의 고정 부분 포함) */
function classNameLiterals(source: string): string[] {
    const exprs: string[] = [];
    let i = 0;
    while ((i = source.indexOf('className=', i)) !== -1) {
        i += 'className='.length;
        const open = source[i];
        if (open === '"' || open === "'") {
            const end = source.indexOf(open, i + 1);
            exprs.push(source.slice(i, end + 1));
            i = end + 1;
        } else if (open === '{') {
            let depth = 0;
            let j = i;
            for (; j < source.length; j++) {
                if (source[j] === '{') depth++;
                else if (source[j] === '}' && --depth === 0) break;
            }
            exprs.push(source.slice(i, j + 1));
            i = j + 1;
        }
    }
    return exprs.flatMap((expr) =>
        // `item.type === 'warning' ? … : …` 처럼 비교에 쓰인 문자열은 클래스가 아니다
        [...expr.replace(/[!=]==?\s*(["'])[^"'\n]*\1/g, '').matchAll(/"([^"\n]*)"|'([^'\n]*)'|`([^`]*)`/g)].map((m) =>
            m[3] !== undefined ? m[3].replace(/\$\{[^}]*\}/g, ' ') : (m[1] ?? m[2]),
        ),
    );
}

/** 그 자체로는 CSS 를 만들지 않는 Tailwind 표식 */
const isMarker = (token: string) => /^(?:group|peer)(?:\/[\w-]+)?$/.test(token);

describe('className 의 정의되지 않은 클래스', () => {
    it('모든 클래스가 Tailwind 유틸리티이거나 CSS 에 정의돼 있다', async () => {
        const designSystem = await __unstable__loadDesignSystem(readFileSync('src/index.css', 'utf8'), {
            base: resolve('src'),
            loadStylesheet: async (id, base) => {
                const path = id === 'tailwindcss' ? require.resolve('tailwindcss/index.css') : resolve(base, id);
                return { path, base: dirname(path), content: readFileSync(path, 'utf8') };
            },
        });

        const usedIn = new Map<string, Set<string>>();
        for (const file of listFiles('src', /\.tsx?$/)) {
            for (const literal of classNameLiterals(readFileSync(file, 'utf8'))) {
                for (const token of literal.split(/\s+/)) {
                    if (!token || !/^[!a-z-]/.test(token) || isMarker(token)) continue;
                    if (!usedIn.has(token)) usedIn.set(token, new Set());
                    usedIn.get(token)!.add(file.replace(/\\/g, '/'));
                }
            }
        }
        // 추출이 조용히 0개가 되면 검사가 무의미해진다
        expect(usedIn.size).toBeGreaterThan(500);

        const tokens = [...usedIn.keys()];
        const css = designSystem.candidatesToCss(tokens);
        const definedInCss = classesDefinedInCss();
        const undefinedClasses = tokens
            .filter((token, k) => !css[k])
            .filter((token) => !definedInCss.has(token.replace(/^!/, '').split(':').pop()!.replace(/!$/, '')))
            .map((token) => `${token} — ${[...usedIn.get(token)!].join(', ')}`)
            .sort();

        expect(undefinedClasses).toEqual([]);
    }, 60_000);
});
