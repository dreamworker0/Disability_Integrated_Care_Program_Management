import { defineConfig } from '@playwright/test';

const isCI = !!process.env.CI;

export default defineConfig({
    testDir: './e2e',
    // 에뮬레이터 기반 스위트는 별도 구성(playwright.emulator.config.ts)으로만 실행
    testIgnore: '**/emulator/**',
    timeout: 30000,
    retries: isCI ? 2 : 1,
    use: {
        baseURL: isCI ? 'http://localhost:4173' : 'http://localhost:5173',
        headless: true,
        screenshot: 'only-on-failure',
    },
    webServer: {
        command: isCI ? 'npx vite preview --port 4173' : 'npm run dev',
        port: isCI ? 4173 : 5173,
        reuseExistingServer: !isCI,
        // E2E mock auth(useAuth.tsx)는 VITE_E2E_MOCK=true 빌드에서만 활성화된다.
        // 배포 빌드에는 이 플래그가 없어 mock 경로가 번들에서 제거된다.
        //
        // ⚠️ 아래 env 가 실제로 먹는 것은 **로컬(dev 서버)뿐**이다. isCI 경로는
        // `vite preview` 로 이미 빌드된 dist/ 를 서빙하는데, Vite 는 빌드 시점에
        // env 를 굽으므로 preview 프로세스에 넘긴 값은 클라이언트 번들에 반영되지 않는다.
        // `ci.yml` 의 빌드 단계도 이 값을 주입하지 않는다 — 즉 **CI 에서 mock 인증은 꺼진 채로 돈다.**
        // (2026-08-08 확인. Actions 가 그때 처음 켜져 E2E 가 CI 에서 실행된 적이 없었다.)
        // 현재 `e2e/` 스위트는 mock 인증을 요구하지 않아 CI 에서도 전부 통과한다. 로그인 이후
        // 화면을 E2E 로 덮어야 한다면 mock 번들에 기대지 말고 `e2e/emulator/`(실인증)를 쓰거나,
        // E2E 전용 빌드 단계를 따로 만들 것. 배포 번들에 mock 을 굽는 방식은 쓰지 않는다.
        env: { VITE_E2E_MOCK: 'true' },
    },
});
