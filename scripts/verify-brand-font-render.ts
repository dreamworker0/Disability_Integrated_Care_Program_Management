import { createHash } from 'node:crypto';
import sharp from 'sharp';
import { BRAND_FONT_FAMILY } from './lib/brand-font';

const probeSvg = Buffer.from(`
  <svg xmlns="http://www.w3.org/2000/svg" width="1100" height="240">
    <text x="12" y="68" font-family="${BRAND_FONT_FAMILY}" font-size="56" font-weight="800">장애인 통합돌봄</text>
    <text x="12" y="142" font-family="${BRAND_FONT_FAMILY}" font-size="40" font-weight="500">흩어진 계획과 기록을 하나의 흐름으로</text>
    <text x="12" y="210" font-family="${BRAND_FONT_FAMILY}" font-size="36" font-weight="800">하나로 이어지는 돌봄</text>
  </svg>
`);
const { data, info } = await sharp(probeSvg)
  .ensureAlpha()
  .raw()
  .toBuffer({ resolveWithObject: true });
let paintedPixels = 0;
for (let offset = info.channels - 1; offset < data.length; offset += info.channels) {
  if (data[offset] > 0) paintedPixels += 1;
}

console.log(JSON.stringify({
  paintedPixels,
  rasterSha256: createHash('sha256').update(data).digest('hex'),
}));
