/**
 * firebase.json 에서 에뮬레이터 포트만 CI 전용으로 바꾼 firebase.ci-emulators.json 을 만든다.
 * 이유와 포트 목록은 scripts/lib/ciEmulatorConfig.ts 참고.
 *
 * 사용: npm run emulators:ci-config
 *       npx firebase-tools --config firebase.ci-emulators.json emulators:exec --only ... "<명령>"
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { buildCiEmulatorConfig, CI_EMULATOR_CONFIG_FILE, CI_EMULATOR_PORTS } from './lib/ciEmulatorConfig';

const root = resolve(import.meta.dirname, '..');
const source = JSON.parse(readFileSync(resolve(root, 'firebase.json'), 'utf8'));
writeFileSync(resolve(root, CI_EMULATOR_CONFIG_FILE), `${JSON.stringify(buildCiEmulatorConfig(source), null, 2)}\n`);

const { auth, firestore, storage } = CI_EMULATOR_PORTS;
console.log(`✅ ${CI_EMULATOR_CONFIG_FILE} 생성 — auth ${auth} · firestore ${firestore} · storage ${storage}`);
