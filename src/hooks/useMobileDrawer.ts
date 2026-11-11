import { useCallback, useSyncExternalStore, type RefObject } from 'react';
import { useDialogA11y } from './useDialogA11y';

/**
 * useMobileDrawer — 모바일에서만 드로어로 바뀌는 사이드바의 접근성 처리.
 * 사용 컴포넌트: AdminLayout, SuperAdminLayout
 *
 * 사이드바는 데스크톱(`lg`, 64rem 이상)에서는 항상 보이고, 그보다 좁으면 화면 밖(-translate-x-full)에
 * 숨어 있다가 '메뉴 열기'로 들어온다. 화면 밖으로 밀어낸 것은 시각적으로만 숨긴 것이라, 그대로 두면
 * Tab 과 스크린리더가 보이지 않는 메뉴 링크를 계속 읽는다. 그래서:
 *
 * - 모바일 + 닫힘: 사이드바에 `inert` → 포커스·보조기술에서 빠진다(`asideInert`).
 * - 모바일 + 열림: 사이드바를 모달 대화상자로 다룬다(`drawerOpen`) — 포커스를 안으로 옮기고 Tab 을 가두며,
 *   Esc 로 닫고, 닫히면 '메뉴 열기' 버튼으로 포커스를 돌려준다(useDialogA11y). 뒤쪽 본문은 호출부가
 *   `inert={drawerOpen}` 으로 막는다.
 * - 데스크톱: 사이드바는 평범한 내비게이션이다 — inert 도, 포커스 트랩도 걸지 않는다.
 */

/** Tailwind v4 `lg` 브레이크포인트(64rem)와 같은 기준 */
export const DESKTOP_SIDEBAR_QUERY = '(min-width: 64rem)';

function useMediaQuery(query: string): boolean {
    const subscribe = useCallback(
        (onChange: () => void) => {
            const mql = typeof window !== 'undefined' ? window.matchMedia?.(query) : undefined;
            if (!mql) return () => {};
            mql.addEventListener('change', onChange);
            return () => mql.removeEventListener('change', onChange);
        },
        [query],
    );
    const getSnapshot = () => (typeof window !== 'undefined' ? window.matchMedia?.(query)?.matches ?? false : false);
    return useSyncExternalStore(subscribe, getSnapshot, () => false);
}

export interface UseMobileDrawerOptions {
    /** 사이드바 열림 상태(모바일에서만 의미가 있다) */
    open: boolean;
    /** Esc 로 닫을 때 호출 */
    onClose: () => void;
    /** 사이드바(<aside>) 요소 */
    drawerRef: RefObject<HTMLElement | null>;
}

export interface UseMobileDrawerResult {
    /** 데스크톱 폭이라 사이드바가 항상 보이는지 */
    isDesktop: boolean;
    /** 모바일에서 드로어가 열려 있는지 — 이때 사이드바는 모달, 본문은 inert */
    drawerOpen: boolean;
    /** 모바일에서 드로어가 닫혀 화면 밖에 있는지 — 이때 사이드바는 inert */
    asideInert: boolean;
}

export function useMobileDrawer({ open, onClose, drawerRef }: UseMobileDrawerOptions): UseMobileDrawerResult {
    const isDesktop = useMediaQuery(DESKTOP_SIDEBAR_QUERY);
    const drawerOpen = open && !isDesktop;

    useDialogA11y({ isOpen: drawerOpen, dialogRef: drawerRef, onClose });

    return { isDesktop, drawerOpen, asideInert: !isDesktop && !open };
}
