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
