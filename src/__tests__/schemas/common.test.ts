import { describe, it, expect, vi } from 'vitest';
import { z } from 'zod';
import { withCatchLog, createZodConverter, fromFirestore } from '../../schemas/common';
import * as sentryLib from '../../lib/sentry';
import * as Sentry from '@sentry/react';

// Sentry captureError 모의(Mock)
vi.mock('../../lib/sentry', () => ({
  captureError: vi.fn(),
}));

// setup.ts 가 전역으로 막아 둔 withSentry 를 이 파일에서만 되살린다 — withCatchLog → withSentry →
// sentryApi → @sentry/react 경로 자체가 검증 대상이다. SDK 는 바로 아래 mock 이라 무겁지 않다.
vi.unmock('../../lib/sentryLazy');

// sentryApi 가 재수출하는 심볼 전부를 제공해야 re-export 해석이 깨지지 않는다
vi.mock('@sentry/react', () => ({
  init: vi.fn(),
  captureException: vi.fn(),
  captureMessage: vi.fn(),
  setUser: vi.fn(),
  setTag: vi.fn(),
  setMeasurement: vi.fn(),
  browserTracingIntegration: vi.fn(),
}));

describe('schemas/common', () => {
  describe('withCatchLog', () => {
    it('should return the fallback value when validation fails', async () => {
      // String schema that falls back to 'default' using withCatchLog
      const schema = z.string().catch(withCatchLog('default'));

      const result = schema.parse(123); // Invalid input (number instead of string)

      expect(result).toBe('default');
      // Sentry 리포팅은 withSentry(동적 import) 뒤에 비동기로 일어난다
      await vi.waitFor(() => expect(Sentry.captureMessage).toHaveBeenCalled());
    });

    it('should return the parsed value when validation succeeds', () => {
      const schema = z.string().catch(withCatchLog('default'));
      
      const result = schema.parse('valid string');
      
      expect(result).toBe('valid string');
    });
  });

  describe('createZodConverter', () => {
    const testSchema = z.object({
      name: z.string(),
      age: z.number(),
    });

    const converter = createZodConverter(testSchema);

    it('toFirestore should remove the id field', () => {
      const modelObject = { id: 'doc-1', name: 'John', age: 30 };
      const firestoreData = converter.toFirestore(modelObject);
      
      expect(firestoreData).toEqual({ name: 'John', age: 30 });
      expect(firestoreData).not.toHaveProperty('id');
    });

    it('fromFirestore should parse valid data successfully', () => {
      const snapshot = {
        id: 'doc-1',
        ref: { path: 'users/doc-1' },
        data: () => ({ name: 'Alice', age: 25 }),
      } as unknown as import('firebase/firestore').QueryDocumentSnapshot;

      const result = converter.fromFirestore(snapshot);
      
      expect(result).toEqual({ id: 'doc-1', name: 'Alice', age: 25 });
    });

    it('fromFirestore should handle parsing failure gracefully and call captureError', () => {
      const snapshot = {
        id: 'doc-2',
        ref: { path: 'users/doc-2' },
        data: () => ({ name: 'Bob', age: 'twenty' }), // age should be number
      } as unknown as import('firebase/firestore').QueryDocumentSnapshot;

      const result = converter.fromFirestore(snapshot);
      
      // Fallback: returns the raw data but merged with id
      expect(result).toEqual({ id: 'doc-2', name: 'Bob', age: 'twenty' });
      expect(sentryLib.captureError).toHaveBeenCalled();
    });
  });

  describe('fromFirestore', () => {
    const schema = z.object({ id: z.string().catch(''), name: z.string().catch('') });

    const snap = (id: string, data: Record<string, unknown>) => ({
      id,
      data: () => data,
    }) as unknown as import('firebase/firestore').QueryDocumentSnapshot;

    it('문서 본문의 id 필드가 스냅샷 ID 를 덮어쓰지 않는다', () => {
      expect(fromFirestore(snap('real-id', { id: '', name: 'A' }), schema)).toEqual({ id: 'real-id', name: 'A' });
      expect(fromFirestore(snap('real-id', { id: 'other-doc', name: 'A' }), schema)).toEqual({ id: 'real-id', name: 'A' });
    });

    it('파싱 실패 폴백(원본 반환)에서도 스냅샷 ID 가 이긴다', () => {
      const strict = z.object({ id: z.string(), age: z.number() });
      const result = fromFirestore(snap('real-id', { id: 'other-doc', age: 'x' }), strict);
      expect(result).toEqual({ id: 'real-id', age: 'x' });
      expect(sentryLib.captureError).toHaveBeenCalled();
    });

    it('스냅샷이 아닌 일반 객체는 자신의 id 를 그대로 쓴다', () => {
      expect(fromFirestore({ id: 'plain', name: 'B' }, schema)).toEqual({ id: 'plain', name: 'B' });
    });
  });
});
