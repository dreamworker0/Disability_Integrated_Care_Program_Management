import '@testing-library/jest-dom';
import 'jest-axe/extend-expect';
import { vi } from 'vitest';

// Firebase SDK 초기화 오류 방지를 위한 테스트용 가짜 환경 변수 주입
vi.stubEnv('VITE_FIREBASE_API_KEY', 'mock-api-key');
vi.stubEnv('VITE_FIREBASE_AUTH_DOMAIN', 'mock-auth-domain');
vi.stubEnv('VITE_FIREBASE_PROJECT_ID', 'mock-project-id');
vi.stubEnv('VITE_FIREBASE_STORAGE_BUCKET', 'mock-storage-bucket');
vi.stubEnv('VITE_FIREBASE_MESSAGING_SENDER_ID', 'mock-sender-id');
vi.stubEnv('VITE_FIREBASE_APP_ID', 'mock-app-id');
vi.stubEnv('VITE_FIREBASE_MEASUREMENT_ID', 'mock-measurement-id');
vi.stubEnv('VITE_RECAPTCHA_V3_SITE_KEY', 'mock-recaptcha-key');
vi.stubEnv('VITE_APPCHECK_DEBUG_TOKEN', 'mock-appcheck-token');

// Sentry SDK 를 테스트에서 실제로 불러오지 않는다.
// logger.error·Zod catch 폴백·sentry.ts 가 부르는 withSentry 는 `import('./sentryApi')` 로 @sentry/react 를
// **기다리지 않고** 동적 로드한다. 테스트가 그 경로를 밟으면 무거운 SDK 로딩이 테스트 뒤로 밀려, 파일의
// 마지막 테스트라면 환경 정리와 경합한다 — 부하가 걸린 실행(커버리지·동시 lint)에서 그 파일이 간헐 실패했다
// (2026-10-14: useUserSync "permission-denied가 아닌 에러…" — 파일 안에서 withSentry 를 부르는 유일한,
// 그리고 마지막 테스트). 실측 6개 파일이 이 경로를 밟았고 Sentry 호출을 검증하는 건 schemas/common.test.ts
// 하나뿐이라, 그 파일만 vi.unmock 으로 실제 경로를 쓴다.
vi.mock('@/lib/sentryLazy', () => ({ withSentry: vi.fn() }));
