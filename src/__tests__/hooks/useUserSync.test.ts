import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act, waitFor } from '@testing-library/react';

// ─────────────────────────────────────────────
// 외부 의존성 Mock (import보다 반드시 위에)
// ─────────────────────────────────────────────

// onSnapshot 콜백을 테스트에서 직접 호출하기 위해 외부 변수로 캡처
type SnapCallback = (snap: object) => void;
type ErrCallback = (err: object) => void;

let captureUserCallback: SnapCallback = () => {};
let captureUserErrCallback: ErrCallback = () => {};
let captureOrgCallback: SnapCallback = () => {};
let captureOrgErrCallback: ErrCallback = () => {};
let onSnapshotCallCount = 0;

const mockUnsubscribeUser = vi.fn();
const mockUnsubscribeOrg = vi.fn();

vi.mock('firebase/firestore', () => ({
    // userSchema → common.ts(timestampSchema) 가 z.instanceof(Timestamp) 를 참조하므로 mock 에 포함
    Timestamp: class Timestamp { toDate() { return new Date(); } },
    clearIndexedDbPersistence: vi.fn().mockResolvedValue(undefined),
    doc: vi.fn((_db, collection, _id) => ({ _collection: collection })),
    onSnapshot: vi.fn((docRef, callback, errCallback) => {
        onSnapshotCallCount++;
        const col = (docRef as { _collection: string })._collection;
        if (col === 'users') {
            captureUserCallback = callback as SnapCallback;
            captureUserErrCallback = (errCallback as ErrCallback) ?? (() => {});
            return mockUnsubscribeUser;
        }
        // organizations 감시
        captureOrgCallback = callback as SnapCallback;
        captureOrgErrCallback = (errCallback as ErrCallback) ?? (() => {});
        return mockUnsubscribeOrg;
    }),
}));

vi.mock('../../lib/firebase', () => ({
    db: {},
}));

const mockRefreshTokenSilently = vi.fn().mockResolvedValue(undefined);
const mockRefreshToken = vi.fn().mockResolvedValue(undefined);

vi.mock('../../lib/tokenRefresh', () => ({
    refreshTokenSilently: (...args: unknown[]) => mockRefreshTokenSilently(...args),
    refreshToken: (...args: unknown[]) => mockRefreshToken(...args),
}));

const mockLogout = vi.fn().mockResolvedValue(undefined);

vi.mock('../../lib/auth', () => ({
    logout: () => mockLogout(),
}));

vi.mock('../../lib/sentry', () => ({
    setSentryUser: vi.fn(),
}));

const mockClearSessionCaches = vi.fn().mockResolvedValue(undefined);

vi.mock('../../lib/sessionCleanup', () => ({
    clearSessionCaches: () => mockClearSessionCaches(),
}));

vi.mock('../../lib/toast', () => ({
    toast: { error: vi.fn() },
    default: { error: vi.fn() },
}));

// ─────────────────────────────────────────────
// 테스트 대상 import (mock 선언 이후)
// ─────────────────────────────────────────────
import { useUserSync } from '../../hooks/auth/useUserSync';
import { clearIndexedDbPersistence } from 'firebase/firestore';
import { useSessionRecoveryStore } from '../../store/useSessionRecoveryStore';

// ─────────────────────────────────────────────
// 헬퍼: 가짜 Firebase 유저 생성
// ─────────────────────────────────────────────
function makeFirebaseUser(uid = 'test-uid', isAnonymous = false) {
    return {
        uid,
        email: `${uid}@test.com`,
        isAnonymous,
        getIdToken: vi.fn().mockResolvedValue('mock-token'),
    };
}

/** 가짜 Firestore 스냅샷 생성 */
function makeSnap(exists: boolean, data?: object, id = 'test-uid') {
    return {
        exists: () => exists,
        id,
        data: () => data ?? {},
    };
}

// ─────────────────────────────────────────────
// describe 그룹
// ─────────────────────────────────────────────

describe('useUserSync', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        onSnapshotCallCount = 0;
        captureUserCallback = () => {};
        captureUserErrCallback = () => {};
        captureOrgCallback = () => {};
        captureOrgErrCallback = () => {};
    });

    // ─────────────────────────────────
    // 1) 초기 상태
    // ─────────────────────────────────
    describe('초기 상태', () => {
        it('firebaseUser가 null이면 loading: false, userData: null을 반환한다', async () => {
            const { result } = renderHook(() => useUserSync(null));

            await waitFor(() => {
                expect(result.current.loading).toBe(false);
            });

            expect(result.current.userData).toBeNull();
            expect(result.current.orgDeleted).toBe(false);
        });

        it('익명 사용자(isAnonymous: true)이면 loading: false, userData: null을 반환한다', async () => {
            const anonUser = makeFirebaseUser('anon-uid', true);
            const { result } = renderHook(() => useUserSync(anonUser as never));

            await waitFor(() => {
                expect(result.current.loading).toBe(false);
            });

            expect(result.current.userData).toBeNull();
        });

        it('firebaseUser가 있으면 스냅샷 이벤트 도착 전까지 loading: true를 유지한다', async () => {
            const user = makeFirebaseUser();
            const { result } = renderHook(() => useUserSync(user as never));

            // 아직 captureUserCallback을 호출하지 않은 상태
            expect(result.current.loading).toBe(true);
        });
    });

    // ─────────────────────────────────
    // 2) 정상 유저 데이터 수신
    // ─────────────────────────────────
    describe('정상 유저 데이터 수신', () => {
        it('유저 문서가 존재하면 userData를 설정하고 loading: false가 된다', async () => {
            const user = makeFirebaseUser('uid-001');
            const { result } = renderHook(() => useUserSync(user as never));

            // Firestore 유저 스냅샷 이벤트 발생 (organizationId 없음 → 기관 감시 없음)
            await act(async () => {
                captureUserCallback(
                    makeSnap(true, { name: '홍길동', role: 'staff', organizationId: null }, 'uid-001')
                );
                // refreshTokenSilently가 resolve되도록 flush
                await mockRefreshTokenSilently.mock.results[0]?.value;
            });

            await waitFor(() => {
                expect(result.current.loading).toBe(false);
            });

            expect(result.current.userData?.name).toBe('홍길동');
            expect(result.current.userData?.id).toBe('uid-001');
        });

        it('organizationId가 있는 유저는 기관 감시 onSnapshot도 추가로 구독한다', async () => {
            const user = makeFirebaseUser('uid-002');
            const { result: _result } = renderHook(() => useUserSync(user as never));

            await act(async () => {
                captureUserCallback(
                    makeSnap(true, { name: '김관리', role: 'admin', organizationId: 'org-xyz' }, 'uid-002')
                );
                await mockRefreshTokenSilently.mock.results[0]?.value;
            });

            // users + organizations 두 번 구독
            await waitFor(() => {
                expect(onSnapshotCallCount).toBe(2);
            });
        });

        it('superAdmin은 organizationId가 있어도 기관 상태를 감시하지 않는다', async () => {
            const user = makeFirebaseUser('uid-super');
            renderHook(() => useUserSync(user as never));

            await act(async () => {
                captureUserCallback(
                    makeSnap(true, { name: '슈퍼어드민', role: 'superAdmin', organizationId: 'org-abc' }, 'uid-super')
                );
                await mockRefreshTokenSilently.mock.results[0]?.value;
            });

            // users 1번만 구독 (organizations 미구독)
            await waitFor(() => {
                expect(onSnapshotCallCount).toBe(1);
            });
        });
    });

    // ─────────────────────────────────
    // 3) 유저 문서 없음
    // ─────────────────────────────────
    describe('유저 문서가 없는 경우', () => {
        it('exists()가 false이면 userData: null, loading: false를 반환한다', async () => {
            const user = makeFirebaseUser('ghost-uid');
            const { result } = renderHook(() => useUserSync(user as never));

            await act(async () => {
                captureUserCallback(makeSnap(false));
            });

            await waitFor(() => {
                expect(result.current.loading).toBe(false);
            });

            expect(result.current.userData).toBeNull();
        });
    });

    // ─────────────────────────────────
    // 4) 기관 삭제 감지
    // ─────────────────────────────────
    describe('기관 삭제(orgDeleted) 감지', () => {
        it('기관 문서가 존재하지 않으면 orgDeleted: true가 된다', async () => {
            const user = makeFirebaseUser('uid-003');
            const { result } = renderHook(() => useUserSync(user as never));

            await act(async () => {
                captureUserCallback(
                    makeSnap(true, { name: '이용자', role: 'staff', organizationId: 'org-deleted' }, 'uid-003')
                );
                await mockRefreshTokenSilently.mock.results[0]?.value;
            });

            await act(async () => {
                // 기관 문서 없음
                captureOrgCallback(makeSnap(false));
            });

            expect(result.current.orgDeleted).toBe(true);
        });

        it('기관 status가 "deleted"이면 orgDeleted: true가 된다', async () => {
            const user = makeFirebaseUser('uid-004');
            const { result } = renderHook(() => useUserSync(user as never));

            await act(async () => {
                captureUserCallback(
                    makeSnap(true, { name: '이용자2', role: 'staff', organizationId: 'org-soft-deleted' }, 'uid-004')
                );
                await mockRefreshTokenSilently.mock.results[0]?.value;
            });

            await act(async () => {
                captureOrgCallback(makeSnap(true, { status: 'deleted' }));
            });

            expect(result.current.orgDeleted).toBe(true);
        });

        it('기관 status가 "active"이면 orgDeleted: false를 유지한다', async () => {
            const user = makeFirebaseUser('uid-005');
            const { result } = renderHook(() => useUserSync(user as never));

            await act(async () => {
                captureUserCallback(
                    makeSnap(true, { name: '정상이용자', role: 'staff', organizationId: 'org-active' }, 'uid-005')
                );
                await mockRefreshTokenSilently.mock.results[0]?.value;
            });

            await act(async () => {
                captureOrgCallback(makeSnap(true, { status: 'active' }));
            });

            expect(result.current.orgDeleted).toBe(false);
        });
    });

    // ─────────────────────────────────
    // 5) uid 불일치 보호 (isUserMismatched)
    // ─────────────────────────────────
    describe('uid 변경 시 effectiveLoading 보호', () => {
        it('firebaseUser uid가 변경되면 새 데이터가 도착할 때까지 loading: true가 된다', async () => {
            const userA = makeFirebaseUser('uid-A');
            const userB = makeFirebaseUser('uid-B');

            const { result, rerender } = renderHook(
                ({ user }) => useUserSync(user as never),
                { initialProps: { user: userA } }
            );

            // A 유저 데이터 정착
            await act(async () => {
                captureUserCallback(
                    makeSnap(true, { name: 'A유저', role: 'staff', organizationId: null }, 'uid-A')
                );
                await mockRefreshTokenSilently.mock.results[0]?.value;
            });

            await waitFor(() => {
                expect(result.current.loading).toBe(false);
            });

            // B 유저로 교체 → isUserMismatched = true → effectiveLoading = true
            rerender({ user: userB });
            expect(result.current.loading).toBe(true);
        });
    });

    // ─────────────────────────────────
    // 5-1) 세션 해제 시 캐시 정리
    // ─────────────────────────────────
    describe('세션 해제 시 캐시 정리', () => {
        it('앱 시작 직후의 null(인증 확인 전)에서는 캐시를 비우지 않는다', () => {
            const { rerender } = renderHook(
                ({ user }) => useUserSync(user as never),
                { initialProps: { user: null as ReturnType<typeof makeFirebaseUser> | null } }
            );
            rerender({ user: makeFirebaseUser('uid-A') });
            expect(mockClearSessionCaches).not.toHaveBeenCalled();
        });

        it('로그인 → 로그아웃(null) 전환에서 캐시를 비운다', () => {
            const { rerender } = renderHook(
                ({ user }) => useUserSync(user as never),
                { initialProps: { user: makeFirebaseUser('uid-A') as ReturnType<typeof makeFirebaseUser> | null } }
            );
            expect(mockClearSessionCaches).not.toHaveBeenCalled();
            rerender({ user: null });
            expect(mockClearSessionCaches).toHaveBeenCalledTimes(1);
        });

        it('다른 사용자로 바로 바뀌어도 캐시를 비운다', () => {
            const { rerender } = renderHook(
                ({ user }) => useUserSync(user as never),
                { initialProps: { user: makeFirebaseUser('uid-A') } }
            );
            rerender({ user: makeFirebaseUser('uid-B') });
            expect(mockClearSessionCaches).toHaveBeenCalledTimes(1);
        });

        it('같은 사용자의 재렌더(새 User 객체)에서는 비우지 않는다', () => {
            const { rerender } = renderHook(
                ({ user }) => useUserSync(user as never),
                { initialProps: { user: makeFirebaseUser('uid-A') } }
            );
            rerender({ user: makeFirebaseUser('uid-A') });
            expect(mockClearSessionCaches).not.toHaveBeenCalled();
        });
    });

    // ─────────────────────────────────
    // 6) 언마운트 시 구독 해제
    // ─────────────────────────────────
    describe('언마운트 시 정리(cleanup)', () => {
        it('언마운트 시 유저 onSnapshot 구독이 해제된다', async () => {
            const user = makeFirebaseUser('uid-cleanup');
            const { unmount } = renderHook(() => useUserSync(user as never));

            await act(async () => {
                captureUserCallback(
                    makeSnap(true, { name: '정리테스트', role: 'staff', organizationId: null }, 'uid-cleanup')
                );
                await mockRefreshTokenSilently.mock.results[0]?.value;
            });

            unmount();

            expect(mockUnsubscribeUser).toHaveBeenCalled();
        });

        it('언마운트 시 firebaseUser가 null이면 구독 해제를 호출하지 않는다', () => {
            const { unmount } = renderHook(() => useUserSync(null));
            unmount();

            expect(mockUnsubscribeUser).not.toHaveBeenCalled();
        });
    });

    // ─────────────────────────────────
    // 7) permission-denied 에러 처리
    // ─────────────────────────────────
    describe('permission-denied 에러 처리', () => {
        it('permission-denied 에러 발생 시 refreshToken 호출 후 재시도한다', async () => {
            const user = makeFirebaseUser('uid-retry');
            renderHook(() => useUserSync(user as never));

            await act(async () => {
                captureUserErrCallback({ code: 'permission-denied' });
                await mockRefreshToken.mock.results[0]?.value;
            });

            expect(mockRefreshToken).toHaveBeenCalled();
        });

        // 이 훅에는 "좀비 타이머가 만료되며 옛 사용자로 재구독해 권한 에러가 무한 반복된다"는
        // 방어(retryTimers + cleanup)가 있는데, scheduleRetry 는 refreshToken() 의 .then()
        // 안에서 호출되므로 언마운트가 그 사이에 끼면 Set 이 비워진 다음에 등록돼
        // clearTimeout 대상에서 빠졌다. 재시도 지연(1000ms)으로 타이머 등록 여부를 식별한다.
        it('언마운트가 토큰 갱신 도중에 끼어도 재시도 타이머를 남기지 않는다', async () => {
            const setTimeoutSpy = vi.spyOn(globalThis, 'setTimeout');
            let resolveRefresh: () => void = () => {};
            mockRefreshToken.mockImplementationOnce(
                () => new Promise<void>((resolve) => { resolveRefresh = resolve; })
            );

            const user = makeFirebaseUser('uid-zombie');
            const { unmount } = renderHook(() => useUserSync(user as never));

            // 토큰 갱신이 아직 pending 인 상태에서 언마운트
            captureUserErrCallback({ code: 'permission-denied' });
            unmount();

            // 이제 갱신이 완료되며 .then(scheduleRetry) 가 실행된다
            await act(async () => {
                resolveRefresh();
                await Promise.resolve();
            });

            const retryTimers = setTimeoutSpy.mock.calls.filter(([, ms]) => ms === 1000);
            expect(retryTimers).toHaveLength(0);
            setTimeoutSpy.mockRestore();
        });

        it('permission-denied가 아닌 에러는 재시도 없이 userData: null로 처리된다', async () => {
            const user = makeFirebaseUser('uid-err');
            const { result } = renderHook(() => useUserSync(user as never));

            await act(async () => {
                captureUserErrCallback({ code: 'unavailable' });
            });

            await waitFor(() => {
                expect(result.current.loading).toBe(false);
            });

            expect(result.current.userData).toBeNull();
            expect(mockRefreshToken).not.toHaveBeenCalled();
        });

        // AI_RULES Rule 2 — 권한 거부를 받자마자 로그아웃·캐시 삭제로 가지 않고, 토큰 갱신 후 재구독한다.
        describe('재시도 단계에서는 세션을 건드리지 않는다 (AI_RULES Rule 2)', () => {
            beforeEach(() => {
                vi.useFakeTimers();
                vi.spyOn(console, 'debug').mockImplementation(() => {});
            });

            afterEach(() => {
                vi.useRealTimers();
                vi.restoreAllMocks();
            });

            it('첫 권한 거부에서는 로그아웃·캐시 삭제 없이 토큰을 갱신하고 1초 뒤 재구독한다', async () => {
                const user = makeFirebaseUser('uid-rule2');
                renderHook(() => useUserSync(user as never));
                expect(onSnapshotCallCount).toBe(1);

                await act(async () => {
                    captureUserErrCallback({ code: 'permission-denied' });
                    await Promise.resolve();
                });

                expect(mockRefreshToken).toHaveBeenCalledWith(user);
                expect(mockUnsubscribeUser).toHaveBeenCalledTimes(1);
                expect(mockLogout).not.toHaveBeenCalled();
                expect(clearIndexedDbPersistence).not.toHaveBeenCalled();

                await act(async () => { await vi.advanceTimersByTimeAsync(999); });
                expect(onSnapshotCallCount).toBe(1);
                await act(async () => { await vi.advanceTimersByTimeAsync(1); });
                expect(onSnapshotCallCount).toBe(2);
                expect(mockLogout).not.toHaveBeenCalled();
            });

            it('토큰 갱신이 실패해도 로그아웃하지 않고 재구독을 시도한다', async () => {
                mockRefreshToken.mockRejectedValueOnce(Object.assign(new Error('net'), { code: 'auth/network-request-failed' }));
                const user = makeFirebaseUser('uid-rule2-fail');
                renderHook(() => useUserSync(user as never));

                await act(async () => {
                    captureUserErrCallback({ code: 'permission-denied' });
                    await vi.advanceTimersByTimeAsync(1000);
                });

                expect(onSnapshotCallCount).toBe(2);
                expect(mockLogout).not.toHaveBeenCalled();
                expect(clearIndexedDbPersistence).not.toHaveBeenCalled();
            });

            it('기관 상태 감시의 첫 권한 거부도 로그아웃 없이 토큰 갱신 후 기관 감시만 재구독한다', async () => {
                const user = makeFirebaseUser('uid-org-rule2');
                const { result } = renderHook(() => useUserSync(user as never));

                await act(async () => {
                    captureUserCallback(
                        makeSnap(true, { name: '김관리', role: 'admin', organizationId: 'org-1' }, 'uid-org-rule2')
                    );
                    await mockRefreshTokenSilently.mock.results[0]?.value;
                });
                expect(onSnapshotCallCount).toBe(2);

                await act(async () => {
                    captureOrgErrCallback({ code: 'permission-denied' });
                    await Promise.resolve();
                });

                expect(mockRefreshToken).toHaveBeenCalledWith(user);
                expect(mockUnsubscribeOrg).toHaveBeenCalledTimes(1);
                expect(mockUnsubscribeUser).not.toHaveBeenCalled();
                expect(mockLogout).not.toHaveBeenCalled();
                // 사용자 정보는 그대로 유지된다 — 화면이 로그인 상태를 잃지 않는다
                expect(result.current.userData?.name).toBe('김관리');

                await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
                expect(onSnapshotCallCount).toBe(3);
                expect(mockLogout).not.toHaveBeenCalled();
            });

            // 재시도를 다 써도 자동 로그아웃하지 않는다 — 복구 안내(SessionRecoveryDialog)를 띄우고 사용자가 고른다.
            describe('재시도 소진 시 자동 로그아웃 대신 복구 안내', () => {
                beforeEach(() => {
                    useSessionRecoveryStore.setState({ needed: false, source: null, retryNonce: 0 });
                    vi.spyOn(console, 'warn').mockImplementation(() => {});
                });

                /** 사용자 감시를 권한 거부로 3번 실패시킨다(재시도 2회 + 소진). */
                const exhaustUserWatch = async () => {
                    for (let i = 0; i < 3; i++) {
                        await act(async () => {
                            captureUserErrCallback({ code: 'permission-denied' });
                            await vi.advanceTimersByTimeAsync(1000 * 2 ** i);
                        });
                    }
                };

                it('사용자 감시가 소진되면 로그아웃·캐시 삭제 없이 복구 안내를 요청하고 로딩을 끝낸다', async () => {
                    const user = makeFirebaseUser('uid-exhaust');
                    const { result } = renderHook(() => useUserSync(user as never));

                    await exhaustUserWatch();

                    expect(onSnapshotCallCount).toBe(3);
                    expect(mockLogout).not.toHaveBeenCalled();
                    expect(clearIndexedDbPersistence).not.toHaveBeenCalled();
                    expect(useSessionRecoveryStore.getState()).toMatchObject({ needed: true, source: 'user' });
                    expect(result.current.loading).toBe(false);
                });

                it('[다시 시도]는 로그아웃 없이 감시를 처음부터 다시 열고, 로딩 화면으로 덮지 않는다', async () => {
                    const user = makeFirebaseUser('uid-retry');
                    const { result } = renderHook(() => useUserSync(user as never));
                    await exhaustUserWatch();
                    expect(onSnapshotCallCount).toBe(3);

                    act(() => useSessionRecoveryStore.getState().retry());

                    expect(onSnapshotCallCount).toBe(4);
                    expect(result.current.loading).toBe(false);
                    expect(useSessionRecoveryStore.getState().needed).toBe(false);
                    expect(mockLogout).not.toHaveBeenCalled();
                });

                it('기관 감시가 소진돼도 사용자 정보는 그대로 두고 복구 안내만 요청한다', async () => {
                    const user = makeFirebaseUser('uid-org-exhaust');
                    const { result } = renderHook(() => useUserSync(user as never));
                    await act(async () => {
                        captureUserCallback(
                            makeSnap(true, { name: '김관리', role: 'admin', organizationId: 'org-1' }, 'uid-org-exhaust')
                        );
                        await mockRefreshTokenSilently.mock.results[0]?.value;
                    });

                    for (let i = 0; i < 3; i++) {
                        await act(async () => {
                            captureOrgErrCallback({ code: 'permission-denied' });
                            await vi.advanceTimersByTimeAsync(1000 * 2 ** i);
                        });
                    }

                    expect(useSessionRecoveryStore.getState()).toMatchObject({ needed: true, source: 'org' });
                    expect(result.current.userData?.name).toBe('김관리');
                    expect(mockLogout).not.toHaveBeenCalled();
                    expect(clearIndexedDbPersistence).not.toHaveBeenCalled();
                });
            });
        });
    });
});
