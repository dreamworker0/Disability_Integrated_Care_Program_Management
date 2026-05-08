import { z } from 'zod';
import { Timestamp, WithFieldValue, PartialWithFieldValue, SetOptions } from 'firebase/firestore';
import type { QueryDocumentSnapshot, DocumentData, FirestoreDataConverter } from 'firebase/firestore';
import { captureError } from '../lib/sentry';

/**
 * Zod `.catch()` 시 발생하는 에러를 로깅(Sentry)하고 폴백값을 반환하는 유틸리티
 */
export function withCatchLog<T>(fallbackValue: T): (ctx: { error: unknown; input: unknown }) => T {
    return (ctx) => {
        let inputSummary = "unknown";
        try {
            inputSummary = JSON.stringify(ctx?.input).slice(0, 100);
        } catch {
            inputSummary = "unstringifiable";
        }
        
        const errorMsg = `[Zod Catch Fallback] Parsing failed. Input: ${inputSummary}`;
        console.warn(errorMsg, ctx?.error);
        captureError(new Error(errorMsg), {
            input: ctx?.input,
            fallbackValue,
            zodError: ctx?.error && typeof (ctx.error as Record<string, unknown>).format === 'function' ? (ctx.error as z.ZodError).format() : ctx?.error
        });
        return fallbackValue;
    };
}

/** Firestore Timestamp → Date 변환 스키마 (공통) */
export const timestampSchema = z.union([
    z.instanceof(Timestamp).transform(t => t.toDate()),
    z.date(),
    z.null(),
]).nullable();
/**
 * Zod 스키마를 이용한 Firestore Converter를 생성합니다.
 * @param schema 변환에 사용할 Zod Object Schema
 * @returns FirestoreDataConverter
 */
export function createZodConverter<T extends z.ZodTypeAny>(schema: T): FirestoreDataConverter<z.infer<T> & { id: string }> {
    return {
        toFirestore(modelObject: WithFieldValue<z.infer<T> & { id: string }> | PartialWithFieldValue<z.infer<T> & { id: string }>): DocumentData {
            const data = modelObject as Record<string, unknown>;
            const { id: _id, ...rest } = data;
            return rest;
        },
        fromFirestore(snapshot: QueryDocumentSnapshot): z.infer<T> & { id: string } {
            const data = snapshot.data() || {};
            const parsed = schema.safeParse(data);
            if (!parsed.success) {
                const firstError = parsed.error.issues[0];
                const errorDetail = firstError ? `${firstError.path.join('.')}: ${firstError.message}` : 'Unknown Zod Error';
                const errorMsg = `[Zod] Parsing failed for ${snapshot.ref.path} - ${errorDetail}`;
                
                captureError(new Error(errorMsg), {
                    docId: snapshot.id,
                    path: snapshot.ref.path,
                    errors: parsed.error.format(),
                    rawData: data,
                });
                return { ...data, id: snapshot.id } as z.infer<T> & { id: string };
            }
            return { ...(parsed.data as Record<string, unknown>), id: snapshot.id } as z.infer<T> & { id: string };
        }
    };
}

/**
 * Snapshot 또는 일반 객체를 Zod 스키마로 안전하게 파싱하여 반환하는 헬퍼 함수
 * 캐스팅(as unknown as)을 대체하고 타입 안정성을 보장합니다.
 */
export function fromFirestore<T extends z.ZodTypeAny>(
    snapshot: QueryDocumentSnapshot | DocumentData,
    schema: T
): z.infer<T> {
    let data;
    let id = '';
    if (snapshot && typeof snapshot.data === 'function') {
        data = snapshot.data();
        id = snapshot.id;
    } else {
        data = snapshot;
        id = snapshot?.id || '';
    }

    const parsed = schema.safeParse({ id, ...data });
    if (!parsed.success) {
        const firstError = parsed.error.issues[0];
        const errorDetail = firstError ? `${firstError.path.join('.')}: ${firstError.message}` : 'Unknown Zod Error';
        const errorMsg = `[Zod] Parsing failed for doc ${id} - ${errorDetail}`;
        
        captureError(new Error(errorMsg), {
            docId: id,
            errors: parsed.error.format(),
            rawData: data,
        });
        
        // 크래시 방지를 위해 파싱되지 않은 원본에 id만 병합하여 반환
        return { id, ...data } as z.infer<T>;
    }
    
    return parsed.data;
}
