import { describe, it, expect } from 'vitest';
import { Timestamp } from 'firebase/firestore';
import { ClassMatchingSchema } from '../../types/classMatching';

describe('ClassMatchingSchema.createdAt', () => {
  it("앱이 쓰는 'YYYY-MM-DD' 문자열은 그대로 둔다", () => {
    expect(ClassMatchingSchema.parse({ id: 'm1', createdAt: '2026-10-01' }).createdAt).toBe('2026-10-01');
  });

  it('Timestamp 로 저장된 값은 버리지 않고 ISO 문자열로 정규화한다', () => {
    const ts = Timestamp.fromDate(new Date('2026-01-01T00:00:00Z'));
    expect(ClassMatchingSchema.parse({ id: 'm1', createdAt: ts }).createdAt).toBe('2026-01-01T00:00:00.000Z');
  });

  it('알 수 없는 형상이면 undefined 로 폴백한다', () => {
    expect(ClassMatchingSchema.parse({ id: 'm1', createdAt: 42 }).createdAt).toBeUndefined();
  });
});
