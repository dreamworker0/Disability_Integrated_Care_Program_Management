import { getOfflineActions, removeOfflineAction, updateRetryStatus, purgeStaleActions } from './offlineSync';
import { addActivityRecord, updateActivityRecord, deleteActivityRecord } from './firestore/activityRecords';
import { toast } from 'react-hot-toast';
import { logger } from './logger';

// 동시 실행 방지 lock
let _processing = false;

// 재시도 불가능한 에러 키워드 (예시)
const FATAL_ERROR_KEYWORDS = ['permission-denied', 'unauthenticated', 'invalid-argument'];

const isFatalError = (err: unknown): boolean => {
    if (!err) return false;
    const errObj = err as Record<string, unknown>;
    const msg = String(errObj.message || errObj.code || err).toLowerCase();
    return FATAL_ERROR_KEYWORDS.some(keyword => msg.includes(keyword));
};

/**
 * 오프라인 큐의 모든 액션을 순서대로 처리한 뒤 처리 건수를 반환합니다.
 * (장애인주간활동 도메인용)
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

        // timestamp 기준 오름차순 정렬 (먼저 발생한 액션부터 처리)
        actions.sort((a, b) => a.timestamp - b.timestamp);

        for (const action of actions) {
            try {
                if (action.retryCount >= 10) {
                    logger.error(`[OfflineSync] 재시도 횟수 초과로 액션 폐기: ${action.id} / 최근 에러: ${action.errorMessage}`);
                    toast.error(`[OfflineSync] 재시도 횟수 초과로 액션 폐기: ${action.id}`);
                    await removeOfflineAction(action.id);
                    continue;
                }

                // 지수 백오프 로직: 재시도 횟수에 따라 다음 재시도까지 대기 시간 증가 (최대 1분)
                if (action.retryCount > 0 && action.lastAttemptTime) {
                    const backoffMs = Math.min(1000 * Math.pow(2, action.retryCount), 60000);
                    if (Date.now() < action.lastAttemptTime + backoffMs) {
                        console.log(`[OfflineSync] 지수 백오프 대기 중 (${backoffMs}ms): ${action.id}`);
                        continue; // 아직 재시도 쿨다운이 끝나지 않음
                    }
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

                // 서버 트래픽 폭주 방지를 위해 액션 간 200ms 대기
                await new Promise(resolve => setTimeout(resolve, 200));

            } catch (err: unknown) {
                logger.error(`[OfflineSync] 액션 처리 실패: ${action.id}`, err);
                toast.error(`[OfflineSync] 액션 처리 실패: ${action.id}`);
                const errObj = err as Record<string, unknown>;
                const errorMessage = String(errObj?.message || err);
                
                if (isFatalError(err)) {
                    logger.error(`[OfflineSync] 치명적 에러 발생, 액션 즉시 폐기: ${action.id}`);
                    toast.error(`[OfflineSync] 치명적 에러 발생`);
                    await removeOfflineAction(action.id);
                } else {
                    await updateRetryStatus(action.id, errorMessage);
                }
            }
        }
    } catch (e) {
        logger.error('[OfflineSyncProcessor] 큐 처리 중 오류:', e);
        toast.error('[OfflineSyncProcessor] 큐 처리 중 오류:');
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
