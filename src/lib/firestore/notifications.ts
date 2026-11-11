/**
 * Firestore — 알림 (Notifications) 관련 함수
 */
import {
    doc, updateDoc,
    collection, query, where, getDocs, addDoc, deleteDoc,
    orderBy, limit, serverTimestamp, onSnapshot, writeBatch,
} from 'firebase/firestore';
import { db } from '../firebase';
import { captureError } from '../sentry';
import { NotificationSchema, type Notification } from '../../types/notification';
import { fromFirestore } from '../../schemas/common';

// 알림 생성
export const createNotification = async (data: Record<string, unknown>) => {
    try {
        return await addDoc(collection(db, 'notifications'), {
            ...data,
            read: false,
            createdAt: serverTimestamp(),
        });
    } catch (error) {
        captureError(error as Error, { context: 'createNotification', data });
        throw error;
    }
};

// 알림 목록 조회
export const getNotifications = async (uid: string, limitCount = 20) => {
    try {
        const q = query(
            collection(db, 'notifications'),
            where('targetUid', '==', uid),
            orderBy('createdAt', 'desc'),
            limit(limitCount)
        );
        const snap = await getDocs(q);
        return snap.docs.map(d => fromFirestore(d, NotificationSchema));
    } catch (error) {
        captureError(error as Error, { context: 'getNotifications', uid });
        throw error;
    }
};

// 알림 읽음 처리
export const markNotificationRead = async (notificationId: string) => {
    try {
        await updateDoc(doc(db, 'notifications', notificationId), {
            read: true,
        });
    } catch (error) {
        captureError(error as Error, { context: 'markNotificationRead', notificationId });
        throw error;
    }
};

/** 한 배치에 담는 최대 쓰기 수 — Firestore 한도(500)보다 여유를 둔다 */
export const NOTIFICATION_READ_BATCH_SIZE = 450;

/**
 * 여러 알림을 한 번에 읽음 처리한다 — 문서마다 updateDoc 을 따로 보내지 않고 writeBatch 로 묶는다
 * (450건마다 나눠 커밋). 같은 id 는 한 번만 쓴다.
 * 배치는 원자적이라, 한 건이 rules 에 막히거나 이미 지워졌으면 그 배치 전체가 실패한다.
 */
export const markNotificationsRead = async (notificationIds: readonly string[]) => {
    const ids = [...new Set(notificationIds.filter(Boolean))];
    if (ids.length === 0) return;
    try {
        for (let i = 0; i < ids.length; i += NOTIFICATION_READ_BATCH_SIZE) {
            const batch = writeBatch(db);
            for (const id of ids.slice(i, i + NOTIFICATION_READ_BATCH_SIZE)) {
                batch.update(doc(db, 'notifications', id), { read: true });
            }
            await batch.commit();
        }
    } catch (error) {
        captureError(error as Error, { context: 'markNotificationsRead', count: ids.length });
        throw error;
    }
};

// 미읽은 알림 실시간 구독
export const subscribeNotifications = (uid: string, callback: (notifications: Notification[]) => void) => {
    const q = query(
        collection(db, 'notifications'),
        where('targetUid', '==', uid),
        where('read', '==', false),
        orderBy('createdAt', 'desc'),
        limit(10)
    );
    return onSnapshot(q, (snap) => {
        const notifications = snap.docs.map(d => fromFirestore(d, NotificationSchema));
        callback(notifications);
    }, (error) => {
        console.error('[Notifications] Snapshot error:', error);
    });
};

// 알림 삭제 처리
export const deleteNotification = async (notificationId: string) => {
    try {
        await deleteDoc(doc(db, 'notifications', notificationId));
    } catch (error) {
        captureError(error as Error, { context: 'deleteNotification', notificationId });
        throw error;
    }
};
