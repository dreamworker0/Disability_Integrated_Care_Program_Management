import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const css = readFileSync('src/index.css', 'utf8');
const publicThemeSource = [
  readFileSync('src/components/auth/LandingPage.tsx', 'utf8'),
  readFileSync('src/components/common/PublicNav.tsx', 'utf8'),
].join('\n');

function readHexToken(name: string): string {
  const match = css.match(new RegExp(`${name}:\\s*(#[0-9A-Fa-f]{6})`));
  if (!match) throw new Error(`Missing color token: ${name}`);
  return match[1].toUpperCase();
}

function luminance(hex: string): number {
  const channels = [1, 3, 5].map((start) => Number.parseInt(hex.slice(start, start + 2), 16) / 255);
  const [red, green, blue] = channels.map((value) =>
    value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4,
  );
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

function contrastOnWhite(hex: string): number {
  return 1.05 / (luminance(hex) + 0.05);
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

function listSourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) return name === '__tests__' ? [] : listSourceFiles(full);
    return /\.(tsx?|css)$/.test(name) && !/\.test\./.test(name) ? [full] : [];
  });
}

describe('integrated care theme', () => {
  it('uses the approved violet, mint, and lavender-surface anchors', () => {
    expect(readHexToken('--color-primary-600')).toBe('#5740C8');
    expect(readHexToken('--color-accent-600')).toBe('#137765');
    expect(readHexToken('--color-surface-50')).toBe('#FAF9FF');
    expect(css).toMatch(/--app-canvas:\s*radial-gradient/);
    expect(css).toContain('--app-card-bg: rgba(255, 255, 255, 0.84)');
    expect(css).not.toContain('--color-primary-600: #2563eb');
  });

  it('keeps solid brand buttons readable with white text', () => {
    expect(contrastOnWhite(readHexToken('--color-primary-600'))).toBeGreaterThanOrEqual(4.5);
    expect(contrastOnWhite(readHexToken('--color-accent-600'))).toBeGreaterThanOrEqual(4.5);
  });

  it('routes the public landing palette through brand tokens', () => {
    expect(publicThemeSource).toContain('bg-surface-950');
    expect(publicThemeSource).toContain('from-primary-600');
    expect(publicThemeSource).not.toMatch(/\b(?:indigo|violet|purple|pink|slate)-\d{2,3}\b/);
  });

  it('light-mode secondary text (surface-500) meets WCAG AA 4.5:1 on light surfaces', () => {
    // 라이트 모드 전용 재정의 — 다크 모드는 @theme 의 원래 값을 쓴다
    const light = css.match(/html:not\(\.dark\)\s*\{[^}]*--color-surface-500:\s*(#[0-9A-Fa-f]{6})/);
    expect(light).not.toBeNull();
    const surface500 = light![1].toUpperCase();
    for (const bg of ['#FFFFFF', readHexToken('--color-surface-50'), readHexToken('--color-surface-100')]) {
      expect(contrast(surface500, bg)).toBeGreaterThanOrEqual(4.5);
    }
    // 다크 모드 원래 값은 그대로 유지된다
    expect(readHexToken('--color-surface-500')).toBe('#7A718C');
  });

  it('does not use low-contrast text-surface-400 as light-mode text (dark: variants and dark backgrounds excepted)', () => {
    // 라이트 모드에서 text-surface-400 은 흰 배경 2.55:1 로 AA 미달. 라이트 모드에서도 어두운 배경으로 그리는
    // 랜딩 페이지(bg-surface-950 계열, surface-950 위 7.53:1)만 예외 — e2e/axe.spec.ts 가 실제 대비를 검사한다.
    const darkThemedFiles = ['LandingPage.tsx'];
    const offenders = listSourceFiles('src').filter((file) => !darkThemedFiles.some((d) => file.endsWith(d))).flatMap((file) =>
      readFileSync(file, 'utf8')
        .split('\n')
        .map((line, i) => ({ file, line: i + 1, text: line }))
        .filter(({ text }) => /(?<![\w:/[-])text-surface-400(?![\w/-])/.test(text))
        .map(({ file, line }) => `${file}:${line}`),
    );
    expect(offenders).toEqual([]);
    // src 전체(약 400파일)를 동기로 읽는 디스크 바운드 검사다 — 부하 없이도 읽기만 ~320ms(Windows 실측)로
    // 다른 테스트의 수십 배라, 커버리지·동시 lint 로 부하가 걸린 실행에서 기본 5초를 넘겨 간헐 실패했다(2026-10-14).
  }, 30_000);

  it('full-screen pages that follow dark mode give their light page background a dark: pairing', () => {
    // 약관·개인정보·승인 대기 화면은 다크 모드에서 카드·글자만 다크로 바뀌고 페이지 배경은 라이트로 남아,
    // 밝은 배경 위 밝은 글자가 됐다(승인 대기 제목 surface-100 on surface-50 1.07:1, 약관 '돌아가기' 2.44:1).
    // 라이트 고정(useForceLightMode) 화면만 예외다.
    const offenders = listSourceFiles('src/components').flatMap((file) => {
      const source = readFileSync(file, 'utf8');
      if (/\buseForceLightMode\(\)/.test(source)) return [];
      return source
        .split('\n')
        .map((text, i) => ({ text, line: i + 1 }))
        .filter(({ text }) => /\bmin-h-screen\b/.test(text) && /\b(?:bg|from)-(?:white|surface-(?:50|100)|primary-50)\b/.test(text))
        .filter(({ text }) => !/\bdark:(?:bg|from)-/.test(text))
        .map(({ line }) => `${file}:${line}`);
    });
    expect(offenders).toEqual([]);
  }, 30_000);

  it('reduces motion for users who ask for it', () => {
    expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\)\s*\{[\s\S]*animation-duration: 1ms !important/);
  });
});
