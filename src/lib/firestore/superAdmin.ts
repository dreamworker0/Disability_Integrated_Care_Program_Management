/**
 * Firestore — 슈퍼관리자 관리 관련 함수
 */
import {
    doc, updateDoc,
    collection, query, where, getDocs,
    limit, serverTimestamp, getCountFromServer,
} from 'firebase/firestore';
import { db } from '../firebase';
import { captureError } from '../sentry';
import { userSchema, type UserSchemaType } from '../../schemas/user';
import { fromFirestore } from '../../schemas/common';

/** 전체 슈퍼관리자 목록 조회 */
export const getSuperAdmins = async (): Promise<UserSchemaType[]> => {
    try {
        const q = query(
            collection(db, 'users'),
            where('role', '==', 'superAdmin')
        );
        const snap = await getDocs(q);
        return snap.docs.map(d => fromFirestore(d, userSchema));
    } catch (error) {
        captureError(error, { context: 'getSuperAdmins' });
        throw error;
    }
};

/** 전체 슈퍼관리자 수 카운트 */
export const getSuperAdminsCount = async () => {
    try {
        const q = query(
            collection(db, 'users'),
            where('role', '==', 'superAdmin')
        );
        const snap = await getCountFromServer(q);
        return snap.data().count;
    } catch (error) {
        captureError(error, { context: 'getSuperAdminsCount' });
        throw error;
    }
};

/** 이메일로 사용자 찾기 */
export const getUserByEmail = async (email: string) => {
    try {
        const q = query(
            collection(db, 'users'),
            where('email', '==', email),
            limit(1)
        );
        const snap = await getDocs(q);
        return snap.empty ? null : fromFirestore(snap.docs[0], userSchema);
    } catch (error) {
        captureError(error, { context: 'getUserByEmail', email });
        throw error;
    }
};

/**
 * 슈퍼관리자 추가 (기존 users 문서의 role을 superAdmin으로)
 *
 * users.email 로 대상을 찾으므로, **같은 이메일 문서가 둘 이상이면 승격하지 않는다.**
 * 예전 rules 는 본인이 자기 문서의 email 을 바꾸는 것을 막지 않아, 승격 예정자의 이메일을
 * 자기 문서에 심어 두면 `limit(1)` 조회가 공격자 문서를 돌려줄 수 있었다(2026-11 감사 P0-1).
 * rules 로 email 을 잠갔지만, 그 이전에 심어진 문서가 남아 있을 수 있어 여기서도 막는다.
 */
export const addSuperAdmin = async (email: string) => {
    try {
        const snap = await getDocs(query(collection(db, 'users'), where('email', '==', email)));
        if (snap.size > 1) {
            captureError(new Error('addSuperAdmin: 같은 이메일의 users 문서가 여러 개'), {
                context: 'addSuperAdmin', count: snap.size,
            });
            throw new Error('같은 이메일로 등록된 계정이 여러 개라 승격할 수 없습니다. 개발 담당자에게 확인을 요청하세요.');
        }
        const user = snap.empty ? null : fromFirestore(snap.docs[0], userSchema);
        if (!user) throw new Error('해당 이메일로 가입된 사용자가 없습니다. 먼저 앱에 로그인해야 합니다.');
        if (user.role === 'superAdmin') throw new Error('이미 슈퍼관리자입니다.');
        await updateDoc(doc(db, 'users', user.id), {
            role: 'superAdmin',
            promotedAt: serverTimestamp(),
        });
        return user;
    } catch (error) {
        captureError(error as Error, { context: 'addSuperAdmin', email });
        throw error;
    }
};

/** 슈퍼관리자 제거 */
export const removeSuperAdmin = async (uid: string, currentAdminCount: number) => {
    try {
        if (currentAdminCount <= 1) throw new Error('최소 1명의 슈퍼관리자가 필요합니다.');
        await updateDoc(doc(db, 'users', uid), {
            role: 'employee',
        });
    } catch (error) {
        captureError(error as Error, { context: 'removeSuperAdmin', uid });
        throw error;
    }
};
