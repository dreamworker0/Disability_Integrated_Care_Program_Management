import { z } from 'zod';
import { Timestamp } from 'firebase/firestore';
import type { QueryDocumentSnapshot, DocumentData, FirestoreDataConverter } from 'firebase/firestore';
import { captureError } from '../lib/sentry';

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
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function createZodConverter<T extends z.ZodObject<any>>(schema: T): FirestoreDataConverter<z.infer<T> & { id: string }> {
    return {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        toFirestore(data: any): DocumentData {
            // Write 단계에서는 기존처럼 그대로 씁니다 (여기서도 원한다면 schema.parse() 사용 가능).
            // id 필드는 Firestore 문서의 id가 되므로 저장 시 제외합니다.
            const { id: _id, ...rest } = data;
            return rest;
        },
        fromFirestore(snapshot: QueryDocumentSnapshot): z.infer<T> & { id: string } {
            const data = snapshot.data() || {};
            const parsed = schema.safeParse(data);
            if (!parsed.success) {
                // 파싱에 실패하더라도 애플리케이션 크래시를 막기 위해 Sentry에 경고성으로만 로깅합니다.
                const firstError = parsed.error.issues[0];
                const errorDetail = firstError ? `${firstError.path.join('.')}: ${firstError.message}` : 'Unknown Zod Error';
                const errorMsg = `[Zod] Parsing failed for ${snapshot.ref.path} - ${errorDetail}`;
                
                captureError(new Error(errorMsg), {
                    docId: snapshot.id,
                    path: snapshot.ref.path,
                    errors: parsed.error.format(),
                    rawData: data,
                });
                return { ...data, id: snapshot.id } as unknown as z.infer<T> & { id: string };
            }
            return { ...parsed.data, id: snapshot.id } as z.infer<T> & { id: string };
        }
    };
}
