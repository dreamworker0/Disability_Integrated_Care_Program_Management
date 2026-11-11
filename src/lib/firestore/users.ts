/**
 * Firestore — 사용자 (Users) 관련 함수
 */
import {
    doc, getDoc, setDoc, updateDoc, deleteDoc,
    collection, query, where, getDocs,
    serverTimestamp,
    type DocumentData,
    getCountFromServer,
    writeBatch,
} from 'firebase/firestore';
import { db } from '../firebase';
import type { User } from '../../types/user';
import { createZodConverter, userSchema } from '../../schemas';
import { captureError } from '../sentry';
import { localCache } from '../localCache';

const userConverter = createZodConverter(userSchema);

// 사용자 조회
export const getUser = async (uid: string) => {
    try {
        const snap = await getDoc(doc(db, 'users', uid).withConverter(userConverter));
        return snap.exists() ? snap.data() : null;
    } catch (error) {
        captureError(error, { context: 'getUser', uid });
        throw error;
    }
};

// 사용자 생성
export const createUser = async (uid: string, data: Partial<User>) => {
    try {
        await setDoc(doc(db, 'users', uid), {
            ...data,
            createdAt: serverTimestamp(),
        });
    } catch (error) {
        captureError(error, { context: 'createUser', uid, data });
        throw error;
    }
};

// 기관 나가기 (사용자 문서 삭제 → onSnapshot이 감지 → 초대 코드 화면)
export const leaveOrganization = async (uid: string) => {
    try {
        await deleteDoc(doc(db, 'users', uid));
    localCache.invalidatePrefix('organizationMembers_');
    } catch (error) {
        captureError(error, { context: 'leaveOrganization', uid });
        throw error;
    }
};

// 사용자 정보 수정
export const updateUser = async (uid: string, data: Partial<User>) => {
    // updateUser의 경우 data의 일부 필드만 수정될 수 있으므로 Converter를 씌우지 않거나, 
    // updateDoc 파라미터로 그대로 사용하되 타입 제한을 Partial<User>로 제한합니다.
    try {
        await updateDoc(doc(db, 'users', uid), data);
    localCache.invalidatePrefix('organizationMembers_');
    } catch (error) {
        captureError(error, { context: 'updateUser', uid, data });
        throw error;
    }
};

/**
 * 기관 직원 목록 캐시(getOrganizationMembers) 무효화.
 * users 문서를 이 모듈 밖에서 바꾸는 경로(disableUser·reactivateUser 콜러블 등)가 쓴 직후 호출한다 —
 * 안 하면 60초 TTL 동안 바뀌기 전 목록이 그대로 보인다.
 */
export const invalidateOrganizationMembersCache = () => {
    localCache.invalidatePrefix('organizationMembers_');
};

const DEPARTMENT_BATCH_SIZE = 450; // writeBatch 한도(500) 아래로

/**
 * 여러 직원의 부서명을 한 번에 바꾼다 (부서명 수정 시 소속 직원 동기화).
 * 빈 배치를 commit 하면 Firestore 가 invalid-argument 로 던지므로 대상이 없으면 아무것도 하지 않는다.
 */
export const updateUsersDepartment = async (uids: string[], department: string) => {
    if (uids.length === 0) return;
    try {
        for (let i = 0; i < uids.length; i += DEPARTMENT_BATCH_SIZE) {
            const batch = writeBatch(db);
            for (const uid of uids.slice(i, i + DEPARTMENT_BATCH_SIZE)) {
                batch.update(doc(db, 'users', uid), { department });
            }
            await batch.commit();
        }
    } catch (error) {
        captureError(error, { context: 'updateUsersDepartment', count: uids.length });
        throw error;
    } finally {
        // 일부 청크만 커밋된 실패에서도 캐시가 옛 부서명을 들고 있지 않게 항상 무효화한다
        invalidateOrganizationMembersCache();
    }
};

// 기관 소속 직원 목록 조회
export const getOrganizationMembers = async (orgId: string) => {
    try {
        const cacheKey = `organizationMembers_${orgId}`;
        return await localCache.getOrFetch(cacheKey, async () => {
            const q = query(
                collection(db, 'users').withConverter(userConverter),
                where('organizationId', '==', orgId)
            );
            const snap = await getDocs(q);
            return snap.docs.map(d => d.data());
        }, 60000);
    } catch (error) {
        captureError(error, { context: 'getOrganizationMembers', orgId });
        throw error;
    }
};

// 전체 기관별 유효 멤버 수 조회 (미활성 기관 판별용)
export const getOrgMemberCounts = async (organizationId: string): Promise<Record<string, number>> => {
    try {
        const q = query(
            collection(db, 'users'),
            where('organizationId', '==', organizationId)
        );
        const snap = await getCountFromServer(q);
        return {
            [organizationId]: snap.data().count
        };
    } catch (error) {
        captureError(error, { context: 'getOrgMemberCounts', organizationId });
        throw error;
    }
};

// 기관의 특정 역할을 가진 멤버 조회
export const getOrganizationMembersByRole = async (orgId: string, role: string) => {
    try {
        const q = query(
            collection(db, 'users').withConverter(userConverter),
            where('organizationId', '==', orgId),
            where('role', '==', role)
        );
        const snap = await getDocs(q);
        return snap.docs.map(d => ({ ...d.data(), id: d.id }));
    } catch (error) {
        captureError(error, { context: 'getOrganizationMembersByRole', orgId, role });
        throw error;
    }
};

