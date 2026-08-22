import type { Page } from '@playwright/test';
import { E2E_USERS } from './constants';

type Role = keyof typeof E2E_USERS;

/** src/lib/firebase.ts 가 에뮬레이터 모드에서만 설치하는 테스트 브릿지 */
interface E2EWindow {
    __E2E__?: Record<string, (...args: unknown[]) => Promise<unknown>>;
}

/** readDoc 브릿지의 반환 형태 (firestore.rules read 인가 판정) */
export interface ReadDocResult {
    ok: boolean;
    exists?: boolean;
    code?: string;
}

/**
 * window.__E2E__ 브릿지 메서드를 호출한다. 모든 브릿지 호출이 반드시 거쳐야 하는 관문이다.
 *
 * 두 가지를 함께 해결한다.
 *
 * 1. **브릿지 조회와 호출을 같은 컨텍스트에서 원자적으로** 수행한다.
 *    대기(waitForFunction)를 evaluate 앞에 따로 두면 그 사이에 페이지가 리로드될 수 있고,
 *    그러면 대기는 성공했는데 evaluate 는 __E2E__ 없는 새 컨텍스트에서 돌아
 *    "Cannot read properties of undefined" 로 죽는다(2026-08-02 실측: 에뮬레이터 스위트
 *    3회 중 2회 실패). 그래서 대기를 브라우저 컨텍스트 **안으로** 옮긴다.
 *
 * 2. **일시적 실패를 재시도**한다.
 *    - Vite dev 서버 의존성 재최적화로 페이지가 강제 리로드되어 evaluate 컨텍스트 파괴
 *    - 로그인 직후 역할 대시보드 리다이렉트가 evaluate 와 겹쳐 컨텍스트 파괴
 *    - 막 기동된 Auth 에뮬레이터에 병렬 워커가 몰리며 발생하는 auth/network-request-failed
 *    - 리로드 직후 아직 __E2E__ 가 설치되지 않은 컨텍스트에서 evaluate 가 실행된 경우
 */
async function callBridge<T>(
    page: Page,
    method: string,
    args: unknown[] = [],
    bridgeTimeoutMs = 15000,
): Promise<T> {
    for (let attempt = 1; ; attempt++) {
        try {
            return (await page.evaluate(
                async ({ method, args, bridgeTimeoutMs }) => {
                    const deadline = Date.now() + bridgeTimeoutMs;
                    let bridge = (window as E2EWindow).__E2E__;
                    while (!bridge && Date.now() < deadline) {
                        await new Promise((resolve) => setTimeout(resolve, 100));
                        bridge = (window as E2EWindow).__E2E__;
                    }
                    if (!bridge) throw new Error('__E2E__ bridge not installed');
                    const fn = bridge[method];
                    if (typeof fn !== 'function') throw new Error(`__E2E__.${method} is not a function`);
                    return await fn(...args);
                },
                { method, args, bridgeTimeoutMs }
            )) as T;
        } catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            const transient =
                msg.includes('Execution context was destroyed') ||
                msg.includes('auth/network-request-failed') ||
                msg.includes('__E2E__ bridge not installed') ||
                msg.includes('is not a function') ||
                // 리로드로 브릿지가 사라진 컨텍스트에서 프로퍼티를 읽은 경우
                msg.includes('Cannot read properties of undefined');
            if (attempt < 3 && transient) {
                // 백오프는 페이지 상태와 무관하므로 page.waitForTimeout 대신 표준 지연을 쓴다
                // (goto 실패 직후에도 안전).
                await new Promise((resolve) => setTimeout(resolve, 1000));
                continue;
            }
            throw err;
        }
    }
}

/**
 * 에뮬레이터 Auth로 시드 계정 로그인.
 * Google 팝업 대신 window.__E2E__ (에뮬레이터 모드 전용, src/lib/firebase.ts) 를 통해
 * signInWithEmailAndPassword 를 호출한다 — onAuthStateChanged 이후의
 * 실제 인증 파이프라인(useUserSync, Custom Claims, AuthGuard 라우팅)을 그대로 통과한다.
 */
export async function signInAs(page: Page, role: Role): Promise<void> {
    const { email, password } = E2E_USERS[role];
    await signInWithCredentials(page, email, password);

    // AuthGuard(requireGuest)가 역할별 대시보드로 보낼 때까지 대기
    await page.waitForURL(role === 'admin' ? /\/admin/ : /\/employee/, { timeout: 20000 });
}

/**
 * 시드 계정이 아닌 임의 계정(예: 스펙 전용 superAdmin)으로 로그인한다.
 * 리다이렉트 대기는 호출 측이 자기 역할에 맞게 한다 — 여기서는 로그인까지만 책임진다.
 */
export async function signInWithCredentials(page: Page, email: string, password: string): Promise<void> {
    await page.goto('/login');
    await callBridge(page, 'signIn', [email, password]);
}

/**
 * signInAs 직후 인앱 리다이렉트와 겹쳐 발생하는 goto 실패를 재시도로 흡수한다.
 * 경합 형태가 두 가지다: net::ERR_ABORTED, 그리고 로그인 후 역할 대시보드 리다이렉트가
 * 끼어드는 "is interrupted by another navigation".
 */
export async function gotoWithRetry(page: Page, path: string): Promise<void> {
    for (let i = 1; ; i++) {
        try {
            await page.goto(path);
            return;
        } catch (e) {
            if (i < 3 && /ERR_ABORTED|interrupted by another navigation/.test(String(e))) {
                await new Promise((resolve) => setTimeout(resolve, 1000));
                continue;
            }
            throw e;
        }
    }
}

/** 현재 페이지 컨텍스트에서 로그아웃. (브릿지 경합 처리는 callBridge 가 담당) */
export async function signOut(page: Page): Promise<void> {
    await callBridge(page, 'signOut', [], 10000);
}

/**
 * 현재 로그인 사용자 권한으로 Firestore 문서 1건을 직접 읽어 rules 인가를 판정한다.
 *
 * 로그인 직후 호출되는 일이 많아, 인앱 리다이렉트나 dev 서버 리로드가 evaluate 와 겹쳐
 * "Execution context was destroyed" 로 깨지곤 했다(스펙 안에서 맨 page.evaluate 로
 * 호출하던 동안 간헐 실패). callBridge 를 거쳐 재시도·원자적 조회를 함께 받는다.
 */
export function readDoc(page: Page, path: string): Promise<ReadDocResult> {
    return callBridge<ReadDocResult>(page, 'readDoc', [path]);
}
