/**
 * generate-app-icons — PWA/apple-touch 아이콘 PNG 재생성
 *
 * 마스터 `public/icons/icon-1024.png` 하나에서 manifest·index.html 이 선언한 크기대로
 * 실제 리사이즈한다. 실행: `npx tsx scripts/generate-app-icons.ts`
 *
 * 배경 — 2026-07-30 이전에는 icon-180/192/512.png 가 **모두 동일한 1024x1024 파일**이었다
 * (MD5 일치). manifest 는 192·512 라고 선언하는데 실물은 1024 라 선언이 거짓이었고,
 * apple-touch-icon 180 도 1024 를 받고 있었다. 그래서 마스터를 icon-1024.png 로 분리하고
 * 나머지는 이 스크립트로만 생성한다.
 *
 * ⚠️ 마스터는 반드시 icon-1024.png 에서 읽는다. icon-512.png 를 소스로 쓰면 재실행 시
 *    업스케일이 되어 화질이 계속 나빠진다(아래 크기 검사로 막아두었다).
 *
 * ⚠️ 인코딩은 palette q90 을 쓴다. 24비트로 내보내면 512 가 207KB 로 마스터(165KB)보다
 *    커진다. palette q90 은 54KB 이고 그라데이션·그림자 밴딩이 육안으로 확인되지 않았다.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import path from "node:path";
import sharp from "sharp";

const ICON_DIR = path.resolve(import.meta.dirname, "../public/icons");
const MASTER = "icon-1024.png";

/** manifest.json / index.html 이 참조하는 크기와 반드시 일치해야 한다. */
const TARGETS: ReadonlyArray<readonly [string, number]> = [
    ["icon-512.png", 512], // manifest: any + maskable
    ["icon-192.png", 192], // manifest: any, index.html apple-touch-icon 192
    ["icon-180.png", 180], // index.html apple-touch-icon 180
];

async function main(): Promise<void> {
    const masterPath = path.join(ICON_DIR, MASTER);
    const master = readFileSync(masterPath);
    const meta = await sharp(master).metadata();

    console.log(`마스터: ${MASTER} — ${meta.width}x${meta.height}, ${master.length} bytes`);
    if (meta.width !== 1024 || meta.height !== 1024) {
        // 업스케일 방지 가드 — 마스터가 아닌 파일을 소스로 지목했을 때 조용히 화질을 망치지 않게 한다.
        throw new Error(`마스터가 1024x1024 가 아닙니다 (${meta.width}x${meta.height}) — 중단`);
    }

    let failed = false;
    for (const [name, size] of TARGETS) {
        const out = await sharp(master)
            .resize(size, size, { fit: "cover", kernel: "lanczos3" })
            .png({ compressionLevel: 9, effort: 10, palette: true, quality: 90 })
            .toBuffer();

        const written = await sharp(out).metadata();
        if (written.width !== size || written.height !== size) {
            console.error(`FAIL ${name}: ${written.width}x${written.height} (기대 ${size}x${size})`);
            failed = true;
            continue;
        }

        writeFileSync(path.join(ICON_DIR, name), out);
        const md5 = createHash("md5").update(out).digest("hex").slice(0, 12);
        console.log(`OK   ${name} — ${size}x${size}, ${out.length} bytes, md5 ${md5}`);
    }

    if (failed) throw new Error("일부 아이콘 생성 실패");
}

main().catch((err: unknown) => {
    console.error((err as Error).message);
    process.exit(1);
});
