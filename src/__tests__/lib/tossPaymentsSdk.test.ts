import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type Loader = typeof import('../../lib/tossPaymentsSdk');

const SDK_SELECTOR = 'script[src="https://js.tosspayments.com/v2/standard"]';
const sdkScripts = () => document.head.querySelectorAll<HTMLScriptElement>(SDK_SELECTOR);

// 로더는 모듈 수준에서 대기 중인 Promise 를 들고 있으므로 테스트마다 새로 불러온다
async function freshLoader(): Promise<Loader> {
    vi.resetModules();
    return import('../../lib/tossPaymentsSdk');
}

describe('loadTossPaymentsSdk — 결제 화면 진입 시 SDK 지연 로드', () => {
    beforeEach(() => {
        delete window.TossPayments;
        sdkScripts().forEach(s => s.remove());
    });
    afterEach(() => {
        vi.useRealTimers();
        delete window.TossPayments;
        sdkScripts().forEach(s => s.remove());
    });

    it('스크립트를 한 번만 붙이고, 로드되면 TossPayments 를 돌려준다', async () => {
        const { loadTossPaymentsSdk } = await freshLoader();
        const a = loadTossPaymentsSdk();
        const b = loadTossPaymentsSdk(); // 동시 호출은 같은 로드를 기다린다
        expect(sdkScripts()).toHaveLength(1);

        const factory = vi.fn();
        window.TossPayments = factory;
        sdkScripts()[0].dispatchEvent(new Event('load'));

        await expect(a).resolves.toBe(factory);
        await expect(b).resolves.toBe(factory);
    });

    it('이미 로드돼 있으면 스크립트를 붙이지 않는다', async () => {
        const { loadTossPaymentsSdk } = await freshLoader();
        const factory = vi.fn();
        window.TossPayments = factory;
        await expect(loadTossPaymentsSdk()).resolves.toBe(factory);
        expect(sdkScripts()).toHaveLength(0);
    });

    it('로드 실패는 거부하고 태그를 치워, 다음 호출이 새로 시도한다', async () => {
        const { loadTossPaymentsSdk } = await freshLoader();
        const first = loadTossPaymentsSdk();
        sdkScripts()[0].dispatchEvent(new Event('error'));
        await expect(first).rejects.toThrow(/불러오지 못했습니다/);
        expect(sdkScripts()).toHaveLength(0);

        const second = loadTossPaymentsSdk();
        expect(sdkScripts()).toHaveLength(1);
        window.TossPayments = vi.fn();
        sdkScripts()[0].dispatchEvent(new Event('load'));
        await expect(second).resolves.toBe(window.TossPayments);
    });

    it('스크립트가 로드됐는데 TossPayments 가 없으면 실패로 다룬다', async () => {
        const { loadTossPaymentsSdk } = await freshLoader();
        const p = loadTossPaymentsSdk();
        sdkScripts()[0].dispatchEvent(new Event('load'));
        await expect(p).rejects.toThrow(/초기화 함수가 없습니다/);
    });

    it('응답이 오지 않으면 시간 초과로 실패한다 (무한 "준비 중" 방지)', async () => {
        vi.useFakeTimers();
        const { loadTossPaymentsSdk, TOSS_PAYMENTS_SDK_TIMEOUT_MS } = await freshLoader();
        const p = loadTossPaymentsSdk();
        const assertion = expect(p).rejects.toThrow(/시간이 초과/);
        vi.advanceTimersByTime(TOSS_PAYMENTS_SDK_TIMEOUT_MS);
        await assertion;
        expect(sdkScripts()).toHaveLength(0);
    });
});

describe('index.html', () => {
    it('토스페이먼츠 SDK 를 전역으로 불러오지 않는다 (결제 화면에서만 지연 로드)', () => {
        const html = readFileSync('index.html', 'utf8');
        expect(html).not.toMatch(/<script[^>]+tosspayments/i);
    });

    it('CSP 는 동적으로 붙이는 SDK 출처를 계속 허용한다', () => {
        const firebaseJson = readFileSync('firebase.json', 'utf8');
        const csp = /"Content-Security-Policy",\s*"value":\s*"([^"]+)"/.exec(firebaseJson)?.[1] ?? '';
        const scriptSrc = csp.split(';').map(d => d.trim()).find(d => d.startsWith('script-src')) ?? '';
        expect(scriptSrc).toContain('https://js.tosspayments.com');
    });
});
