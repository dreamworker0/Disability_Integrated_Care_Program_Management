/**
 * Firestore — effectiveFrom 기반 설정 이력 공용 스토어 팩토리
 * organizations/{orgId}/{subCollection}/{settingId}
 *
 * cityGroupTypeSettings / paymentThresholdSettings / cityHoursSettings /
 * scheduleSettings 네 모듈이 글자 단위로 같은 CRUD를 각자 들고 있던 것을
 * 한 곳으로 모았다. 각 도메인 모듈은 이 팩토리 호출 + 이름 재수출만 남긴다.
 * (읽기는 safeParse 폴백, 정렬은 effectiveFrom 내림차순 — 기존 패턴 그대로)
 */
import {
    doc, deleteDoc,
    collection, query, getDocs,
    addDoc, updateDoc,
    orderBy, serverTimestamp,
    type DocumentData, type WithFieldValue,
} from 'firebase/firestore';
import { db } from '../firebase';
import { captureError } from '../sentry';

/** 팩토리가 스키마에 요구하는 최소 표면 (Zod 스키마가 그대로 만족한다) */
export interface SettingDocSchema<TSetting> {
    safeParse(input: unknown):
        | { success: true; data: TSetting }
        | { success: false; error: { format(): unknown } };
    parse(input: unknown): TSetting;
}

export interface EffectiveFromSettingsStore<TSetting, TFormData> {
    /** 기관의 전체 이력 조회 (effectiveFrom 내림차순) */
    getAll(orgId: string): Promise<TSetting[]>;
    /** 새 이력 추가 — 생성된 문서 ID 반환 */
    add(orgId: string, data: TFormData): Promise<string>;
    /** 기존 이력 수정 */
    update(orgId: string, settingId: string, data: Partial<TFormData>): Promise<void>;
    /** 이력 삭제 */
    remove(orgId: string, settingId: string): Promise<void>;
}

export function createEffectiveFromSettingsStore<
    TSetting,
    TFormData extends { effectiveFrom: string },
>(options: {
    /** 서브컬렉션 이름 (예: 'cityGroupTypeSettings') */
    subCollection: string;
    /** Sentry 컨텍스트용 엔티티 이름 (예: 'CityGroupTypeSetting') — get{이름}s/add{이름} 형태로 기존 컨텍스트 문자열을 보존한다 */
    entityName: string;
    schema: SettingDocSchema<TSetting>;
}): EffectiveFromSettingsStore<TSetting, TFormData> {
    const { subCollection: subCol, entityName, schema } = options;

    // Timestamp→ISO 변환 및 필드별 폴백은 각 도메인 스키마가 담당한다.
    const fromDoc = (id: string, data: Record<string, unknown>): TSetting => {
        const parsed = schema.safeParse({ ...data, id });
        if (!parsed.success) {
            captureError(new Error(`[Zod] ${entityName} ${id} 파싱 실패`), {
                context: `${subCol}.fromDoc`, errors: parsed.error.format(),
            });
            return schema.parse({ id });
        }
        return parsed.data;
    };

    return {
        async getAll(orgId: string): Promise<TSetting[]> {
            try {
                const q = query(
                    collection(db, 'organizations', orgId, subCol),
                    orderBy('effectiveFrom', 'desc')
                );
                const snap = await getDocs(q);
                return snap.docs.map(d => fromDoc(d.id, d.data() as Record<string, unknown>));
            } catch (error) {
                captureError(error as Error, { context: `get${entityName}s`, orgId });
                throw error;
            }
        },

        async add(orgId: string, data: TFormData): Promise<string> {
            try {
                // FormData 인터페이스에는 색인 시그니처가 없어 제네릭 스프레드가
                // DocumentData 로 곧장 대입되지 않는다 — 쓰기 페이로드에 한해 단언한다.
                const payload = {
                    ...data,
                    createdAt: serverTimestamp(),
                    updatedAt: serverTimestamp(),
                } as WithFieldValue<DocumentData>;
                const docRef = await addDoc(collection(db, 'organizations', orgId, subCol), payload);
                return docRef.id;
            } catch (error) {
                captureError(error as Error, { context: `add${entityName}`, orgId, data });
                throw error;
            }
        },

        async update(orgId: string, settingId: string, data: Partial<TFormData>): Promise<void> {
            try {
                const payload = {
                    ...data,
                    updatedAt: serverTimestamp(),
                } as WithFieldValue<DocumentData>;
                await updateDoc(doc(db, 'organizations', orgId, subCol, settingId), payload);
            } catch (error) {
                captureError(error as Error, { context: `update${entityName}`, orgId, settingId, data });
                throw error;
            }
        },

        async remove(orgId: string, settingId: string): Promise<void> {
            try {
                await deleteDoc(doc(db, 'organizations', orgId, subCol, settingId));
            } catch (error) {
                captureError(error as Error, { context: `delete${entityName}`, orgId, settingId });
                throw error;
            }
        },
    };
}
