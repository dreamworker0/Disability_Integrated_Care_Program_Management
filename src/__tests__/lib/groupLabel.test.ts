import { describe, it, expect } from 'vitest';
import { formatGroupLabel } from '../../lib/groupLabel';

describe('formatGroupLabel — 반 이름 표시', () => {
  it("이미 '반'으로 끝나는 이름에 '반'을 또 붙이지 않는다(햇살반반 방지)", () => {
    expect(formatGroupLabel('햇살반')).toBe('햇살반');
    expect(formatGroupLabel('A반')).toBe('A반');
  });

  it("'반'이 없는 짧은 이름에는 지금처럼 '반'을 붙인다", () => {
    expect(formatGroupLabel('A')).toBe('A반');
    expect(formatGroupLabel('1')).toBe('1반');
  });

  it('비었거나 공백이면 빈 문자열', () => {
    expect(formatGroupLabel('')).toBe('');
    expect(formatGroupLabel('  ')).toBe('');
    expect(formatGroupLabel(undefined)).toBe('');
  });
});
