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
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./src/__tests__/setup.ts'],
    exclude: ['**/node_modules/**', '**/e2e/**', '**/functions/**', 'tests/firestore-rules/**'],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'text-summary', 'json', 'lcov'],
      // 임계값은 "실측 커버리지 바로 아래"로 유지하는 래칫(ratchet) 방식이다.
      // 테스트를 추가해 실측이 오르면 임계값도 따라 올린다. 내리는 변경은 금지.
      // (2026-06-18 실측: 전역 L16.0/S15.9/F11.2/B15.0, hooks L17+, firestore L29.3/S29.7/F22.9/B45.5)
      thresholds: {
        // 전역(Global) 임계값
        lines: 15,
        statements: 15,
        functions: 11,
        branches: 14,
        // hooks
        'src/hooks/**': {
          lines: 16,
          functions: 14,
          branches: 20,
          statements: 16
        },
        // firestore
        'src/lib/firestore/**': {
          lines: 28,
          functions: 22,
          branches: 44,
          statements: 28
        }
      },
      include: ['src/**/*.{ts,tsx}'],
      exclude: ['src/__tests__/**', 'src/types/**', 'src/main.tsx', 'src/sw.ts', 'src/vite-env.d.ts', 'src/components/common/UpdatePrompt.tsx', 'src/components/common/InstallPrompt.tsx', 'src/components/common/IOSInstallPrompt.tsx']
    }
  }
});
