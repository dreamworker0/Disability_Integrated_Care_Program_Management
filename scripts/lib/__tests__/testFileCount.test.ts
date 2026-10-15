/**
 * 단위 테스트 파일 누락 판정 테스트.
 *
 * 워커 기동 실패로 일부 파일이 조용히 빠지는 사고를 게이트가 잡으려면, 판정이 경로 표기
 * 차이(역슬래시·드라이브 문자)에 흔들리지 않고, 입력 형식이 바뀌면 통과가 아니라 실패해야 한다.
 */
import { describe, it, expect } from 'vitest';
import {
  coverageEnabled,
  hasTestFailures,
  missingTestFiles,
  normalizeTestPath,
  parseListedFiles,
  parseReportedFiles,
  planRetry,
} from '../testFileCount';

describe('normalizeTestPath', () => {
  it('역슬래시와 드라이브 문자 대소문자 차이를 없앤다', () => {
    expect(normalizeTestPath('D:\\apps\\x\\a.test.ts')).toBe('d:/apps/x/a.test.ts');
    expect(normalizeTestPath('d:/apps/x/a.test.ts')).toBe('d:/apps/x/a.test.ts');
  });

  it('POSIX 경로는 그대로 둔다', () => {
    expect(normalizeTestPath('/home/ci/repo/Src/a.test.ts')).toBe('/home/ci/repo/Src/a.test.ts');
  });
});

describe('missingTestFiles', () => {
  it('모두 실행됐으면 빈 배열', () => {
    const files = ['/r/a.test.ts', '/r/b.test.tsx'];
    expect(missingTestFiles(files, [...files].reverse())).toEqual([]);
  });

  it('실행 결과에 없는 파일을 정렬해 돌려준다', () => {
    expect(
      missingTestFiles(['/r/c.test.ts', '/r/a.test.ts', '/r/b.test.ts'], ['/r/b.test.ts']),
    ).toEqual(['/r/a.test.ts', '/r/c.test.ts']);
  });

  it('표기만 다른 같은 경로는 실행된 것으로 본다', () => {
    expect(missingTestFiles(['D:/apps/x/a.test.ts'], ['d:\\apps\\x\\a.test.ts'])).toEqual([]);
  });
});

describe('parseListedFiles', () => {
  it('vitest list --filesOnly --json 출력에서 경로를 뽑는다', () => {
    expect(parseListedFiles('[{"file":"/r/a.test.ts"},{"file":"/r/b.test.ts"}]')).toEqual([
      '/r/a.test.ts',
      '/r/b.test.ts',
    ]);
  });

  it('형식이 다르면 통과시키지 않고 throw 한다', () => {
    expect(() => parseListedFiles('{"files":[]}')).toThrow();
    expect(() => parseListedFiles('[{"path":"/r/a.test.ts"}]')).toThrow();
  });
});

describe('parseReportedFiles', () => {
  it('JSON 리포터 출력에서 실행된 파일 경로를 뽑는다', () => {
    const report = JSON.stringify({ numTotalTests: 3, testResults: [{ name: '/r/a.test.ts', status: 'passed' }] });
    expect(parseReportedFiles(report)).toEqual(['/r/a.test.ts']);
  });

  it('testResults 가 없거나 name 이 빠지면 throw 한다', () => {
    expect(() => parseReportedFiles('{}')).toThrow();
    expect(() => parseReportedFiles('{"testResults":[{"status":"passed"}]}')).toThrow();
  });
});

describe('hasTestFailures — 재실행 여부를 가르는 "진짜 실패" 판정', () => {
  const report = (over: Record<string, unknown> = {}) =>
    JSON.stringify({
      numFailedTests: 0,
      numFailedTestSuites: 0,
      success: true,
      testResults: [{ name: '/r/a.test.ts', status: 'passed' }],
      ...over,
    });

  it('워커 기동 실패로 파일이 빠진 실행은 실패가 아니다 (실측: success true·실패 0)', () => {
    expect(hasTestFailures(report())).toBe(false);
  });

  it('실패한 테스트·스위트·파일 중 하나라도 있으면 실패다', () => {
    expect(hasTestFailures(report({ numFailedTests: 1 }))).toBe(true);
    expect(hasTestFailures(report({ numFailedTestSuites: 1 }))).toBe(true);
    expect(hasTestFailures(report({ testResults: [{ name: '/r/a.test.ts', status: 'failed' }] }))).toBe(true);
  });

  it('형식이 다르면 "실패 없음"으로 넘기지 않고 throw 한다 — 재실행이 진짜 실패를 가리지 않도록', () => {
    expect(() => hasTestFailures('{}')).toThrow();
    expect(() => hasTestFailures(JSON.stringify({ numFailedTests: '0', numFailedTestSuites: 0, testResults: [] }))).toThrow();
  });
});

describe('coverageEnabled', () => {
  it('--coverage 계열이 켜면 true, 마지막 지정이 이긴다', () => {
    expect(coverageEnabled([])).toBe(false);
    expect(coverageEnabled(['--coverage'])).toBe(true);
    expect(coverageEnabled(['--coverage', '--coverage.reporter=text-summary'])).toBe(true);
    expect(coverageEnabled(['--coverage.enabled=true'])).toBe(true);
    expect(coverageEnabled(['--coverage', '--no-coverage'])).toBe(false);
  });

  it('리포터·출력 경로만 지정해서는 켜지지 않는다', () => {
    expect(coverageEnabled(['--coverage.reporter=json-summary', '--coverage.reportsDirectory=x'])).toBe(false);
  });
});

describe('planRetry', () => {
  const listed = ['/r/src/a.test.ts', '/r/src/b.test.ts', '/r/src/c.test.ts'];
  const missing = ['/r/src/b.test.ts'];
  const toFilter = (f: string) => f.replace('/r/', '');

  it('커버리지 실행이면 전체를 다시 돈다 — 일부만 돌면 커버리지 임계치가 깨진다', () => {
    expect(planRetry(['--coverage'], listed, missing, toFilter)).toEqual({
      args: ['--coverage'],
      expected: listed,
      scope: 'all',
    });
  });

  it('커버리지가 없으면 빠진 파일만 상대 경로 필터로 다시 돈다', () => {
    expect(planRetry([], listed, missing, toFilter)).toEqual({
      args: ['src/b.test.ts'],
      expected: missing,
      scope: 'missing',
    });
  });
});
