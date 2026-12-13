/**
 * ocrDocument — 비영리 증빙 서류 OCR (Gemini API)
 */
import { onCall, HttpsError } from "firebase-functions/v2/https";
import { defineSecret } from "firebase-functions/params";
import { checkRateLimitByUid } from "../utils/rateLimit";
import { RATE_LIMITS, MAX_BASE64_SIZE } from "../utils/constants";
import { analyzeOrgDocument, downloadFileAsBase64 } from "../utils/orgDocumentOcr";

const geminiApiKey = defineSecret("GEMINI_API_KEY");

/** 함수 전체 하루 판독 상한 — superAdmin 의 수동 재분석만 쓰므로 정상 운영에서는 닿지 않는다. */
export const OCR_DOCUMENT_DAILY_MAX = 100;

/** 직접 판독(imageBase64)에서 받는 형식 — submitOrgApplication 의 ALLOWED_MIME_TYPES 와 같다. */
const OCR_MIME_TYPES = new Set(["image/jpeg", "image/png", "image/webp", "application/pdf"]);

/**
 * storagePath 다운로드 인가 검증.
 * Admin SDK 다운로드는 Storage 보안 규칙을 우회하므로, 함수에서 직접 재검증한다.
 * `organizations/{orgId}/**` 경로만 허용하고, storage.rules 의 read 규칙과 동일하게
 * superAdmin · 해당 기관 admin 만 접근을 허용한다.
 * (검증이 없으면 임의 인증 사용자가 타 기관 증빙서류를 OCR 로 읽어낼 수 있음 — IDOR)
 */
export function assertStoragePathAuthorized(
    storagePath: string,
    role: unknown,
    orgId: unknown,
): void {
    // 경로 탈출/절대경로 차단
    if (storagePath.includes("..") || storagePath.startsWith("/")) {
        throw new HttpsError("permission-denied", "허용되지 않은 파일 경로입니다.");
    }
    const match = storagePath.match(/^organizations\/([^/]+)\//);
    if (!match) {
        throw new HttpsError("permission-denied", "허용되지 않은 파일 경로입니다.");
    }
    const pathOrgId = match[1];

    // superAdmin: 플랫폼 승인 심사용 — 모든 기관 증빙 열람 허용
    if (role === "superAdmin") return;
    // 해당 기관 admin 만 (storage.rules 의 read 규칙과 같은 범위). 예전에는 역할을 보지 않아
    // 직원도 자기 기관 증빙을 OCR 로 읽어낼 수 있었다.
    // 신청자 본인 분기(applicantUid == uid)는 제거했다 — 실제 신청은 applicantUid 를 "anonymous-app" 으로
    // 저장하므로 한 번도 참이 된 적이 없고, 신청자는 imageBase64 로 직접 OCR 한다.
    if (role === "admin" && typeof orgId === "string" && orgId === pathOrgId) return;

    throw new HttpsError("permission-denied", "이 파일에 접근할 권한이 없습니다.");
}

export const ocrDocument = onCall(
    {
        region: "asia-northeast3",
        timeoutSeconds: 120,
        memory: "512MiB",
        enforceAppCheck: true,
        minInstances: 0, // 상시 워밍 512MiB 인스턴스가 Cloud Run 비용 1위였음(2026-06-27 제거). 재도입 금지.
        concurrency: 5,
        secrets: [geminiApiKey],
    },
    async (request) => {
        if (!request.auth) {
            throw new HttpsError("unauthenticated", "로그인이 필요합니다.");
        }

        const { storagePath, imageBase64, mimeType, orgName } = request.data ?? {};

        if (!storagePath && !imageBase64) {
            throw new HttpsError("invalid-argument", "storagePath 또는 imageBase64가 필요합니다.");
        }

        // imageBase64 직접 판독은 superAdmin 만. 이 경로는 로그인만 확인해서, 기관에 속하지 않은
        // 아무 구글 계정이나 계정당 분당 3회씩 Gemini 멀티모달 호출을 태울 수 있었다(2026-12-13 보안 점검).
        // 화면에서 이 함수를 부르는 곳은 superAdmin 신청 관리(storagePath)뿐이고, 신청자의 서류 판독은
        // submitOrgApplication 이 서버에서 한다.
        if (imageBase64 && request.auth.token.role !== "superAdmin") {
            throw new HttpsError("permission-denied", "이 기능을 사용할 권한이 없습니다.");
        }
        if (imageBase64 && (typeof imageBase64 !== "string" || (mimeType !== undefined && !OCR_MIME_TYPES.has(mimeType)))) {
            throw new HttpsError("invalid-argument", "JPG·PNG·WEBP 이미지 또는 PDF 만 판독할 수 있습니다.");
        }
        if (storagePath !== undefined && storagePath !== null && typeof storagePath !== "string") {
            throw new HttpsError("invalid-argument", "storagePath 형식이 올바르지 않습니다.");
        }

        // Rate Limiting: 사용자당 분당 3회 + 함수 전체 하루 상한(계정을 여러 개 써도 넘지 못하게)
        await checkRateLimitByUid("ocrDocument", request.auth.uid, RATE_LIMITS.ocrDocument.max, RATE_LIMITS.ocrDocument.windowSec);
        await checkRateLimitByUid("ocrDocumentDaily", "__global__", OCR_DOCUMENT_DAILY_MAX, 86400, { failClosed: true });

        // imageBase64 크기 제한 (~5MB 원본 = ~6.67MB base64)
        if (imageBase64 && imageBase64.length > MAX_BASE64_SIZE) {
            throw new HttpsError("invalid-argument", "이미지 크기가 너무 큽니다 (최대 5MB).");
        }

        try {
            let base64Data: string;
            let fileMimeType: string;

            if (imageBase64) {
                base64Data = imageBase64;
                fileMimeType = mimeType || "image/jpeg";
            } else {
                // Admin SDK 다운로드는 Storage 규칙을 우회하므로 경로 인가를 먼저 검증한다.
                assertStoragePathAuthorized(
                    storagePath,
                    request.auth.token.role,
                    request.auth.token.orgId,
                );
                const downloaded = await downloadFileAsBase64(storagePath);
                base64Data = downloaded.base64;
                fileMimeType = downloaded.mimeType;
            }

            const result = await analyzeOrgDocument(base64Data, fileMimeType, orgName, geminiApiKey.value());

            return result;
        } catch (error: unknown) {
            console.error("OCR 오류:", (error as Error).message);
            throw new HttpsError("internal", "서류 인식에 실패했습니다.");
        }
    }
);
