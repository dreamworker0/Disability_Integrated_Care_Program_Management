import { useState, useEffect, useRef } from 'react';
import { doc, onSnapshot, Unsubscribe } from 'firebase/firestore';
import { db } from '../../lib/firebase';
import { refreshTokenSilently, refreshToken } from '../../lib/tokenRefresh';
import { clearSessionCaches } from '../../lib/sessionCleanup';
import { setSentryUser } from '../../lib/sentry';
import { userSchema } from '../../schemas/user';
import type { User as UserDoc } from '../../types/user';
import { User as FirebaseUser } from 'firebase/auth';
import { logger } from '../../lib/logger';
import { useSessionRecoveryStore, type SessionRecoverySource } from '../../store/useSessionRecoveryStore';

export function useUserSync(firebaseUser: FirebaseUser | null) {
    const [userData, setUserData] = useState<UserDoc | null>(null);
    const [orgDeleted, setOrgDeleted] = useState(false);
    const [loading, setLoading] = useState(true);

    // Custom Claims 토큰 갱신을 위한 이전 role/orgId 추적
    const prevClaimsRef = useRef<{ role?: string; orgId?: string }>({});

    // firebaseUser가 변경되었지만 아직 useEffect가 실행되지 않은 찰나의 순간을 감지
    const prevUserUid = useRef<string | null>(null);
    // 현재 렌더링 중인 사용자 UID와 useEffect가 마지막으로 처리한 UID가 다르면 일시적 로딩 중으로 간주
    const isUserMismatched = prevUserUid.current !== (firebaseUser?.uid || null);

    // 마지막으로 로그인돼 있던 사용자 — 세션이 풀리거나 다른 사용자로 바뀌는 순간을 잡아 캐시를 비운다.
    // 앱 시작 직후(아직 인증 확인 전)의 null 은 '해제'가 아니므로 정리하지 않는다(월 델타 캐시 보존).
    const sessionUidRef = useRef<string | null>(null);

    // 세션 복구 안내의 [다시 시도] — 값이 바뀌면 감시를 처음부터 다시 연다
    const retryNonce = useSessionRecoveryStore(state => state.retryNonce);
    // 다시 시도로 감시를 다시 열 때는 로딩 화면으로 덮지 않는다(작성 중인 화면을 지키기 위해서다)
    const lastNonceRef = useRef(retryNonce);

    useEffect(() => {
        const isRecoveryRetry = lastNonceRef.current !== retryNonce;
        lastNonceRef.current = retryNonce;
        prevUserUid.current = firebaseUser?.uid || null;

        const currentSessionUid = firebaseUser && !firebaseUser.isAnonymous ? firebaseUser.uid : null;
        if (sessionUidRef.current && sessionUidRef.current !== currentSessionUid) {
            // 다른 탭의 로그아웃·계정 비활성화 등 logout() 을 거치지 않는 해제도 여기서 덮는다
            void clearSessionCaches();
            // 이전 사용자에게 떠 있던 복구 안내는 새 세션과 무관하다
            useSessionRecoveryStore.getState().reset();
        }
        sessionUidRef.current = currentSessionUid;

        if (!firebaseUser || firebaseUser.isAnonymous) {
            useSessionRecoveryStore.getState().reset();
             
            setUserData(null);
             
            setOrgDeleted(false);
             
            setLoading(false);
            setSentryUser(null); // 로그아웃 시 Sentry 컨텍스트 해제
            return;
        }

        if (!isRecoveryRetry) setLoading(true);

        let unsubscribeUser: Unsubscribe | null = null;
        let unsubscribeOrg: Unsubscribe | null = null;
        let cancelled = false;
        // 재시도 타이머를 추적해 cleanup(로그아웃/언마운트) 시 모두 취소한다.
        // 그렇지 않으면 좀비 타이머가 만료되며 옛 사용자로 재구독해 권한 에러가 무한 반복된다.
        const retryTimers = new Set<ReturnType<typeof setTimeout>>();
        const scheduleRetry = (fn: () => void, ms: number) => {
            // 이미 정리된 뒤라면 타이머를 만들지 않는다. scheduleRetry 는 refreshToken() 의
            // .then() 안에서 호출되므로, 언마운트/로그아웃이 그 사이에 끼면 Set 이 비워진
            // 다음에 등록돼 clearTimeout 대상에서 빠진다 — 컴포넌트보다 오래 사는 타이머가 된다.
            if (cancelled) return;
            const timer = setTimeout(() => {
                retryTimers.delete(timer);
                if (!cancelled) fn();
            }, ms);
            retryTimers.add(timer);
        };

        // 재시도를 다 써도 권한 오류가 풀리지 않으면 **자동으로 로그아웃하지 않는다.** 감시만 멈추고
        // 사용자에게 [다시 시도]·[다시 로그인]을 묻는다(SessionRecoveryDialog). 예전에는 여기서 IndexedDB 를
        // 비우고 바로 logout() 해, 작성 중이던 내용이 예고 없이 사라졌다 — AI_RULES Rule 2 와도 어긋났다.
        const requestRecovery = (source: SessionRecoverySource) => {
            if (unsubscribeUser) { unsubscribeUser(); unsubscribeUser = null; }
            if (unsubscribeOrg) { unsubscribeOrg(); unsubscribeOrg = null; }
            if (!cancelled) useSessionRecoveryStore.getState().request(source);
        };

        const startUserWatch = (retryCount = 0) => {
            if (cancelled) return;
            unsubscribeUser = onSnapshot(
                doc(db, 'users', firebaseUser.uid),
                (docSnap) => {
                    if (docSnap.exists()) {
                        // 인증 핵심 문서 — safeParse 로 안전 바인딩(role/status 등 폴백).
                        // 단, createdAt 의 Timestamp 는 아래 신규가입 판정에 쓰이므로 원본을 따로 보존한다.
                        const raw = docSnap.data();
                        const parsed = userSchema.safeParse({ id: docSnap.id, ...raw });
                        const data: UserDoc = (parsed.success
                            ? { ...parsed.data, createdAt: raw.createdAt }
                            : { id: docSnap.id, ...raw }) as UserDoc;
                        setUserData(data);
                        
                        // Sentry 사용자 컨텍스트 설정 (에러 추적 시 역할/기관 파악)
                        setSentryUser({ 
                            uid: firebaseUser.uid, 
                            email: firebaseUser.email || '', 
                            role: data.role, 
                            organizationId: data.organizationId || '' 
                        });

                        // Custom Claims 토큰 갱신: 초기 로드 또는 role/orgId 변경 시 강제 갱신
                        const prev = prevClaimsRef.current;
                        const isInitialLoad = prev.role === undefined;
                        const isClaimsChanged = !isInitialLoad && (prev.role !== data.role || prev.orgId !== data.organizationId);
                        prevClaimsRef.current = { role: data.role, orgId: data.organizationId || undefined };

                        const finishLoading = () => {
                            // 기관 상태 실시간 감시 (soft delete 감지)
                            if (data.organizationId && data.role !== 'superAdmin') {
                                if (unsubscribeOrg) unsubscribeOrg();

                                const startOrgWatch = (orgRetryCount = 0) => {
                                    if (cancelled) return;
                                    unsubscribeOrg = onSnapshot(
                                        doc(db, 'organizations', data.organizationId!),
                                        (orgSnap) => {
                                            if (orgSnap.exists()) {
                                                setOrgDeleted(orgSnap.data().status === 'deleted');
                                            } else {
                                                setOrgDeleted(true);
                                            }
                                        },
                                        (err) => {
                                            const errCode = (err as { code?: string })?.code;
                                            if (errCode === 'permission-denied' && orgRetryCount < 2) {
                                                // 낡은 토큰일 수 있음 → 조용히 토큰 갱신 후 재시도
                                                if (unsubscribeOrg) { unsubscribeOrg(); unsubscribeOrg = null; }
                                                const waitMs = 1000 * 2 ** orgRetryCount;
                                                refreshToken(firebaseUser)
                                                    .catch(() => {}) // 토큰 갱신 실패해도 재시도
                                                    .then(() => scheduleRetry(() => startOrgWatch(orgRetryCount + 1), waitMs));
                                            } else if (errCode === 'permission-denied') {
                                                console.warn('[Auth] 기관 상태 감시 — 재시도 소진, 사용자에게 복구 안내');
                                                requestRecovery('org');
                                            } else {
                                                logger.error('기관 상태 감시 실패:', err);
                                            }
                                        }
                                    );
                                };

                                const createdAt = data.createdAt;
                                const createdMillis = (createdAt && typeof createdAt === 'object' && 'toMillis' in createdAt)
                                    ? (createdAt as { toMillis: () => number }).toMillis()
                                    : (createdAt instanceof Date ? createdAt.getTime() : 0);

                                const isNewlyCreated = createdMillis > 0 && (Date.now() - createdMillis) < 5000;

                                if (isNewlyCreated) {
                                    scheduleRetry(() => startOrgWatch(), 500);
                                } else {
                                    startOrgWatch();
                                }
                            }
                            setLoading(false);
                        };

                        if (isInitialLoad || isClaimsChanged) {
                            if (isInitialLoad) {
                                // 초기 로드: 토큰 갱신 완료 후 loading 해제 (재시도 포함)
                                refreshTokenSilently(firebaseUser)
                                    .finally(() => { finishLoading(); });
                            } else {
                                // 이후 변경: fire-and-forget + 즉시 loading 해제
                                refreshTokenSilently(firebaseUser);
                                finishLoading();
                            }
                        } else {
                            finishLoading();
                        }
                    } else {
                        // 사용자 문서가 없거나 삭제됨
                        if (unsubscribeOrg) { unsubscribeOrg(); unsubscribeOrg = null; }
                        setUserData(null);
                        setOrgDeleted(false);
                        setLoading(false);
                    }
                },
                (err: { code?: string }) => {
                    if (err?.code === 'permission-denied' && retryCount < 2) {
                        // 캐시된 세션의 낡은 토큰일 수 있음 → 토큰 갱신 후 재시도
                        console.debug(`[Auth] 사용자 데이터 접근 권한 없음 — 토큰 갱신 후 재시도 (${retryCount + 1}/2)`);
                        if (unsubscribeUser) { unsubscribeUser(); unsubscribeUser = null; }
                        const waitMs = 1000 * 2 ** retryCount;
                        refreshToken(firebaseUser)
                            .then(() => { scheduleRetry(() => startUserWatch(retryCount + 1), waitMs); })
                            .catch(() => {
                                // 토큰 갱신 실패해도 재시도
                                scheduleRetry(() => startUserWatch(retryCount + 1), waitMs);
                            });
                    } else if (err?.code === 'permission-denied') {
                        // 재시도 소진 → 사용자에게 복구 안내. 지금 화면(작성 중인 내용)을 지키려고
                        // userData 는 비우지 않는다 — 비우면 앱이 초대코드 화면 등으로 바뀐다.
                        console.warn('[Auth] 사용자 데이터 접근 — 재시도 소진, 사용자에게 복구 안내');
                        setLoading(false);
                        requestRecovery('user');
                    } else {
                        logger.error('사용자 데이터 실시간 감시 실패:', err);
                        setUserData(null);
                        setLoading(false);
                    }
                }
            );
        };

        startUserWatch();

        return () => {
            cancelled = true;
            retryTimers.forEach(clearTimeout);
            retryTimers.clear();
            if (unsubscribeUser) unsubscribeUser();
            if (unsubscribeOrg) unsubscribeOrg();
        };
    }, [firebaseUser, retryNonce]);

    const effectiveLoading = loading || isUserMismatched;

    return { userData, orgDeleted, loading: effectiveLoading };
}
