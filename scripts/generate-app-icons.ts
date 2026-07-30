/**
 * generate-app-icons — PWA/apple-touch 아이콘 PNG 재생성
 *
 * 소스는 **SVG** 다. 각 크기를 벡터에서 직접 래스터화하므로 다운스케일 누적 손실이 없다.
 * 실행: `npx tsx scripts/generate-app-icons.ts`
 *
 *   icon-512.svg      → icon-1024/512/192/180.png  (purpose="any", 둥근 모서리)
 *   icon-maskable.svg → icon-maskable-512.png      (purpose="maskable", 정사각 전면)
 *
 * 배경 (2026-07-30):
 * 1) icon-180/192/512.png 가 **모두 동일한 1024x1024 파일**이었다(MD5 일치). manifest 는 192·512 라고
 *    선언하는데 실물은 1024 라 선언이 거짓이었고, apple-touch-icon 180 도 1024 를 받고 있었다.
 * 2) icon-512.svg 는 분기 원본의 **파란 버스** 디자인이라 PNG(초록 하트)와 달랐다. manifest 에 둘 다
 *    선언돼 있어 브라우저가 고르는 자산에 따라 앱 아이콘이 바뀌었다. SVG 를 PNG 팔레트로 다시 그린 뒤,
 *    이제는 그 SVG 를 단일 원본으로 삼아 PNG 를 생성해 네 자산을 일치시킨다.
 * 3) 기존 PNG 는 연회색 여백과 그림자가 구워진 스토어 목업 이미지여서 maskable 로 부적합했다.
 *    maskable 은 정사각 전면 배경 + 중앙 80% 안전영역을 요구하므로 전용 소스를 따로 둔다.
 *
 * ⚠️ 인코딩은 palette q90 을 쓴다. 24비트로 내보내면 512 가 207KB 로 커진다(palette q90 은 약 54KB,
 *    그라데이션·그림자 밴딩이 육안으로 확인되지 않았다).
 */
import { readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import path from "node:path";
import sharp from "sharp";

const ICON_DIR = path.resolve(import.meta.dirname, "../public/icons");

/** SVG viewBox 가 512 이므로 density 384 → 약 2731px 로 렌더 후 목표 크기로 축소한다. */
const RENDER_DENSITY = 384;

interface Target {
    readonly out: string;
    readonly size: number;
    readonly source: string;
}

/** manifest.json / index.html 이 참조하는 크기와 반드시 일치해야 한다. */
const TARGETS: readonly Target[] = [
    { out: "icon-1024.png", size: 1024, source: "icon-512.svg" }, // 대형 마스터 래스터
    { out: "icon-512.png", size: 512, source: "icon-512.svg" }, // manifest any
    { out: "icon-192.png", size: 192, source: "icon-512.svg" }, // manifest any, apple-touch 192
    { out: "icon-180.png", size: 180, source: "icon-512.svg" }, // apple-touch 180
    { out: "icon-maskable-512.png", size: 512, source: "icon-maskable.svg" }, // manifest maskable
];

async function main(): Promise<void> {
    const sources = new Map<string, Buffer>();

    for (const target of TARGETS) {
        if (!sources.has(target.source)) {
            sources.set(target.source, readFileSync(path.join(ICON_DIR, target.source)));
        }
        const svg = sources.get(target.source)!;

        const buf = await sharp(svg, { density: RENDER_DENSITY })
            .resize(target.size, target.size)
            .png({ compressionLevel: 9, effort: 10, palette: true, quality: 90 })
            .toBuffer();

        const meta = await sharp(buf).metadata();
        if (meta.width !== target.size || meta.height !== target.size) {
            throw new Error(
                `${target.out}: ${meta.width}x${meta.height} (기대 ${target.size}x${target.size})`,
            );
        }

        writeFileSync(path.join(ICON_DIR, target.out), buf);
        const md5 = createHash("md5").update(buf).digest("hex").slice(0, 12);
        console.log(
            `OK   ${target.out.padEnd(22)} ${target.size}x${target.size}` +
            `  ${String(buf.length).padStart(7)} bytes  md5 ${md5}  ← ${target.source}`,
        );
    }
}

main().catch((err: unknown) => {
    console.error((err as Error).message);
    process.exit(1);
});
