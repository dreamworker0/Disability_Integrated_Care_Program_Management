/**
 * ThemeToggleSwitch — 다크 모드 켜기/끄기 토글 스위치.
 * 사용 컴포넌트: AdminLayout, SuperAdminLayout, employee/MorePage
 *
 * 시각 크기는 48×28px 알약 그대로 두고, 접근성 결함만 메운다.
 * - 키보드 포커스 링: 예전엔 `focus:outline-none` 만 있어 Tab 으로 와도 표시가 없었다(WCAG 2.4.7).
 *   `focus-visible` 링을 그려 마우스·터치 클릭에는 링이 생기지 않는다.
 * - 터치 영역: 높이 28px 는 최소 터치 타겟(48px, D16)에 못 미친다. 투명한 ::before 를 위아래로 10px 씩
 *   늘려 48×48px 을 누를 수 있게 한다(보이는 모양은 그대로).
 */
interface ThemeToggleSwitchProps {
    isDark: boolean;
    onToggle: () => void;
}

export default function ThemeToggleSwitch({ isDark, onToggle }: ThemeToggleSwitchProps) {
    return (
        <button
            type="button"
            onClick={onToggle}
            aria-label="다크 모드"
            aria-pressed={isDark}
            className={`relative inline-flex h-7 w-12 items-center rounded-full transition-colors duration-300 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-500 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-surface-900 before:absolute before:inset-x-0 before:-inset-y-2.5 before:content-[''] ${isDark ? 'bg-primary-600' : 'bg-surface-200'}`}
        >
            <span className={`inline-block h-5 w-5 transform rounded-full bg-white shadow-md transition-transform duration-300 ${isDark ? 'translate-x-6' : 'translate-x-1'}`} />
        </button>
    );
}
