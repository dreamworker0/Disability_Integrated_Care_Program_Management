/**
 * Cloud Run invoker 정책 테스트.
 *
 * 두 가지를 지킨다:
 *  1. **드리프트** — `PUBLIC_INVOKER_FUNCTIONS` 가 실제 `functions/src/index.ts` 와 일치하는지.
 *     새 callable 을 추가하고 목록을 잊으면 여기서 깨진다. 이게 이 파일의 존재 이유다.
 *  2. **판정 로직** — 바인딩 누락과 의도치 않은 공개를 양방향으로 잡는지.
 */
import { describe, it, expect } from 'vitest';
import {
    PUBLIC_INVOKER_FUNCTIONS,
    deriveFunctions,
    functionNameForService,
    invokerBindingProblems,
    policyDriftProblems,
    type DerivedFunction,
} from '../publicInvokerPolicy';
import { readFileSync } from 'fs';
import path from 'path';

const functionsSrc = path.resolve(__dirname, '..', '..', '..', 'functions', 'src');
const readModule = (modulePath: string): string =>
    readFileSync(path.join(functionsSrc, `${modulePath}.ts`), 'utf-8');
const realDerived = (): DerivedFunction[] =>
    deriveFunctions(readFileSync(path.join(functionsSrc, 'index.ts'), 'utf-8'), readModule);

describe('실제 functions/src 에서의 유도', () => {
    it('index.ts 의 모든 export 에서 트리거 종류를 알아낸다', () => {
        const unresolved = realDerived().filter(fn => fn.primitive === undefined);
        // 해석 실패는 조용히 "비공개"가 되는 위험한 상태다 — 어떤 함수인지 드러내고 실패한다.
        expect(unresolved.map(fn => `${fn.name} (${fn.module})`)).toEqual([]);
    });

    it('팩토리를 한 겹 따라간다 — holidayProxy 는 onRequest 다', () => {
        const holidayProxy = realDerived().find(fn => fn.name === 'holidayProxy');
        expect(holidayProxy?.primitive).toBe('onRequest');
        expect(holidayProxy?.needsPublicInvoker).toBe(true);
    });

    it('1세대(v1) auth 트리거는 Cloud Run 서비스가 아니므로 공개 대상이 아니다', () => {
        // 실제 트리에는 1세대 함수가 없다(아래 테스트) — 해석기 자체는 가짜 소스로 고정한다.
        const index = `export { legacyAuth } from "./triggers/legacyAuth";`;
        const source = [
            `import * as functions from 'firebase-functions/v1';`,
            `export const legacyAuth = functions`,
            `    .region('asia-northeast3')`,
            `    .auth.user()`,
            `    .onDelete(async () => undefined);`,
        ].join('\n');
        const [fn] = deriveFunctions(index, () => source);
        expect(fn?.primitive).toBe('v1');
        expect(fn?.needsPublicInvoker).toBe(false);
    });

    it('1세대(v1) 함수가 없다 — 1세대는 nodejs24 런타임을 지원하지 않아 Functions 배포 전체가 실패한다', () => {
        // 2026-12-08 Node 24 전환 때 onUserDelete(v1 auth onDelete)를 scheduler/anonymizeDeletedAuthUsers 로 바꿨다.
        expect(realDerived().filter(f => f.primitive === 'v1').map(f => f.name)).toEqual([]);
    });

    it('스케줄러·Firestore 트리거는 공개 대상이 아니다', () => {
        const derived = realDerived();
        for (const name of ['backupFirestore', 'setCustomClaims', 'notifyNewApplication']) {
            const fn = derived.find(f => f.name === name);
            expect(fn?.needsPublicInvoker, `${name} 는 공개돼선 안 된다`).toBe(false);
        }
    });

    // ── 이 파일의 핵심 ──
    it('PUBLIC_INVOKER_FUNCTIONS 가 소스와 일치한다(드리프트 없음)', () => {
        expect(policyDriftProblems(realDerived())).toEqual([]);
    });
});

describe('deriveFunctions', () => {
    const index = `
export { alpha } from "./api/alpha";
export { beta } from "./triggers/beta";
`;

    it('primitive 을 직접 쓰면 그대로 읽는다', () => {
        const derived = deriveFunctions(index, mod =>
            mod === 'api/alpha'
                ? 'export const alpha = onCall({}, async () => {});'
                : 'export const beta = onSchedule("* * * * *", async () => {});'
        );
        expect(derived.map(f => [f.name, f.primitive, f.needsPublicInvoker])).toEqual([
            ['alpha', 'onCall', true],
            ['beta', 'onSchedule', false],
        ]);
    });

    it('두 겹 이상 감싸면 해석하지 못한 채로 남긴다(조용히 비공개로 처리하지 않는다)', () => {
        const derived = deriveFunctions('export { gamma } from "./api/gamma";', mod => {
            if (mod === 'api/gamma') return 'export const gamma = deeplyWrapped("x");';
            throw new Error('없음');
        });
        expect(derived[0].primitive).toBeUndefined();
        expect(policyDriftProblems(derived).join('\n')).toContain('알아내지 못했다');
    });

    it('v1 HTTP 함수는 해석하지 않고 남긴다 — 사람이 판단해야 한다', () => {
        const derived = deriveFunctions('export { legacyApi } from "./api/legacyApi";', () =>
            [
                "import * as functions from 'firebase-functions/v1';",
                'export const legacyApi = functions',
                "    .region('asia-northeast3')",
                '    .https.onRequest(async () => {});',
            ].join('\n')
        );
        expect(derived[0].primitive).toBeUndefined();
        expect(policyDriftProblems(derived).join('\n')).toContain('알아내지 못했다');
    });

    it('같은 파일에 다른 정의가 섞여 있어도 export 된 심볼만 본다', () => {
        // 실제로 있었던 함정 — 파일 단위 grep 은 onCall 과 onDocumentWritten 을 함께 잡았다.
        const derived = deriveFunctions('export { delta } from "./api/delta";', () =>
            [
                'const helper = onDocumentWritten("x/{id}", async () => {});',
                'export const delta = onCall({}, async () => {});',
            ].join('\n')
        );
        expect(derived[0].primitive).toBe('onCall');
    });
});

describe('policyDriftProblems', () => {
    it('공개가 필요한데 목록에 없으면 알린다', () => {
        const problems = policyDriftProblems([
            { name: 'brandNewCallable', module: 'api/x', primitive: 'onCall', needsPublicInvoker: true },
        ]);
        expect(problems.join('\n')).toContain('brandNewCallable');
        expect(problems.join('\n')).toContain('PUBLIC_INVOKER_FUNCTIONS');
    });

    it('공개돼선 안 되는데 목록에 있으면 알린다', () => {
        const listed = PUBLIC_INVOKER_FUNCTIONS[0];
        const problems = policyDriftProblems([
            { name: listed, module: 'scheduler/x', primitive: 'onSchedule', needsPublicInvoker: false },
        ]);
        expect(problems.join('\n')).toContain(listed);
    });

    it('목록에 있으나 export 되지 않으면 알린다', () => {
        // 실제 목록 전체를 넘기지 않으므로 나머지가 모두 "export 안 됨"으로 잡힌다
        const problems = policyDriftProblems([]);
        expect(problems).toHaveLength(PUBLIC_INVOKER_FUNCTIONS.length);
        expect(problems.join('\n')).toContain('export 되지 않는다');
    });
});

describe('functionNameForService', () => {
    it('소문자로 낮춘 Cloud Run 서비스 이름을 함수 이름으로 되돌린다', () => {
        // Cloud Run 서비스 이름은 소문자만 허용되므로 camelCase 가 뭉개진다
        expect(functionNameForService('ocrdocument', ['ocrDocument', 'askAI'])).toBe('ocrDocument');
        expect(functionNameForService('askai', ['ocrDocument', 'askAI'])).toBe('askAI');
    });

    it('이 저장소의 함수가 아니면 undefined', () => {
        expect(functionNameForService('some-other-service', ['ocrDocument'])).toBeUndefined();
    });
});

describe('invokerBindingProblems', () => {
    const known = [...PUBLIC_INVOKER_FUNCTIONS, 'backupFirestore'];
    /** 공개 대상 전부에 바인딩이 있는 정상 상태. */
    const healthy = () => [
        ...PUBLIC_INVOKER_FUNCTIONS.map(fn => ({ service: fn.toLowerCase(), publicInvoker: true })),
        { service: 'backupfirestore', publicInvoker: false },
    ];

    it('정상 상태면 통과한다', () => {
        expect(invokerBindingProblems(healthy(), known)).toEqual([]);
    });

    it('공개 대상에 바인딩이 없으면 막는다 — CORS 에러의 원인', () => {
        const bindings = healthy();
        bindings[0].publicInvoker = false;
        const problems = invokerBindingProblems(bindings, known);
        expect(problems.join('\n')).toContain(PUBLIC_INVOKER_FUNCTIONS[0]);
        expect(problems.join('\n')).toContain('CORS');
    });

    it('공개 대상이 아닌데 바인딩이 있으면 막는다 — 의도치 않은 노출', () => {
        const bindings = healthy();
        bindings[bindings.length - 1].publicInvoker = true; // backupFirestore
        const problems = invokerBindingProblems(bindings, known);
        expect(problems.join('\n')).toContain('backupFirestore');
        expect(problems.join('\n')).toContain('의도치 않은 공개 노출');
    });

    it('공개 대상의 서비스가 아예 없으면 막는다(배포 누락·리전 불일치)', () => {
        const problems = invokerBindingProblems(healthy().slice(1), known);
        expect(problems.join('\n')).toContain(PUBLIC_INVOKER_FUNCTIONS[0]);
        expect(problems.join('\n')).toContain('찾지 못했다');
    });

    it('이 저장소와 무관한 Cloud Run 서비스는 판단하지 않는다', () => {
        const bindings = [...healthy(), { service: 'unrelated-app', publicInvoker: true }];
        expect(invokerBindingProblems(bindings, known)).toEqual([]);
    });
});
