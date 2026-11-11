/**
 * 첫 페인트 전 테마 결정(index.html 인라인 스크립트)과 앱이 공유하는 키·표식.
 *
 * index.html 의 인라인 스크립트는 모듈을 import 할 수 없어 같은 키를 문자열로 다시 적는다.
 * 두 쪽이 어긋나지 않게 src/__tests__/themeBoot.test.ts 가 다음을 고정한다:
 * - 인라인 스크립트가 아래 키를 그대로 쓰는지
 * - 인라인 스크립트의 "라이트 고정 경로" 목록이 전체 앱 라우트 중 useForceLightMode 화면과 같은지
 * - firebase.json CSP 의 script-src 해시가 인라인 스크립트 내용과 맞는지
 *
 * 규칙: 다크는 ① 저장된 선호(없으면 시스템 설정)가 다크이고 ② 직전 방문이 로그인 상태의 전체 앱이었으며
 * ③ 경로가 라이트 고정 화면이 아닐 때만 적용한다. 비로그인 경량 앱(lightEntry)은 테마를 적용하지 않아
 * 모든 화면이 라이트이므로, ② 표식이 없으면 다크를 걸지 않는다(걸면 랜딩이 다크로 깜빡인다).
 */

/** 테마 선호 저장 키 — useThemeStore 와 같은 값 */
export const THEME_STORAGE_KEY = 'theme-preference';

/** 로그인 상태로 전체 앱(appEntry)이 그려졌다는 표식. 값 자체는 개인정보가 아니다('1'). */
export const FULL_APP_SESSION_HINT_KEY = 'full-app-session';

/** 전체 앱 진입 시 — 다음 방문의 첫 페인트부터 저장된 테마를 적용하게 한다 */
export function markFullAppSession(): void {
    try {
        localStorage.setItem(FULL_APP_SESSION_HINT_KEY, '1');
    } catch {
        // 저장소가 막힌 환경(사생활 보호 모드 등)에서는 예전처럼 마운트 후 적용된다
    }
}

/** 로그아웃·비로그인 진입 시 — 표식을 지운다 */
export function clearFullAppSession(): void {
    try {
        localStorage.removeItem(FULL_APP_SESSION_HINT_KEY);
    } catch {
        // 위와 같음
    }
}
