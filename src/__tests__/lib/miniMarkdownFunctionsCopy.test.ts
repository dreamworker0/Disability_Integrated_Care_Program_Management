import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/**
 * 마크다운 해석기는 정본 src/lib/miniMarkdown.ts 하나다. Cloud Functions(푸시 미리보기)는
 * functions/package.json 의 prebuild 가 복사해 넣은 functions/src/utils/miniMarkdown.ts 를 쓴다.
 *
 * 복사본은 저장소에 함께 올라가고, functions 의 tsc·Jest 는 prebuild 없이 그 복사본을 그대로 읽는다.
 * 정본만 고치고 복사를 잊으면 테스트는 낡은 해석으로 통과하고 앱과 푸시가 다르게 읽는다 —
 * 그래서 두 파일이 같은지 여기서 확인한다(줄바꿈 CRLF/LF 차이는 무시).
 */
const read = (rel: string) =>
    readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8').replace(/\r\n/g, '\n');

describe('miniMarkdown functions 복사본', () => {
    it('정본과 내용이 같다 — 다르면 `cd functions && npm run build` 로 다시 복사한다', () => {
        expect(read('../../../functions/src/utils/miniMarkdown.ts')).toBe(read('../../lib/miniMarkdown.ts'));
    });
});
