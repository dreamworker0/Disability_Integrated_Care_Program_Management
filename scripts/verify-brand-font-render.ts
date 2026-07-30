import sharp from 'sharp';
import { BRAND_FONT_FAMILY } from './lib/brand-font';

const probeSvg = Buffer.from(`
  <svg xmlns="http://www.w3.org/2000/svg" width="420" height="100">
    <text x="12" y="72" font-family="${BRAND_FONT_FAMILY}" font-size="56" font-weight="800">
      프리텐다드
    </text>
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

console.log(paintedPixels);
