/**
 * SkipLink — "본문 바로가기" 건너뛰기 링크 (WCAG 2.4.1).
 * 사용 컴포넌트: AdminLayout, EmployeeLayout, SuperAdminLayout
 *
 * 평소에는 화면에 보이지 않다가(sr-only) 키보드 포커스를 받으면 좌상단에 나타난다.
 * 대상은 `<main id={targetId} tabIndex={-1}>`. BrowserRouter 에서 URL 에 해시를 남기지 않도록
 * 기본 동작 대신 직접 포커스를 옮긴다.
 */
export const MAIN_CONTENT_ID = 'main-content';

export default function SkipLink({ targetId = MAIN_CONTENT_ID }: { targetId?: string }) {
    return (
        <a
            href={`#${targetId}`}
            onClick={(e) => {
                const target = document.getElementById(targetId);
                if (!target) return;
                e.preventDefault();
                target.focus();
                target.scrollIntoView?.({ block: 'start' });
            }}
            className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-[10000] focus:px-4 focus:py-3 focus:rounded-xl focus:bg-primary-600 focus:text-white focus:font-semibold focus:shadow-lg focus:outline-none focus:ring-2 focus:ring-white"
        >
            본문 바로가기
        </a>
    );
}
