import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'url';


export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url))
    }
  },
  test: {
    pool: 'threads',
    // 워커 수를 CPU의 절반으로 제한한다. 무제한(기본값)이면 코어가 많은 머신에서 jsdom 워커가
    // 한꺼번에 뜨다가 기동이 밀려 `[vitest-pool-runner]: Timeout waiting for worker to respond`
    // → `Failed to start threads worker`로 일부 파일이 아예 시작조차 못 한다.
    // 2026-08-01 실측(16코어): 기본값은 4회 중 2회 실패(62→47파일, 15개 미기동)에 110~162초,
    // 절반 제한(=8)은 5회 연속 62파일·572테스트 통과에 69~87초 — 더 안정적이면서 더 빠르다.
    // 실패 시 파일 수가 65 미만으로 줄어드므로, 결과는 "통과" 여부와 파일 수를 함께 본다.
    maxWorkers: '50%',
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./src/__tests__/setup.ts'],
    // .claude/worktrees/** — Claude Code 에이전트가 격리 작업용으로 저장소 안에 만드는 git worktree.
    // 제외하지 않으면 그 사본의 테스트(특히 에뮬레이터가 필요한 rules 테스트)까지 단위 스위트에
    // 섞여 들어가 pre-push 가 실패한다(2026-09-26: 87 → 278 파일, 16 실패).
    exclude: ['**/node_modules/**', '**/e2e/**', '**/functions/**', 'tests/firestore-rules/**', '**/.claude/**'],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'text-summary', 'json', 'lcov'],
      // 임계값은 "실측 커버리지 바로 아래"로 유지하는 래칫(ratchet) 방식이다.
      // 테스트를 추가해 실측이 오르면 임계값도 따라 올린다. 내리는 변경은 금지.
      // (2026-08-08 실측: 전역 L22.98/S22.96/F16.14/B18.21, hooks L26.45/S26.37/F24.08/B27.07,
      //  firestore L42.36/S42.37/F35.00/B52.49 — settings 공용화 + activityPlanManager 서브훅 테스트 반영)
      thresholds: {
        // 전역(Global) 임계값
        lines: 22,
        statements: 22,
        functions: 16,
        branches: 18,
        // hooks
        'src/hooks/**': {
          lines: 26,
          functions: 24,
          branches: 27,
          statements: 26
        },
        // firestore
        'src/lib/firestore/**': {
          lines: 42,
          functions: 34,
          branches: 52,
          statements: 42
        }
      },
      include: ['src/**/*.{ts,tsx}'],
      exclude: ['src/__tests__/**', 'src/types/**', 'src/main.tsx', 'src/sw.ts', 'src/vite-env.d.ts', 'src/components/common/UpdatePrompt.tsx', 'src/components/common/InstallPrompt.tsx', 'src/components/common/IOSInstallPrompt.tsx']
    }
  }
});
