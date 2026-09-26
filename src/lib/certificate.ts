/**
 * 기관 고유번호증 사본 경로 — 서버 functions/src/utils/certificatePath.ts 와 같은 규칙.
 *
 * 기관 문서에는 토큰 URL 이 아니라 객체 경로(uniqueNumberImagePath)만 저장한다. 기관 문서는 직원도
 * 읽으므로, 토큰 URL 을 두면 Storage 규칙과 무관하게 파일이 열렸다. 화면은 열람 시점에
 * getDownloadURL 로 URL 을 받는다(storage.rules 상 superAdmin·해당 기관 admin 만 가능).
 * 과거 문서에는 URL(uniqueNumberImageUrl)만 있으므로 경로를 추출하는 폴백을 둔다.
 */
import { getDownloadURL, ref } from 'firebase/storage';
import { storage } from './firebase';

/** 다운로드 URL 에서 객체 경로를 추출한다. 이미 경로 형태면 그대로 돌려준다. */
export const extractStoragePath = (urlOrPath: string): string => {
    const marker = '/o/';
    const idx = urlOrPath.indexOf(marker);
    if (idx < 0) return urlOrPath;
    return decodeURIComponent(urlOrPath.slice(idx + marker.length).split('?')[0]);
};

/** 기관 데이터에서 고유번호증 경로를 구한다. 없으면 null. */
export const certificatePathOf = (org: {
    uniqueNumberImagePath?: string;
    uniqueNumberImageUrl?: string;
}): string | null => {
    if (org.uniqueNumberImagePath) return org.uniqueNumberImagePath;
    if (org.uniqueNumberImageUrl) return extractStoragePath(org.uniqueNumberImageUrl);
    return null;
};

/** 열람용 URL 을 받는다 — Storage 규칙이 적용된다(권한 없으면 storage/unauthorized). */
export const resolveCertificateUrl = (path: string): Promise<string> =>
    getDownloadURL(ref(storage, path));
