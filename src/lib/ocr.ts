import { getFunctions, httpsCallable } from 'firebase/functions';
import app from './firebase';

const functions = getFunctions(app, 'asia-northeast3');

/**
 * 고유번호증 OCR — 문서 유형 판별 + 정보 추출 + 기관명 대조 검증
 * 서버 ocrDocument 는 storagePath 를 Admin SDK 로 내려받아 OCR 한다. (경로 인가는 서버에서 재검증 —
 * superAdmin·해당 기관 admin 만)
 * @param storagePath - Storage 객체 경로 (certificatePathOf 로 구한다)
 * @param orgName - 신청한 기관명 (대조 기준)
 * @returns {Promise<{documentType, uniqueNumber, extractedName, nameMatch, address, aiVerified}>}
 */
export const ocrDocumentVerify = async (storagePath: string, orgName: string) => {
    const callable = httpsCallable(functions, 'ocrDocument', { timeout: 120000 });
    const result = await callable({ storagePath, orgName });
    return result.data;
};
