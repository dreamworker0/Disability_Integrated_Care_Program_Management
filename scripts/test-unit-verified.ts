/**
 * 단위 테스트 실행 + 파일 누락 검증 (pre-push·ci.yml 게이트용)
 *
 * 사용법: npm run test:verified [-- <vitest run 추가 인자>]   예) npm run test:verified -- --coverage
 *
 * 1) `vitest list --filesOnly --json` 으로 이번 실행에서 돌아야 할 테스트 파일을 수집하고
 * 2) `vitest run` 을 JSON 리포터와 함께 실행한 뒤
 * 3) 수집된 파일이 리포트에 전부 있는지 확인한다. 빠진 파일이 있으면 exit 1.
 *
 * 워커 기동 실패로 파일이 조용히 빠지는 사고의 배경은 scripts/lib/testFileCount.ts 참고.
 * 경로 필터(`vitest related` 등)로 일부만 돌리는 실행에는 쓰지 않는다 — 전체 실행 전용이다.
 */
import { spawnSync } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';
import { missingTestFiles, parseListedFiles, parseReportedFiles } from './lib/testFileCount';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// npx·shell 을 거치지 않고 node 로 직접 실행한다(셸별 인자 인용 차이 회피).
const VITEST_BIN = path.join(ROOT, 'node_modules', 'vitest', 'vitest.mjs');

function fail(message: string): never {
  console.error(`❌ [test:verified] ${message}`);
  process.exit(1);
}

if (!fs.existsSync(VITEST_BIN)) fail(`vitest 실행 파일이 없다: ${VITEST_BIN} — npm ci 로 의존성을 설치하라.`);

const list = spawnSync(process.execPath, [VITEST_BIN, 'list', '--filesOnly', '--json'], {
  cwd: ROOT,
  encoding: 'utf8',
  maxBuffer: 16 * 1024 * 1024,
});
if (list.status !== 0) {
  process.stderr.write(list.stderr ?? '');
  fail(`vitest list 실패 (exit ${list.status})`);
}
const listed = parseListedFiles(list.stdout);
if (listed.length === 0) fail('수집된 테스트 파일이 0개다 — vitest.config.js 의 include/exclude 를 확인하라.');

const reportPath = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'vitest-verified-')), 'report.json');
const run = spawnSync(
  process.execPath,
  [VITEST_BIN, 'run', ...process.argv.slice(2), '--reporter=default', '--reporter=json', `--outputFile.json=${reportPath}`],
  { cwd: ROOT, stdio: 'inherit' },
);

if (!fs.existsSync(reportPath)) fail(`vitest 가 JSON 리포트를 남기지 않았다 (exit ${run.status})`);
const missing = missingTestFiles(listed, parseReportedFiles(fs.readFileSync(reportPath, 'utf8')));

if (missing.length > 0) {
  console.error(`\n❌ [test:verified] 수집된 테스트 파일 ${listed.length}개 중 ${missing.length}개가 실행되지 않았다:`);
  for (const f of missing) console.error(`   - ${path.relative(ROOT, f)}`);
  console.error(
    '   워커 기동 실패(`Failed to start threads worker`)일 가능성이 높다 — 다시 실행해 보고,\n' +
      '   재발하면 vitest.config.js 의 maxWorkers 를 낮춰라. 테스트가 통과한 것이 아니다.',
  );
  process.exit(1);
}

if (run.status !== 0) process.exit(run.status ?? 1);
console.log(`✅ [test:verified] 수집된 테스트 파일 ${listed.length}개가 모두 실행됐다.`);
