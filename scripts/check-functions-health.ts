#!/usr/bin/env node
/**
 * Cloud Functions 상태 리포트 — 최근 로그의 에러·경고를 severity 로 세어 함수별로 보여준다.
 *
 * 사용법:
 *   npm run health                                   # 기본 프로젝트, 최근 200줄
 *   npm run health -- --project <id> --lines 500
 *   npm run health -- --dry-run                      # 조회 없이 대상 함수·실행할 명령만 출력
 *
 * 인증: `firebase login` 한 계정 또는 GOOGLE_APPLICATION_CREDENTIALS(서비스 계정 JSON).
 * 계정에 logging.logEntries.list 권한이 있어야 한다.
 *
 * 종료 코드: 로그를 읽지 못하면 1(예전에는 실패해도 0 이라 "점검 통과"로 읽혔다). 에러가 있어도
 * 리포트는 정상 종료(0)한다 — 판단은 사람이 한다(OPERATIONS.md §1 "ERROR 0건" 기준).
 *
 * 판정 로직은 lib/functionsHealth.ts(왜 이렇게 바꿨는지도 그 파일 주석 참고).
 */
import { spawnSync } from 'child_process';
import { readFileSync } from 'fs';
import { createRequire } from 'module';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';
import {
    DEFAULT_LOG_LINES,
    buildLogArgs,
    exportedFunctionNames,
    parseLogOutput,
    summarizeLogs,
    verdict,
} from './lib/functionsHealth';
import { EXPECTED_PROJECT_ID } from './lib/swConfigGuard';

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = join(__dirname, '..');

function parseArg(flag: string): string | undefined {
    const argv = process.argv.slice(2);
    const index = argv.indexOf(flag);
    if (index === -1) return undefined;
    return argv[index + 1]?.trim() || undefined;
}

const projectId = parseArg('--project') ?? process.env.FIREBASE_PROJECT_ID ?? EXPECTED_PROJECT_ID;
const linesArg = parseArg('--lines');
const lines = linesArg === undefined ? DEFAULT_LOG_LINES : Number(linesArg);
const dryRun = process.argv.includes('--dry-run');

// 함수 목록은 손으로 적지 않고 배포 진입점에서 유도한다 — 손 목록은 삭제된 함수를 계속 찾았다.
const functions = exportedFunctionNames(readFileSync(join(rootDir, 'functions', 'src', 'index.ts'), 'utf-8'));
if (functions.length === 0) {
    console.error('❌ functions/src/index.ts 에서 export 된 함수를 찾지 못했습니다 — export 형태가 바뀌었는지 확인하세요.');
    process.exit(1);
}

let args: string[];
try {
    args = buildLogArgs(projectId, lines);
} catch (error) {
    console.error(`❌ ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
}

// 루트 devDependency 로 고정된 firebase-tools 의 CLI 진입점을 node 로 직접 실행한다.
// npx·셸을 거치지 않으므로 Windows(npx.cmd·cmd.exe 리다이렉트)와 Linux 의 차이가 없다.
const requireFromHere = createRequire(import.meta.url);
const firebaseToolsDir = dirname(requireFromHere.resolve('firebase-tools/package.json'));
const firebaseBin = join(firebaseToolsDir, 'lib', 'bin', 'firebase.js');

console.log('📊 Cloud Functions 상태 리포트');
console.log('═'.repeat(50));
console.log(`프로젝트: ${projectId}`);
console.log(`검사 대상: ${functions.length}개 함수 (functions/src/index.ts)`);
console.log(`조회 범위: 최근 ${lines}줄\n`);

if (dryRun) {
    console.log('[dry-run] 실행할 명령:');
    console.log(`  node ${firebaseBin} ${args.join(' ')}`);
    console.log(`\n[dry-run] 대상 함수: ${functions.join(', ')}`);
    process.exit(0);
}

const result = spawnSync(process.execPath, [firebaseBin, ...args], {
    encoding: 'utf-8',
    timeout: 60_000,
    maxBuffer: 64 * 1024 * 1024,
    // stdout 은 JSON 으로 받아 해석하고, stderr(경고·업데이트 알림)는 그대로 보여 준다.
    stdio: ['ignore', 'pipe', 'inherit'],
});

if (result.error) {
    console.error(`❌ firebase-tools 실행 실패: ${result.error.message}`);
    process.exit(1);
}

const parsed = parseLogOutput(result.stdout ?? '');
if (!parsed.ok) {
    console.error('❌ 로그 조회 실패 — 인증(firebase login 또는 GOOGLE_APPLICATION_CREDENTIALS)·권한·네트워크를 확인하세요.');
    console.error(`   상세: ${parsed.error.slice(0, 300)}`);
    process.exit(1);
}

const summary = summarizeLogs(parsed.entries, functions);

console.log(`전체 로그 항목: ${summary.total}`);
console.log(`   🔴 에러(ERROR 이상): ${summary.errors}`);
console.log(`   🟡 경고(WARNING): ${summary.warnings}`);

if (summary.errorsByFunction.length > 0) {
    console.log('\n함수별 에러 빈도:');
    for (const [fn, count] of summary.errorsByFunction) {
        console.log(`   ${fn}: ${count}회`);
    }
}

if (summary.unknownSources.length > 0) {
    console.log('\nℹ️  index.ts 에 없는 출처의 로그 — 삭제했는데 배포에 남은 함수일 수 있습니다:');
    console.log(`   ${summary.unknownSources.join(', ')}`);
}

console.log('\n' + '═'.repeat(50));
console.log(verdict(summary.errors));
