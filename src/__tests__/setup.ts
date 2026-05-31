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
