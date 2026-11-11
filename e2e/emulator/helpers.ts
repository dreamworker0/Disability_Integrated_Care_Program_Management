import type { Page } from '@playwright/test';
import { E2E_USERS } from './constants';

type Role = keyof typeof E2E_USERS;

interface E2EWindow {
    __E2E__?: {
        signIn: (email: string, password: string) => Promise<unknown>;
        signOut: () => Promise<void>;
    };
}

/**
 * 에뮬레이터 Auth로 시드 계정 로그인.
 * Google 팝업 대신 window.__E2E__ (에뮬레이터 모드 전용, src/lib/firebase.ts) 를 통해
 * signInWithEmailAndPassword 를 호출한다 — onAuthStateChanged 이후의
 * 실제 인증 파이프라인(useUserSync, Custom Claims, AuthGuard 라우팅)을 그대로 통과한다.
 */
export async function signInAs(page: Page, role: Role): Promise<void> {
    const { email, password, role: userRole } = E2E_USERS[role];
    // AuthGuard(requireGuest)가 역할별 대시보드로 보낼 때까지 대기 — 키가 아니라 계정의 실제 역할 기준
    await signInWithCredentials(page, email, password, userRole === 'admin' ? /\/admin/ : /\/employee/);
}

/**
 * 시드 상수(E2E_USERS)에 없는 계정(예: 스펙 전용 superAdmin)으로 로그인한다.
 * signInAs 와 같은 재시도·원자적 브릿지 호출을 쓰고, 로그인 후 `landing` URL 도착까지 기다린다.
 */
export async function signInWithCredentials(page: Page, email: string, password: string, landing: RegExp): Promise<void> {
    await page.goto('/login');

    // 재시도하는 일시적 실패:
    //  - Vite dev 서버 의존성 재최적화로 페이지가 강제 리로드되어 evaluate 컨텍스트 파괴
    //  - 막 기동된 Auth 에뮬레이터에 병렬 워커가 몰리며 발생하는 auth/network-request-failed
    //  - 리로드 직후 아직 __E2E__ 가 설치되지 않은 컨텍스트에서 evaluate 가 실행된 경우
    //
    // ⚠️ 대기(waitForFunction)를 evaluate 앞에 따로 두면 그 사이에 페이지가 리로드될 수 있고,
    //    그러면 대기는 성공했는데 evaluate 는 __E2E__ 없는 새 컨텍스트에서 돌아
    //    "Cannot read properties of undefined (reading 'signIn')" 로 죽는다(2026-08-02 실측:
    //    에뮬레이터 스위트 3회 중 2회 실패). 그래서 대기를 브라우저 컨텍스트 **안으로** 옮겨
    //    조회와 호출을 같은 컨텍스트에서 원자적으로 수행한다.
    for (let attempt = 1; ; attempt++) {
        try {
            await page.evaluate(
                async ({ email, password }) => {
                    const deadline = Date.now() + 15000;
                    let bridge = (window as E2EWindow).__E2E__;
                    while (!bridge && Date.now() < deadline) {
                        await new Promise((resolve) => setTimeout(resolve, 100));
                        bridge = (window as E2EWindow).__E2E__;
                    }
                    if (!bridge) throw new Error('__E2E__ bridge not installed');
                    await bridge.signIn(email, password);
                },
                { email, password }
            );
            break;
        } catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            const transient =
                msg.includes('Execution context was destroyed') ||
                msg.includes('auth/network-request-failed') ||
                msg.includes('__E2E__ bridge not installed') ||
                msg.includes("reading 'signIn'");
            if (attempt < 3 && transient) {
                // 백오프는 페이지 상태와 무관하므로 page.waitForTimeout 대신 표준 지연을 쓴다
                // (goto 실패 직후에도 안전).
                await new Promise((resolve) => setTimeout(resolve, 1000));
                continue;
            }
            throw err;
        }
    }

    await page.waitForURL(landing, { timeout: 20000 });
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

/**
 * 현재 페이지 컨텍스트에서 로그아웃.
 * signInAs 와 같은 이유로 브릿지 존재를 컨텍스트 안에서 확인한다 — 리로드 직후 호출되면
 * __E2E__ 가 아직 없어 non-null 단정이 TypeError 로 터진다.
 */
export async function signOut(page: Page): Promise<void> {
    await page.evaluate(async () => {
        const deadline = Date.now() + 10000;
        let bridge = (window as E2EWindow).__E2E__;
        while (!bridge && Date.now() < deadline) {
            await new Promise((resolve) => setTimeout(resolve, 100));
            bridge = (window as E2EWindow).__E2E__;
        }
        if (!bridge) throw new Error('__E2E__ bridge not installed');
        await bridge.signOut();
    });
}
