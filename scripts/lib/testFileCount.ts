/**
 * 단위 테스트 "파일 누락" 판정 — 수집된 테스트 파일과 실제로 실행된 파일을 비교한다.
 *
 * jsdom 워커가 기동 타임아웃(`Failed to start threads worker`)에 걸리면 일부 파일이 아예
 * 시작조차 못 한 채 나머지만 초록으로 끝난다. 2026-08-01(16코어, 62→47파일)과 2026-09-25
 * (Windows 로컬, 83→79파일)에 실제로 일어났고, 그때마다 "파일 수가 평소보다 적은지"를 사람이
 * 눈으로 확인해야 했다. 기대 파일 수를 문서에 하드코딩하면 테스트가 늘 때마다 낡으므로,
 * 기준은 매 실행 시 `vitest list --filesOnly` 로 새로 수집한다.
 */

/** 경로 비교용 정규화 — 역슬래시·드라이브 문자 대소문자 차이를 없앤다. */
export function normalizeTestPath(p: string): string {
  const slashed = p.replace(/\\/g, '/');
  return /^[A-Za-z]:\//.test(slashed) ? slashed[0].toLowerCase() + slashed.slice(1) : slashed;
}

/** `vitest list --filesOnly --json` 출력(`[{ file }]`)에서 파일 경로를 뽑는다. 형식이 다르면 throw. */
export function parseListedFiles(json: string): string[] {
  const parsed: unknown = JSON.parse(json);
  if (!Array.isArray(parsed)) throw new Error('vitest list 출력이 배열이 아니다');
  return parsed.map((entry, i) => {
    const file = (entry as { file?: unknown } | null)?.file;
    if (typeof file !== 'string') throw new Error(`vitest list 출력 ${i}번째 항목에 file 이 없다`);
    return file;
  });
}

/** vitest JSON 리포터 출력(`{ testResults: [{ name }] }`)에서 실행된 파일 경로를 뽑는다. 형식이 다르면 throw. */
export function parseReportedFiles(json: string): string[] {
  const parsed = JSON.parse(json) as { testResults?: unknown } | null;
  const results = parsed?.testResults;
  if (!Array.isArray(results)) throw new Error('vitest JSON 리포트에 testResults 배열이 없다');
  return results.map((r, i) => {
    const name = (r as { name?: unknown } | null)?.name;
    if (typeof name !== 'string') throw new Error(`vitest JSON 리포트 ${i}번째 결과에 name 이 없다`);
    return name;
  });
}

/** 수집됐지만 실행 결과에 없는 파일 목록(원래 표기 유지, 정렬). */
export function missingTestFiles(listed: string[], reported: string[]): string[] {
  const ran = new Set(reported.map(normalizeTestPath));
  return listed.filter((f) => !ran.has(normalizeTestPath(f))).sort();
}

/**
 * JSON 리포트에 실제로 실패한 테스트·파일이 있는가. 형식이 다르면 throw.
 *
 * 워커 기동 실패로 빠진 파일은 리포트에 아예 나타나지 않고, 그 실행도 `success: true`·
 * `numFailedTests: 0` 으로 찍힌다(2026-10-14 실측 — 92~100개만 실행된 리포트 16건 모두 그랬다).
 * 그래서 "실패가 있다"는 이 값들로만 판정하고, 빠진 파일은 missingTestFiles 로 따로 본다.
 */
export function hasTestFailures(json: string): boolean {
  const parsed = JSON.parse(json) as
    | { numFailedTests?: unknown; numFailedTestSuites?: unknown; testResults?: unknown }
    | null;
  const { numFailedTests, numFailedTestSuites, testResults } = parsed ?? {};
  if (typeof numFailedTests !== 'number' || typeof numFailedTestSuites !== 'number' || !Array.isArray(testResults)) {
    throw new Error('vitest JSON 리포트에 numFailedTests·numFailedTestSuites·testResults 가 없다');
  }
  return (
    numFailedTests > 0 ||
    numFailedTestSuites > 0 ||
    testResults.some((r) => (r as { status?: unknown } | null)?.status === 'failed')
  );
}

/** vitest run 인자로 커버리지가 켜졌는가 (마지막에 나온 지정이 이긴다). vitest.config.js 는 기본으로 끈다. */
export function coverageEnabled(args: readonly string[]): boolean {
  let enabled = false;
  for (const a of args) {
    if (a === '--coverage' || a === '--coverage.enabled' || a === '--coverage.enabled=true') enabled = true;
    else if (a === '--no-coverage' || a === '--coverage.enabled=false') enabled = false;
  }
  return enabled;
}

/**
 * 워커 기동 실패로 빠진 파일을 한 번 더 돌릴 때의 인자와, 그 재실행에서 반드시 실행돼야 할 파일.
 *
 * 커버리지 실행이면 **전체를 다시** 돈다 — 빠진 파일만 돌리면 커버리지가 그 일부로 다시 계산돼
 * 임계치 검사가 깨진다. 커버리지가 없으면 빠진 파일만 필터로 넘긴다(대개 몇 초).
 * 필터는 저장소 기준 상대 경로(`/` 구분)로 넘긴다 — vitest 는 위치 인자를 파일 경로의 부분 문자열로 맞춘다.
 */
export function planRetry(
  args: readonly string[],
  listed: readonly string[],
  missing: readonly string[],
  toFilter: (file: string) => string,
): { args: string[]; expected: string[]; scope: 'all' | 'missing' } {
  if (coverageEnabled(args)) return { args: [...args], expected: [...listed], scope: 'all' };
  return { args: [...args, ...missing.map(toFilter)], expected: [...missing], scope: 'missing' };
}
