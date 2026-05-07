import { getOfflineActions, removeOfflineAction, incrementRetryCount, purgeStaleActions } from './offlineSync';
import { addActivityRecord, updateActivityRecord, deleteActivityRecord } from './firestore/activityRecords';

// 동시 실행 방지 lock
let _processing = false;

/**
 * 오프라인 큐의 모든 액션을 순서대로 처리한 뒤 처리 건수를 반환합니다.
 * (장애인주간활동 도메인용 — 차량 운행 관련 액션 제거됨)
 */
export const processOfflineQueue = async (): Promise<number> => {
    if (typeof window === 'undefined' || !navigator.onLine) return 0;
    if (_processing) {
        console.log('[OfflineSync] 이미 큐 처리 중 — 중복 실행 방지');
        return 0;
    }

    _processing = true;
    let processed = 0;

    try {
        await purgeStaleActions();

        const actions = await getOfflineActions();
        if (!actions.length) return 0;

        console.log(`[OfflineSync] 처리 대기 중인 액션: ${actions.length}건`);

        for (const action of actions) {
            try {
                if (action.retryCount >= 10) {
                    console.error(`[OfflineSync] 재시도 횟수 초과로 액션 포기: ${action.id}`);
                    await removeOfflineAction(action.id);
                    continue;
                }

                if (action.type === 'ADD_ACTIVITY_RECORD') {
                    const { orgId, uid, data } = action.payload as { orgId: string; uid: string; data: Parameters<typeof addActivityRecord>[2] };
                    await addActivityRecord(orgId, uid, data);
                } else if (action.type === 'UPDATE_ACTIVITY_RECORD') {
                    const { id, data } = action.payload as { id: string; data: Parameters<typeof updateActivityRecord>[1] };
                    await updateActivityRecord(id, data);
                } else if (action.type === 'DELETE_ACTIVITY_RECORD') {
                    const { id } = action.payload as { id: string };
                    await deleteActivityRecord(id);
                } else {
                    console.warn(`[OfflineSync] 처리되지 않은 액션 타입: ${action.type}`);
                }

                await removeOfflineAction(action.id);
                processed++;
            } catch (err: unknown) {
                console.error(`[OfflineSync] 액션 처리 실패: ${action.id}`, err);
                await incrementRetryCount(action.id);
            }
        }
    } catch (e) {
        console.error('[OfflineSyncProcessor] 큐 처리 중 오류:', e);
    } finally {
        _processing = false;
    }

    if (processed > 0) {
        console.info(`[OfflineSync] ${processed}건 동기화 완료`);
    }

    return processed;
};

/**
 * 전역 네트워크 상태 리스너를 등록하고 즉시 한 번 큐를 비우기 시도
 */
export const mountOfflineQueueProcessor = () => {
    if (typeof window === 'undefined') return () => {};

    const handleOnline = () => {
        console.log('[OfflineSync] 네트워크 온라인 감지, 큐 처리 시작...');
        setTimeout(() => { processOfflineQueue(); }, 1500);
    };

    window.addEventListener('online', handleOnline);

    const handleServiceWorkerMessage = (event: MessageEvent) => {
        if (event.data && event.data.type === 'FLUSH_OFFLINE_QUEUE') {
            console.log('[OfflineSync] Service Worker의 Background Sync 요청 수신');
            processOfflineQueue();
        }
    };
    if ('serviceWorker' in navigator) {
        navigator.serviceWorker.addEventListener('message', handleServiceWorkerMessage);
    }

    if (navigator.onLine) {
        processOfflineQueue();
    }

    return () => {
        window.removeEventListener('online', handleOnline);
        if ('serviceWorker' in navigator) {
            navigator.serviceWorker.removeEventListener('message', handleServiceWorkerMessage);
        }
    };
};
