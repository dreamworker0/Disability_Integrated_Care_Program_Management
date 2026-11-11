/**
 * 앱 서비스워커(src/sw.ts)의 "무거운 on-demand 청크" 판정.
 *
 * 특정 화면·동작에서만 쓰는 큰 청크는 설치 시 프리캐시하지 않고(vite.config.js 의 globIgnores),
 * 처음 요청될 때 받아 런타임 캐시에 둔다. 두 목록이 어긋나면 프리캐시에서 빠졌는데 런타임 캐시도
 * 안 되는 청크(오프라인 재사용 불가)나, 프리캐시와 런타임 캐시에 이중으로 담기는 청크가 생기므로
 * 접두사 목록은 여기 한 곳에 두고 `src/__tests__/lib/swHeavyChunks.test.ts` 가 vite.config.js 와 대조한다.
 *
 * - excel·xlsx: 엑셀 내보내기/가져오기(exceljs, @e965/xlsx)
 * - recharts: 통계 차트
 * - image: browser-image-compression (사진 첨부)
 * - voucherParser.worker: 바우처 결제 엑셀 파싱 Web Worker (xlsx 를 통째로 포함해 ~120KB gz).
 *   관리자의 바우처 업로드에서만 쓰이고 업로드 자체가 온라인 조회를 요구하므로 오프라인 선다운로드 가치가 없다.
 */
export const HEAVY_ON_DEMAND_CHUNK_PREFIXES = [
    'excel',
    'recharts',
    'xlsx',
    'image',
    'voucherParser.worker',
] as const;

const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Vite 기본 출력 이름 `assets/[name]-[hash].js` — 해시가 붙은 파일만 대상이다.
// 해시가 내용에 따라 바뀌므로 같은 URL 의 내용은 불변이고, 그래서 CacheFirst 가 안전하다.
const HEAVY_CHUNK_PATH = new RegExp(
    `^/assets/(?:${HEAVY_ON_DEMAND_CHUNK_PREFIXES.map(escapeRegExp).join('|')})-[A-Za-z0-9_-]{8,}\\.js$`,
);

/**
 * 요청이 런타임 캐시 대상인 무거운 청크인지.
 * Web Worker 스크립트(`new Worker(url)`)의 요청 destination 은 'script' 가 아니라 'worker' 다.
 */
export function isHeavyOnDemandChunk(url: URL, destination: string, swOrigin: string): boolean {
    if (url.origin !== swOrigin) return false;
    if (destination !== 'script' && destination !== 'worker') return false;
    return HEAVY_CHUNK_PATH.test(url.pathname);
}
