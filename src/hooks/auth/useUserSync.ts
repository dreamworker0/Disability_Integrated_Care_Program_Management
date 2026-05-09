import { useState, useEffect, useRef } from 'react';
import { doc, onSnapshot, Unsubscribe } from 'firebase/firestore';
import { db } from '../../lib/firebase';
import { refreshTokenSilently, refreshToken } from '../../lib/tokenRefresh';
import { logout } from '../../lib/auth';
import { setSentryUser } from '../../lib/sentry';
import type { User as UserDoc } from '../../types/user';
import { User as FirebaseUser } from 'firebase/auth';
import { toast } from 'react-hot-toast';
import { logger } from '../../lib/logger';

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

    useEffect(() => {
        prevUserUid.current = firebaseUser?.uid || null;
        
        if (!firebaseUser || firebaseUser.isAnonymous) {
            // eslint-disable-next-line react-hooks/set-state-in-effect
            setUserData(null);
             
            setOrgDeleted(false);
             
            setLoading(false);
            setSentryUser(null); // 로그아웃 시 Sentry 컨텍스트 해제
            return;
        }

         
        setLoading(true);

        let unsubscribeUser: Unsubscribe | null = null;
        let unsubscribeOrg: Unsubscribe | null = null;

        const startUserWatch = (retryCount = 0) => {
            unsubscribeUser = onSnapshot(
                doc(db, 'users', firebaseUser.uid),
                (docSnap) => {
                    if (docSnap.exists()) {
                        const data = { id: docSnap.id, ...docSnap.data() } as UserDoc;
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
                                            logger.error('기관 상태 감시 실패:', err); 
                                            toast.error('기관 상태 감시 실패:');
                                            
                                            const errCode = (err as { code?: string })?.code;
                                            if (errCode === 'permission-denied' && orgRetryCount < 2) {
                                                if (unsubscribeOrg) { unsubscribeOrg(); unsubscribeOrg = null; }
                                                const waitMs = 1000 * 2 ** orgRetryCount;
                                                refreshToken(firebaseUser)
                                                    .catch(() => {}) // 토큰 갱신 실패해도 재시도
                                                    .then(() => setTimeout(() => startOrgWatch(orgRetryCount + 1), waitMs));
                                            } else if (errCode === 'permission-denied') {
                                                console.warn('[Auth] 기관 상태 감시 — 재시도 소진, 로그아웃');
                                                logout();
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
                                    setTimeout(startOrgWatch, 500);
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
                            .then(() => { setTimeout(() => startUserWatch(retryCount + 1), waitMs); })
                            .catch(() => {
                                // 토큰 갱신 실패해도 재시도
                                setTimeout(() => startUserWatch(retryCount + 1), waitMs);
                            });
                    } else if (err?.code === 'permission-denied') {
                        // 재시도 소진 → 로그아웃
                        console.warn('[Auth] 사용자 데이터 접근 — 재시도 소진, 로그아웃');
                        setUserData(null);
                        setLoading(false);
                        logout();
                    } else {
                        logger.error('사용자 데이터 실시간 감시 실패:', err); 
                        toast.error('사용자 데이터 실시간 감시 실패:');
                        setUserData(null);
                        setLoading(false);
                    }
                }
            );
        };

        startUserWatch();

        return () => {
            if (unsubscribeUser) unsubscribeUser();
            if (unsubscribeOrg) unsubscribeOrg();
        };
    }, [firebaseUser]);

    const effectiveLoading = loading || isUserMismatched;

    return { userData, orgDeleted, loading: effectiveLoading };
}
