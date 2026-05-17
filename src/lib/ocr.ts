import { getFunctions, httpsCallable } from 'firebase/functions';
import app from './firebase';

const functions = getFunctions(app, 'asia-northeast3');

/**
 * 고유번호증 OCR — 문서 유형 판별 + 정보 추출 + 검증
 * @param {string} imageUrl - Storage에 저장된 이미지 URL
 * @param {string} orgName - 입력한 기관명
 * @returns {Promise<{documentType, uniqueNumber, extractedName, nameMatch, address, aiVerified, rejected, rejectReason}>}
 */
export const ocrDocumentVerify = async (imageUrl: string, orgName: string) => {
    const callable = httpsCallable(functions, 'ocrDocument', { timeout: 120000 });
    const result = await callable({ imageUrl, orgName });
    return result.data;
};
