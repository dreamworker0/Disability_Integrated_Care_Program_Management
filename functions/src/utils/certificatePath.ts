/**
 * 기관 고유번호증 사본의 Storage 경로 해석.
 *
 * 예전에는 토큰이 붙은 다운로드 URL(`uniqueNumberImageUrl`)을 기관 문서에 저장했다. 기관 문서는
 * 기관 멤버(직원 포함)가 읽을 수 있어서, 토큰 URL 만 알면 Storage 규칙과 무관하게 파일을 열 수 있었다.
 * 이제는 비밀이 아닌 객체 경로(`uniqueNumberImagePath`)만 저장하고, 화면은 열람 시점에
 * getDownloadURL 로 URL 을 받는다(Storage 규칙상 superAdmin·해당 기관 admin 만 가능).
 *
 * 과거 문서에는 URL 만 있으므로 URL 에서 경로를 추출하는 폴백을 둔다
 * (scripts/migrate-certificate-url-to-path.ts 로 옮긴 뒤에도 안전하게 동작).
 */

/** 다운로드 URL 에서 객체 경로를 추출한다. 이미 경로 형태면 그대로 돌려준다. */
export function extractStoragePath(urlOrPath: string): string {
    const marker = "/o/";
    const idx = urlOrPath.indexOf(marker);
    if (idx < 0) return urlOrPath;
    return decodeURIComponent(urlOrPath.slice(idx + marker.length).split("?")[0]);
}

/** 기관 문서 데이터에서 고유번호증 경로를 구한다. 없으면 null. */
export function certificatePathOf(data: Record<string, unknown> | undefined): string | null {
    const path = data?.uniqueNumberImagePath;
    if (typeof path === "string" && path.length > 0) return path;
    const legacyUrl = data?.uniqueNumberImageUrl;
    if (typeof legacyUrl === "string" && legacyUrl.length > 0) return extractStoragePath(legacyUrl);
    return null;
}
