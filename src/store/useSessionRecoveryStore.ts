import { create } from 'zustand';

/**
 * 세션 복구 안내 상태.
 *
 * useUserSync 가 사용자·기관 문서 감시에서 permission-denied 를 토큰 갱신 재시도(2회) 뒤에도 계속 받으면
 * 예전에는 IndexedDB 를 비우고 **그 자리에서 자동 로그아웃**했다. 작성 중이던 내용이 예고 없이 사라지고,
 * AI_RULES Rule 2("권한 오류에 자동 로그아웃 금지, 사용자 행동 유도")와도 어긋났다(2026-11 결정).
 * 이제 이 스토어에 "복구 필요"만 남기고, SessionRecoveryDialog 가 사용자에게 [다시 시도]·[다시 로그인]을 묻는다.
 */
export type SessionRecoverySource = 'user' | 'org';

interface SessionRecoveryState {
    /** 안내가 떠 있어야 하는가 */
    needed: boolean;
    /** 어느 감시에서 재시도가 소진됐는가(진단용) */
    source: SessionRecoverySource | null;
    /** [다시 시도] 때마다 1 씩 늘어난다 — useUserSync 가 이 값으로 감시를 처음부터 다시 연다 */
    retryNonce: number;
    request: (source: SessionRecoverySource) => void;
    retry: () => void;
    reset: () => void;
}

export const useSessionRecoveryStore = create<SessionRecoveryState>((set) => ({
    needed: false,
    source: null,
    retryNonce: 0,
    request: (source) => set({ needed: true, source }),
    retry: () => set((s) => ({ needed: false, source: null, retryNonce: s.retryNonce + 1 })),
    reset: () => set({ needed: false, source: null }),
}));
