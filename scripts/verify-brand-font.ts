import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { access, readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  BRAND_FONT_CONFIG_FILE,
  BRAND_FONT_FAMILY,
  BRAND_FONT_FILE,
  configureBrandFontEnvironment,
} from './lib/brand-font';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const licenseFile = join(root, 'scripts', 'assets', 'fonts', 'OFL.txt');
const generatorFile = join(root, 'scripts', 'generate-brand-assets.ts');
const rendererFile = join(root, 'scripts', 'render-brand-assets.ts');
const probeRendererFile = join(root, 'scripts', 'verify-brand-font-render.ts');
const expectedFontSha256 = '3090ccde0442bb347aa7685d9ba8b17436a60682df6e8f92a9a670de14056e22';

function decodeUtf16Be(value: Buffer): string {
  const swapped = Buffer.alloc(value.length);
  for (let index = 0; index + 1 < value.length; index += 2) {
    swapped[index] = value[index + 1];
    swapped[index + 1] = value[index];
  }
  return swapped.toString('utf16le').replaceAll('\u0000', '');
}

function readSfntNames(font: Buffer): string[] {
  const tableCount = font.readUInt16BE(4);
  let nameTableOffset = -1;

  for (let index = 0; index < tableCount; index += 1) {
    const recordOffset = 12 + index * 16;
    if (font.toString('ascii', recordOffset, recordOffset + 4) === 'name') {
      nameTableOffset = font.readUInt32BE(recordOffset + 8);
      break;
    }
  }

  if (nameTableOffset < 0) {
    throw new Error('PretendardVariable.ttf: missing SFNT name table');
  }

  const recordCount = font.readUInt16BE(nameTableOffset + 2);
  const stringsOffset = nameTableOffset + font.readUInt16BE(nameTableOffset + 4);
  const names = new Set<string>();

  for (let index = 0; index < recordCount; index += 1) {
    const recordOffset = nameTableOffset + 6 + index * 12;
    const platformId = font.readUInt16BE(recordOffset);
    const nameId = font.readUInt16BE(recordOffset + 6);
    if (![1, 4, 6, 16].includes(nameId)) continue;

    const length = font.readUInt16BE(recordOffset + 8);
    const offset = font.readUInt16BE(recordOffset + 10);
    const value = font.subarray(stringsOffset + offset, stringsOffset + offset + length);
    const decoded = platformId === 0 || platformId === 3
      ? decodeUtf16Be(value)
      : value.toString('latin1');
    if (decoded.trim()) names.add(decoded.trim());
  }

  return [...names];
}

await Promise.all([access(BRAND_FONT_FILE), access(BRAND_FONT_CONFIG_FILE), access(licenseFile)]);

const [font, fontConfig, license, generator, renderer] = await Promise.all([
  readFile(BRAND_FONT_FILE),
  readFile(BRAND_FONT_CONFIG_FILE, 'utf8'),
  readFile(licenseFile, 'utf8'),
  readFile(generatorFile, 'utf8'),
  readFile(rendererFile, 'utf8'),
]);

const fontSha256 = createHash('sha256').update(font).digest('hex');
if (fontSha256 !== expectedFontSha256) {
  throw new Error(`PretendardVariable.ttf: expected SHA-256 ${expectedFontSha256}, got ${fontSha256}`);
}

const fontNames = readSfntNames(font);
if (!fontNames.includes(BRAND_FONT_FAMILY)) {
  throw new Error(`PretendardVariable.ttf: unexpected SFNT names: ${fontNames.join(', ')}`);
}
if (!fontConfig.includes('<reset-dirs/>') || !fontConfig.includes('<dir prefix="relative">.</dir>')) {
  throw new Error('fonts.conf must isolate rendering to the vendored font directory');
}
if (!license.includes('SIL OPEN FONT LICENSE Version 1.1')) {
  throw new Error('OFL.txt must contain the Pretendard SIL Open Font License');
}

const configureIndex = generator.indexOf('await configureBrandFontEnvironment()');
const rendererSpawnIndex = generator.indexOf('const renderer = spawn(');
if (configureIndex < 0 || rendererSpawnIndex < 0 || configureIndex > rendererSpawnIndex) {
  throw new Error('generate-brand-assets.ts must configure the local font before starting the renderer');
}
if (!renderer.includes("import sharp from 'sharp'")) {
  throw new Error('render-brand-assets.ts must render through Sharp in the configured child process');
}

await configureBrandFontEnvironment();
const probe = spawn(
  process.execPath,
  ['--import', 'tsx', probeRendererFile],
  {
    cwd: root,
    env: process.env,
    stdio: ['ignore', 'pipe', 'pipe'],
  },
);
let probeOutput = '';
let probeError = '';
probe.stdout.setEncoding('utf8');
probe.stderr.setEncoding('utf8');
probe.stdout.on('data', (chunk: string) => {
  probeOutput += chunk;
});
probe.stderr.on('data', (chunk: string) => {
  probeError += chunk;
});
const probeExitCode = await new Promise<number | null>((resolve, reject) => {
  probe.once('error', reject);
  probe.once('exit', resolve);
});
if (probeExitCode !== 0 || probeError.trim()) {
  throw new Error(`Configured Pretendard render probe failed: ${probeError.trim() || `exit ${probeExitCode}`}`);
}
const paintedPixels = Number.parseInt(probeOutput.trim(), 10);
if (paintedPixels < 100) {
  throw new Error(`Local-only Pretendard render probe painted only ${paintedPixels} pixels`);
}

console.log(`Verified local font: ${BRAND_FONT_FAMILY}`);
console.log(`SHA-256: ${fontSha256}`);
console.log(`Local-only Korean glyph probe: ${paintedPixels} painted pixels`);
