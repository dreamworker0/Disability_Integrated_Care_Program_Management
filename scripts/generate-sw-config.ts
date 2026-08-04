// FCM Service Worker에 Firebase 설정을 빌드 시 자동 주입
//
// 생성 대상 public/firebase-messaging-sw.js 는 git 에 추적되는 생성물이다.
// 남의 프로젝트 설정으로 덮어쓰거나 빈 설정으로 백지화하는 사고를 막기 위해
// 판정은 lib/swConfigGuard.ts 로 분리했다(사유·배경은 그 파일 주석 참고).
import { readFileSync, writeFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import { config } from 'dotenv';
import { EXPECTED_PROJECT_ID, swConfigDecision } from './lib/swConfigGuard';

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = join(__dirname, '..');

// Vite 와 같은 우선순위를 따른다: 이미 설정된 process.env > .env.local > .env.
// dotenv 는 기존 값을 덮어쓰지 않으므로 .env.local 을 먼저 읽는다.
// (기존에는 .env 만 읽어, .env.local 만 둔 머신에서 설정이 조용히 비었다)
config({ path: join(rootDir, '.env.local') });
config({ path: join(rootDir, '.env') });

const decision = swConfigDecision({ env: process.env, expectedProjectId: EXPECTED_PROJECT_ID });

if (decision.action === 'skip') {
    // 빌드를 죽이지는 않는다 — 이 저장소의 유일한 검증 게이트인 pre-push 가 build 를
    // 포함하므로, 여기서 exit 1 을 하면 설정 없는 환경에서는 푸시 자체가 막힌다.
    // 대신 추적 파일을 건드리지 않고 사유를 크게 남긴다.
    console.warn('\n⚠️  firebase-messaging-sw.js 생성을 건너뜁니다\n');
    console.warn(decision.reason);
    console.warn('');
    process.exit(0);
}

const template = readFileSync(
    join(rootDir, 'public', 'firebase-messaging-sw.template.js'),
    'utf-8'
);

const output = template
    .replace('__FIREBASE_API_KEY__', process.env.VITE_FIREBASE_API_KEY || '')
    .replace('__FIREBASE_AUTH_DOMAIN__', process.env.VITE_FIREBASE_AUTH_DOMAIN || '')
    .replace('__FIREBASE_PROJECT_ID__', process.env.VITE_FIREBASE_PROJECT_ID || '')
    .replace('__FIREBASE_STORAGE_BUCKET__', process.env.VITE_FIREBASE_STORAGE_BUCKET || '')
    .replace('__FIREBASE_MESSAGING_SENDER_ID__', process.env.VITE_FIREBASE_MESSAGING_SENDER_ID || '')
    .replace('__FIREBASE_APP_ID__', process.env.VITE_FIREBASE_APP_ID || '');

writeFileSync(
    join(rootDir, 'public', 'firebase-messaging-sw.js'),
    output,
    'utf-8'
);

console.log(`✅ firebase-messaging-sw.js generated from template (${EXPECTED_PROJECT_ID})`);
