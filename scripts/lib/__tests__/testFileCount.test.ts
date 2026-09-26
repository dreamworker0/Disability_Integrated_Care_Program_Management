/**
 * 단위 테스트 파일 누락 판정 테스트.
 *
 * 워커 기동 실패로 일부 파일이 조용히 빠지는 사고를 게이트가 잡으려면, 판정이 경로 표기
 * 차이(역슬래시·드라이브 문자)에 흔들리지 않고, 입력 형식이 바뀌면 통과가 아니라 실패해야 한다.
 */
import { describe, it, expect } from 'vitest';
import {
  missingTestFiles,
  normalizeTestPath,
  parseListedFiles,
  parseReportedFiles,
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
