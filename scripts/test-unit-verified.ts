/**
 * 단위 테스트 실행 + 파일 누락 검증 (pre-push·ci.yml 게이트용)
 *
 * 사용법: npm run test:verified [-- <vitest run 추가 인자>]   예) npm run test:verified -- --coverage
 *
 * 1) `vitest list --filesOnly --json` 으로 이번 실행에서 돌아야 할 테스트 파일을 수집하고
 * 2) `vitest run` 을 JSON 리포터와 함께 실행한 뒤
 * 3) 수집된 파일이 리포트에 전부 있는지 확인한다.
 * 4) 실패한 테스트는 없는데 **빠진 파일만** 있으면(워커 기동 실패) 한 번만 다시 돌린다 —
 *    커버리지 실행이면 전체를, 아니면 빠진 파일만. 재실행에서도 빠지거나 실패하면 exit 1.
 *
 * 재실행을 넣은 이유(2026-10-15): 당시 이 저장소의 로컬 PC 는 self-hosted 러너를 겸해(2026-12-06
 * 제거 — do-not-reintroduce R18), 러너가 WSL 에서
 * CI·배포를 돌리는 동안 메모리가 모자라 jsdom 워커 기동이 밀렸다. 매번 다른 파일 몇 개가 빠졌고
 * 다시 돌리면 통과했다. maxWorkers 를 8→4 로 낮추는 안은 실측상 기동 실패를 줄이는 근거 없이
 * 평소 실행만 1.5~1.7배 느려져 택하지 않았다. 진짜 테스트 실패는 재실행하지 않는다(불안정한
 * 테스트를 가리지 않도록).
 *
 * 워커 기동 실패로 파일이 조용히 빠지는 사고의 배경은 scripts/lib/testFileCount.ts 참고.
 * 경로 필터(`vitest related` 등)로 일부만 돌리는 실행에는 쓰지 않는다 — 전체 실행 전용이다.
 */
import { spawnSync } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  hasTestFailures,
  missingTestFiles,
  parseListedFiles,
  parseReportedFiles,
  planRetry,
} from './lib/testFileCount';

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

const relative = (f: string): string => path.relative(ROOT, f).split(path.sep).join('/');

/** vitest run 한 번 — 종료 코드와 JSON 리포트 본문을 돌려준다. */
function runVitest(args: string[]): { status: number | null; report: string } {
  const reportPath = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'vitest-verified-')), 'report.json');
  const run = spawnSync(
    process.execPath,
    [VITEST_BIN, 'run', ...args, '--reporter=default', '--reporter=json', `--outputFile.json=${reportPath}`],
    { cwd: ROOT, stdio: 'inherit' },
  );
  if (!fs.existsSync(reportPath)) fail(`vitest 가 JSON 리포트를 남기지 않았다 (exit ${run.status})`);
  return { status: run.status, report: fs.readFileSync(reportPath, 'utf8') };
}

const userArgs = process.argv.slice(2);
const first = runVitest(userArgs);
const missing = missingTestFiles(listed, parseReportedFiles(first.report));

// 진짜 실패가 있으면 재실행하지 않는다 — 빠진 파일이 함께 있어도 실패는 실패다.
if (hasTestFailures(first.report)) {
  if (missing.length > 0) console.error(`\n⚠️  [test:verified] 실행되지 않은 파일도 ${missing.length}개 있다(워커 기동 실패).`);
  fail('실패한 테스트가 있다 — 위 출력을 확인하라. (빠진 파일 재실행은 실패가 없을 때만 한다)');
}

if (missing.length === 0) {
  if (first.status !== 0) process.exit(first.status ?? 1); // 처리되지 않은 오류 등 — 재실행하지 않는다
  console.log(`✅ [test:verified] 수집된 테스트 파일 ${listed.length}개가 모두 실행됐다.`);
  process.exit(0);
}

const retry = planRetry(userArgs, listed, missing, relative);
console.warn(`\n⚠️  [test:verified] 수집된 테스트 파일 ${listed.length}개 중 ${missing.length}개가 실행되지 않았다(실패한 테스트는 없음):`);
for (const f of missing) console.warn(`   - ${relative(f)}`);
console.warn(
  '   워커 기동 실패(`Failed to start threads worker`)로 보고 한 번만 다시 실행한다 — ' +
    (retry.scope === 'all' ? '커버리지 실행이라 전체를 다시 돈다.' : '빠진 파일만 다시 돈다.') +
    '\n   자주 보이면 이 PC 의 메모리 여유(러너 작업과 겹치는지)를 확인하라.\n',
);

const second = runVitest(retry.args);
const stillMissing = missingTestFiles(retry.expected, parseReportedFiles(second.report));
if (hasTestFailures(second.report)) fail('재실행에서 실패한 테스트가 있다 — 위 출력을 확인하라.');
if (stillMissing.length > 0) {
  console.error(`\n❌ [test:verified] 재실행에서도 ${stillMissing.length}개 파일이 실행되지 않았다:`);
  for (const f of stillMissing) console.error(`   - ${relative(f)}`);
  fail('워커 기동 실패가 반복된다 — 메모리 여유를 확인하고, 계속되면 vitest.config.js 의 maxWorkers 를 검토하라.');
}
if (second.status !== 0) process.exit(second.status ?? 1);
console.log(
  `✅ [test:verified] 수집된 테스트 파일 ${listed.length}개가 모두 실행됐다 ` +
    `(워커 기동 실패로 빠졌던 ${missing.length}개를 재실행해 통과).`,
);
