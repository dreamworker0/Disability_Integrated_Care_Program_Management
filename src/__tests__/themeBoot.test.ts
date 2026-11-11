// 첫 페인트 전 테마 적용(index.html 인라인 스크립트)이 앱의 규칙·CSP 와 어긋나지 않게 고정한다.
// 배경: 예전 인라인 스크립트는 theme-color 만 바꾸고 html.dark 는 React 마운트 뒤(useAppInitialization)에야
// 걸어, 다크 모드 사용자가 앱을 열면 라이트 화면이 먼저 그려졌다(FOUC).
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
    FULL_APP_SESSION_HINT_KEY,
    THEME_STORAGE_KEY,
    clearFullAppSession,
    markFullAppSession,
} from '../lib/themeBoot';

const read = (path: string) => readFileSync(path, 'utf8');

/** HTML 주석을 뺀 뒤 src 없는 인라인 <script> 의 내용 */
function inlineScripts(): string[] {
    const html = read('index.html').replace(/<!--[\s\S]*?-->/g, '');
    return [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
}

const bootScript = () => {
    const scripts = inlineScripts();
    // 인라인 스크립트가 늘면 각각 CSP 해시가 필요하다 — 이 테스트가 그 사실을 드러내게 한다
    expect(scripts).toHaveLength(1);
    return scripts[0];
};

/** 인라인 스크립트의 라이트 고정 경로 목록 */
function scriptLightOnlyPaths(): string[] {
    const m = bootScript().match(/var lightOnly=\[([^\]]*)\]/);
    if (!m) throw new Error('index.html 인라인 스크립트에서 lightOnly 목록을 찾지 못했다');
    return [...m[1].matchAll(/'([^']+)'/g)].map((x) => x[1]).sort();
}

/**
 * 전체 앱(App.tsx) 라우트 중 로그인 사용자에게 라이트로 그려지는 경로 — 요소 안 페이지가 useForceLightMode() 를
 * 부르고, requireGuest 가 아닌(로그인 사용자를 대시보드로 보내지 않는) 라우트.
 */
function forcedLightRoutesForSignedInUsers(): string[] {
    const app = read('src/App.tsx');
    const files = new Map(
        [...app.matchAll(/const (\w+) = lazyWithRetry\(\(\) => import\('\.\/([^']+)'\)\)/g)].map((m) => [m[1], `src/${m[2]}.tsx`]),
    );
    const routes = [...app.matchAll(/path="([^"]+)"\s+element=\{([\s\S]*?)\}\s*\/>/g)];
    // 파서가 조용히 0개를 돌려주면 아래 비교가 무의미해진다
    expect(routes.length).toBeGreaterThanOrEqual(10);
    return routes
        .filter(([, , element]) => !element.includes('requireGuest'))
        .filter(([, , element]) =>
            [...element.matchAll(/<([A-Z]\w*)/g)].some(([, name]) => {
                const file = files.get(name);
                return file !== undefined && /\buseForceLightMode\(\)/.test(read(file));
            }),
        )
        .map(([, path]) => path)
        .sort();
}

describe('index.html 첫 페인트 테마 스크립트', () => {
    it('firebase.json CSP script-src 에 인라인 스크립트의 sha256 해시가 있다', () => {
        // 체크아웃 줄바꿈(Windows CRLF)과 무관하게 배포 빌드(Linux, LF) 기준으로 계산한다
        const body = bootScript().replace(/\r\n/g, '\n');
        const hash = `'sha256-${createHash('sha256').update(body).digest('base64')}'`;
        const firebase = JSON.parse(read('firebase.json')) as {
            hosting: { headers: { headers: { key: string; value: string }[] }[] };
        };
        const csp = firebase.hosting.headers
            .flatMap((h) => h.headers)
            .filter((h) => h.key === 'Content-Security-Policy')
            .map((h) => h.value);
        expect(csp.length).toBeGreaterThan(0);
        for (const value of csp) {
            const scriptSrc = value.split(';').find((d) => d.trim().startsWith('script-src'));
            expect(scriptSrc, `firebase.json CSP script-src 에 ${hash} 가 필요하다`).toContain(hash);
        }
    });

    it('앱과 같은 저장 키를 쓴다', () => {
        const script = bootScript();
        expect(script).toContain(`localStorage.getItem('${THEME_STORAGE_KEY}')`);
        expect(script).toContain(`localStorage.getItem('${FULL_APP_SESSION_HINT_KEY}')`);
        expect(read('src/store/useThemeStore.ts')).toContain('THEME_STORAGE_KEY');
    });

    it('라이트 고정 경로 목록이 전체 앱의 useForceLightMode 라우트와 같다', () => {
        expect(scriptLightOnlyPaths()).toEqual(forcedLightRoutesForSignedInUsers());
    });

    it('전체 앱은 표식을 남기고, 경량 앱·로그아웃 정리는 표식을 지운다', () => {
        expect(read('src/appEntry.tsx')).toMatch(/renderFullApp\(\)\s*\{[\s\S]*?markFullAppSession\(\)/);
        const light = read('src/lightEntry.tsx');
        expect(light).toMatch(/renderLightApp\(\)\s*\{[\s\S]*?clearFullAppSession\(\)/);
        expect(light).toContain("document.documentElement.classList.remove('dark')");
        expect(read('src/lib/sessionCleanup.ts')).toContain('clearFullAppSession()');
    });

    describe('실행 결과', () => {
        let systemDark = false;

        beforeEach(() => {
            localStorage.clear();
            document.documentElement.className = '';
            document.head.innerHTML = '<meta name="theme-color" content="#f8fafc">';
            vi.stubGlobal('matchMedia', vi.fn((query: string) => ({ matches: systemDark && query.includes('dark') })));
        });

        afterEach(() => {
            vi.unstubAllGlobals();
            systemDark = false;
            window.history.replaceState({}, '', '/');
        });

        function run(path: string) {
            window.history.replaceState({}, '', path);
            new Function(bootScript())();
            return {
                dark: document.documentElement.classList.contains('dark'),
                themeColor: document.querySelector('meta[name="theme-color"]')?.getAttribute('content'),
            };
        }

        it('로그인 상태였던 다크 선호 사용자는 대시보드 첫 페인트부터 다크다', () => {
            localStorage.setItem(THEME_STORAGE_KEY, 'dark');
            markFullAppSession();
            expect(run('/admin')).toEqual({ dark: true, themeColor: '#020617' });
        });

        it('PWA 시작 경로(/)도 로그인 상태면 다크다 — 곧 대시보드로 이동한다', () => {
            localStorage.setItem(THEME_STORAGE_KEY, 'dark');
            markFullAppSession();
            expect(run('/').dark).toBe(true);
        });

        it('저장된 선호가 없으면 시스템 설정을 따른다', () => {
            markFullAppSession();
            systemDark = true;
            expect(run('/employee').dark).toBe(true);
        });

        it('저장된 라이트 선호는 시스템 다크보다 우선한다', () => {
            localStorage.setItem(THEME_STORAGE_KEY, 'light');
            markFullAppSession();
            systemDark = true;
            expect(run('/employee')).toEqual({ dark: false, themeColor: '#f8fafc' });
        });

        it.each(['/faq', '/release-notes', '/apply', '/faq/'])('라이트 고정 화면 %s 에서는 다크를 걸지 않는다', (path) => {
            localStorage.setItem(THEME_STORAGE_KEY, 'dark');
            markFullAppSession();
            expect(run(path).dark).toBe(false);
        });

        it.each(['/', '/login', '/terms'])('비로그인(표식 없음) 방문은 %s 에서 라이트다 — 경량 앱은 테마를 적용하지 않는다', (path) => {
            localStorage.setItem(THEME_STORAGE_KEY, 'dark');
            clearFullAppSession();
            expect(run(path).dark).toBe(false);
        });

        it('localStorage 가 막혀도 예외 없이 라이트로 둔다', () => {
            vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
                throw new Error('blocked');
            });
            try {
                expect(run('/admin')).toEqual({ dark: false, themeColor: '#f8fafc' });
            } finally {
                vi.restoreAllMocks();
            }
        });
    });
});
