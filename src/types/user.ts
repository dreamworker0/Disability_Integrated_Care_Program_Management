/**
 * 사용자 (Users) 타입 정의
 */
import type { FirestoreDoc, TimestampField } from './common';

export type UserRole = 'employee' | 'admin' | 'superAdmin';

export interface User extends FirestoreDoc {
    uid?: string;
    name: string;
    email: string;
    role: UserRole;
    organizationId: string | null;
    organizationStatus?: string;
    theme?: 'light' | 'dark';
    status?: 'active' | 'disabled' | 'on_leave' | 'resigned';
    photoURL?: string;
    phone?: string;
    position?: string;
    department?: string;
    providerId?: string;
    leaveReason?: string;
    welcomeDismissed?: boolean;
    createdAt?: TimestampField;
    disabledAt?: TimestampField;
    onLeaveAt?: TimestampField;
    resignedAt?: TimestampField;
    promotedAt?: TimestampField;
    fcmToken?: string;
}

/** createUser에 전달할 데이터 (id, createdAt 제외) */
export type CreateUserData = Omit<User, 'id' | 'createdAt'>;
