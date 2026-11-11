import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { HEAVY_ON_DEMAND_CHUNK_PREFIXES, isHeavyOnDemandChunk } from '../../lib/swHeavyChunks';

const ORIGIN = 'https://app.example';
const at = (path: string, origin = ORIGIN) => new URL(path, origin);

describe('isHeavyOnDemandChunk — 앱 SW 런타임 캐시(CacheFirst) 대상', () => {
    it('해시가 붙은 무거운 청크 스크립트를 잡는다', () => {
        for (const name of ['excel-BGKjfiHN.js', 'xlsx-jjQheOkl.js', 'recharts-Ab12_cD3.js', 'image-x-Y_z1234.js']) {
            expect(isHeavyOnDemandChunk(at(`/assets/${name}`), 'script', ORIGIN), name).toBe(true);
        }
    });

    it('바우처 파서 워커는 destination 이 worker 로 와도 잡는다', () => {
        // new Worker(url) 의 요청 destination 은 'script' 가 아니다 — 예전 라우트는 이 조건으로 놓쳤다
        expect(isHeavyOnDemandChunk(at('/assets/voucherParser.worker-CANvQTtP.js'), 'worker', ORIGIN)).toBe(true);
        expect(isHeavyOnDemandChunk(at('/assets/voucherParser.worker-CANvQTtP.js'), 'script', ORIGIN)).toBe(true);
    });

    it('해시가 없는 이름은 CacheFirst 에 맡기지 않는다 (내용이 바뀌어도 URL 이 같을 수 있다)', () => {
        expect(isHeavyOnDemandChunk(at('/assets/excel.js'), 'script', ORIGIN)).toBe(false);
        expect(isHeavyOnDemandChunk(at('/excel-BGKjfiHN.js'), 'script', ORIGIN)).toBe(false);
    });

    it('다른 청크·다른 출처·스크립트가 아닌 요청은 대상이 아니다', () => {
        expect(isHeavyOnDemandChunk(at('/assets/index-BGKjfiHN.js'), 'script', ORIGIN)).toBe(false);
        // 접두사가 단어 일부일 뿐인 청크(excelExport-…)는 별도 청크다
        expect(isHeavyOnDemandChunk(at('/assets/excelExport-BGKjfiHN.js'), 'script', ORIGIN)).toBe(false);
        expect(isHeavyOnDemandChunk(at('/assets/excel-BGKjfiHN.js', 'https://cdn.example'), 'script', ORIGIN)).toBe(false);
        expect(isHeavyOnDemandChunk(at('/assets/excel-BGKjfiHN.js'), 'style', ORIGIN)).toBe(false);
        // 옛 pdf- 접두사(html2pdf 제거, do-not-reintroduce R1)는 더 이상 없다
        expect(isHeavyOnDemandChunk(at('/assets/pdf-BGKjfiHN.js'), 'script', ORIGIN)).toBe(false);
    });
});

describe('프리캐시 제외 목록과 런타임 캐시 목록의 일치', () => {
    const viteConfig = readFileSync('vite.config.js', 'utf8');
    const globIgnores = [...viteConfig.matchAll(/'\*\*\/([^']+)-\*\.js'/g)].map(m => m[1]);

    it('vite.config.js 의 globIgnores 가 HEAVY_ON_DEMAND_CHUNK_PREFIXES 와 같다', () => {
        // 어긋나면 프리캐시에서 빠졌는데 런타임 캐시도 안 되는 청크(오프라인 재사용 불가)가 생긴다
        expect([...globIgnores].sort()).toEqual([...HEAVY_ON_DEMAND_CHUNK_PREFIXES].sort());
    });
});

describe('src/sw.ts 런타임 라우트', () => {
    const sw = readFileSync('src/sw.ts', 'utf8');

    it('무거운 청크 판정은 공용 함수를 쓰고 CacheFirst 로 캐시한다', () => {
        expect(sw).toMatch(/isHeavyOnDemandChunk\(url, request\.destination, self\.location\.origin\),\s*new CacheFirst\(/);
    });

    it('앱에 없는 지도 타일(OpenStreetMap) 라우트를 다시 두지 않는다', () => {
        expect(sw).not.toMatch(/openstreetmap/i);
    });
});
