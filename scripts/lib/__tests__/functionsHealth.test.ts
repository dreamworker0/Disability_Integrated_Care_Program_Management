/**
 * `npm run health` 판정 로직 테스트.
 *
 * 지키는 것:
 *  1. **함수 목록 드리프트** — 대상 함수를 손으로 적던 시절 삭제된 함수를 계속 찾았다. 이제
 *     index.ts 에서 유도하므로, 유도 결과가 invoker 정책의 유도(deriveFunctions)와 같은지 본다.
 *  2. **실행 인자** — firebase-tools 에 실제로 있는 옵션만 쓰는지(`--limit` 은 없다).
 *  3. **해석·집계** — `--json` 출력 형태, 실패를 실패로 돌려주는지, severity 기준으로 세는지.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import path from 'path';
import { createRequire } from 'module';
import {
    DEFAULT_LOG_LINES,
    MAX_LOG_LINES,
    NO_SOURCE,
    buildLogArgs,
    exportedFunctionNames,
    isValidProjectId,
    parseLogOutput,
    summarizeLogs,
    verdict,
    type LogEntry,
} from '../functionsHealth';
import { deriveFunctions } from '../publicInvokerPolicy';

const functionsSrc = path.resolve(__dirname, '..', '..', '..', 'functions', 'src');
const indexSource = (): string => readFileSync(path.join(functionsSrc, 'index.ts'), 'utf-8');

describe('대상 함수 목록 — functions/src/index.ts 에서 유도', () => {
    it('invoker 정책이 유도한 목록과 같다', () => {
        const readModule = (modulePath: string): string =>
            readFileSync(path.join(functionsSrc, `${modulePath}.ts`), 'utf-8');
        const fromPolicy = deriveFunctions(indexSource(), readModule).map(fn => fn.name);
        expect(exportedFunctionNames(indexSource())).toEqual(fromPolicy);
    });

    it('삭제된 함수는 들어 있지 않고 실제 함수는 들어 있다', () => {
        const names = exportedFunctionNames(indexSource());
        expect(names.length).toBeGreaterThan(20);
        expect(names).toEqual(expect.arrayContaining(['ocrDocument', 'holidayProxy', 'backupFirestore', 'anonymizeDeletedAuthUsers']));
        // 예전 손 목록에 남아 있던 이름 — index.ts 에서 사라진 지 오래다
        expect(names).not.toContain('onUserDelete'); // 1세대 — 2026-12-08 Node 24 전환 때 제거
        expect(names).not.toContain('autoVerifyDocument');
        expect(names).not.toContain('cleanupRateLimits');
    });
});

describe('buildLogArgs', () => {
    it('firebase-tools 에 실제로 있는 옵션만 쓴다', () => {
        expect(buildLogArgs('disability-integrated-care', 200)).toEqual([
            'functions:log', '--json', '--lines', '200', '--project', 'disability-integrated-care',
        ]);
    });

    it('설치된 firebase-tools 의 functions:log 가 --lines 를 받는다(예전 스크립트의 --limit 은 없는 옵션이었다)', () => {
        const requireFromHere = createRequire(import.meta.url);
        const src = readFileSync(
            path.join(path.dirname(requireFromHere.resolve('firebase-tools/package.json')), 'lib', 'commands', 'functions-log.js'),
            'utf-8'
        );
        expect(src).toContain('--lines <num_lines>');
    });

    it('프로젝트 ID·줄 수가 이상하면 실행 전에 막는다', () => {
        expect(isValidProjectId('disability-integrated-care')).toBe(true);
        expect(isValidProjectId('a; rm -rf /')).toBe(false);
        expect(isValidProjectId('--json')).toBe(false);
        expect(() => buildLogArgs('bad id', DEFAULT_LOG_LINES)).toThrow();
        expect(() => buildLogArgs('disability-integrated-care', 0)).toThrow();
        expect(() => buildLogArgs('disability-integrated-care', MAX_LOG_LINES + 1)).toThrow();
        expect(() => buildLogArgs('disability-integrated-care', 1.5)).toThrow();
    });
});

describe('parseLogOutput', () => {
    it('성공 JSON 의 result 배열을 돌려준다', () => {
        const out = JSON.stringify({ status: 'success', result: [{ severity: 'ERROR', textPayload: 'x' }] });
        const parsed = parseLogOutput(out);
        expect(parsed.ok).toBe(true);
        if (parsed.ok) expect(parsed.entries).toHaveLength(1);
    });

    it('로그가 없으면 빈 목록으로 성공한다', () => {
        expect(parseLogOutput(JSON.stringify({ status: 'success' }))).toEqual({ ok: true, entries: [] });
    });

    it('실패 JSON·JSON 이 아닌 출력·빈 출력은 실패로 돌려준다 — 예전처럼 조용히 통과하지 않는다', () => {
        expect(parseLogOutput(JSON.stringify({ status: 'error', error: 'Failed to authenticate' }))).toEqual({
            ok: false,
            error: 'Failed to authenticate',
        });
        expect(parseLogOutput('error: unknown option --limit').ok).toBe(false);
        expect(parseLogOutput('').ok).toBe(false);
        expect(parseLogOutput(JSON.stringify({ status: 'success', result: 'nope' })).ok).toBe(false);
    });
});

describe('summarizeLogs', () => {
    const known = ['ocrDocument', 'holidayProxy', 'onUserDelete'];
    const entry = (severity: string, labels: { function_name?: string; service_name?: string }, text = ''): LogEntry => ({
        severity,
        resource: { labels },
        textPayload: text,
    });

    it('글자가 아니라 severity 로 센다', () => {
        const summary = summarizeLogs(
            [
                entry('INFO', { service_name: 'ocrdocument' }, 'errorCount: 0 — failed 없음'),
                entry('ERROR', { service_name: 'ocrdocument' }),
                entry('CRITICAL', { service_name: 'holidayproxy' }),
                entry('WARNING', { service_name: 'holidayproxy' }),
            ],
            known
        );
        expect(summary.total).toBe(4);
        expect(summary.errors).toBe(2);
        expect(summary.warnings).toBe(1);
    });

    it('gen2 소문자 서비스 이름과 gen1 함수 이름을 index.ts 이름으로 되돌린다', () => {
        const summary = summarizeLogs(
            [
                entry('ERROR', { service_name: 'ocrdocument' }),
                entry('ERROR', { service_name: 'ocrdocument' }),
                entry('ERROR', { function_name: 'onUserDelete' }),
            ],
            known
        );
        expect(summary.errorsByFunction).toEqual([
            ['ocrDocument', 2],
            ['onUserDelete', 1],
        ]);
        expect(summary.unknownSources).toEqual([]);
    });

    it('index.ts 에 없는 출처는 따로 드러낸다', () => {
        const summary = summarizeLogs([entry('ERROR', { service_name: 'cleanupratelimits' })], known);
        expect(summary.unknownSources).toEqual(['cleanupratelimits']);
        expect(summary.errorsByFunction).toEqual([['cleanupratelimits', 1]]);
    });

    it('출처 라벨이 비면(실측: function_name 이 빈 문자열) 집계는 하되 남은 함수 후보로 보지 않는다', () => {
        const summary = summarizeLogs(
            [entry('INFO', { function_name: '' }), entry('ERROR', { function_name: '', service_name: 'askai' }), entry('ERROR', {})],
            [...known, 'askAI']
        );
        expect(summary.unknownSources).toEqual([]);
        expect(summary.errorsByFunction).toEqual([
            [NO_SOURCE, 1],
            ['askAI', 1],
        ]);
    });
});

describe('verdict', () => {
    it('에러 수에 따라 결론을 낸다', () => {
        expect(verdict(0)).toContain('에러 없음');
        expect(verdict(3)).toContain('소수 에러');
        expect(verdict(6)).toContain('빈도 높음');
    });
});
