import { onCall, HttpsError, CallableRequest } from "firebase-functions/v2/https";
import { getFirestore, FieldValue } from "firebase-admin/firestore";
import { getStorage } from "firebase-admin/storage";
import { v4 as uuidv4 } from "uuid";
import { log, wrapHandler } from "../utils/helpers";
import { checkRateLimitByUid } from "../utils/rateLimit";
import { analyzeOrgDocument } from "../utils/orgDocumentOcr";
import { screenOrgDocument } from "../utils/orgDocumentScreening";
import { GEMINI_API_KEY } from "../utils/secretParams";
import { captureError } from "../utils/sentry";

interface SubmitApplicationPayload {
    orgName: string;
    applicantName: string;
    applicantEmail: string;
    applicantPhone: string;
    message: string;
    imageBase64: string; // Base64 인코딩된 이미지 문자열 (data:image/jpeg;base64, 부분 제외)
    imageMimeType: string; // 예: "image/jpeg", "application/pdf"
}

/**
 * submitOrgApplication
 * 기관 가입 신청서 및 비영리 증빙서류 업로드 (익명 로그인 대체용)
 * 미가입 사용자가 호출하므로 request.auth 검사를 생략하지만,
 * applicantEmail 기반으로 Rate Limit을 적용하여 스팸을 방지한다.
 *
 * 접수 단계 서류 심사(2026-08 추가): 업로드 직후 OCR 을 돌려 **명백히 부적합한 서류면 접수를 거부**한다
 * (판독 불가 / 명백한 영리 법인 서류 — 판정은 orgDocumentScreening.screenOrgDocument).
 * 애매한 건은 예전처럼 pending 으로 접수해 superAdmin 수동 검토로 넘긴다.
 * OCR 자체가 실패하면 **차단하지 않고 접수**한다(fail-open) — Gemini 장애가 정상 신청을 막으면 안 된다.
 * OCR 결과는 문서에 함께 저장해 autoApproveOrgApplication 트리거가 재사용하므로 Gemini 호출은 신청당 1회다.
 */
export const submitOrgApplication = onCall(
    {
        region: "asia-northeast3",
        memory: "512MiB",
        // OCR(Gemini) 왕복이 추가돼 여유를 둔다. AI 계열 상한(120s)은 cloud-functions 룰과 동일.
        timeoutSeconds: 120,
        // 로그인 전 공개 엔드포인트 — App Check 로 봇 차단 (디버그 토큰 등록 완료 2026-06-11)
        enforceAppCheck: true,
        secrets: [GEMINI_API_KEY],
    },
    wrapHandler("submitOrgApplication", async (request: CallableRequest<Partial<SubmitApplicationPayload>>) => {
        const payload = request.data;

        // 1. 필수 값 검증
        if (!payload.orgName || !payload.applicantName || !payload.applicantEmail || !payload.applicantPhone) {
            throw new HttpsError("invalid-argument", "필수 입력 항목이 누락되었습니다.");
        }
        if (!payload.imageBase64 || !payload.imageMimeType) {
            throw new HttpsError("invalid-argument", "증빙서류 이미지 데이터가 누락되었습니다.");
        }

        const email = payload.applicantEmail.trim().toLowerCase();

        // 2. Rate Limit 검사: 동일 이메일로 1시간에 3회 이상 신청 불가 (무단 반복 요청 방지)
        // checkRateLimitByUid는 원래 uid 기반이지만, 이메일을 uid처럼 활용하여 제한
        await checkRateLimitByUid("submitOrgApplication", email, 3, 3600);

        try {
            const db = getFirestore();
            const storage = getStorage();
            const bucket = storage.bucket(); // 프로젝트 기본 버킷 (ID 하드코딩 금지 — utils/serviceUrls.ts 주석 참고)

            // 3. 새 기관 문서 ID 생성 (사전 발급)
            const orgRef = db.collection("organizations").doc();
            const orgId = orgRef.id;

            // 4. Base64 이미지 디코딩 및 Storage 업로드
            let fileBuffer: Buffer;
            try {
                // data: URI prefix가 섞여 왔을 경우를 대비한 안전 제거 정규식
                const base64Data = payload.imageBase64.replace(/^data:([A-Za-z-+/]+);base64,/, '');
                fileBuffer = Buffer.from(base64Data, "base64");
            } catch (bufferErr) {
                log("ERROR", "submitOrgApplication", "이미지 디코딩 실패", { email, error: (bufferErr as Error).message });
                throw new HttpsError("invalid-argument", "잘못된 이미지 형식입니다.");
            }

            // 파일 용량 초과 검증 (5MB 제한)
            if (fileBuffer.byteLength > 5 * 1024 * 1024) {
                throw new HttpsError("out-of-range", "파일 크기는 5MB를 초과할 수 없습니다.");
            }

            const isPdf = payload.imageMimeType === "application/pdf";
            const ext = isPdf ? "pdf" : "jpg";
            const filePath = `organizations/${orgId}/uniqueNumberImage.${ext}`;
            const file = bucket.file(filePath);

            log("INFO", "submitOrgApplication", "Uploading image", { email, orgId, size: fileBuffer.byteLength });

            // Firebase Storage Read를 위한 임시 다운로드 토큰 생성 (Client SDK URL과 동일한 형식)
            const token = uuidv4();
            await file.save(fileBuffer, {
                metadata: {
                    contentType: payload.imageMimeType,
                    metadata: {
                        firebaseStorageDownloadTokens: token,
                    },
                },
            });

            // Firebase Storage Download URL 생성
            const bucketName = bucket.name;
            const uniqueNumberImageUrl = `https://firebasestorage.googleapis.com/v0/b/${bucketName}/o/${encodeURIComponent(filePath)}?alt=media&token=${token}`;

            // 5. 서류 1차 심사 (OCR) — 명백히 부적합하면 접수 거부.
            //    OCR 실패는 차단 사유가 아니다(fail-open): screening 은 pass 로 두고 그대로 접수한다.
            const orgName = payload.orgName.trim();
            let ocrDetail: Record<string, unknown> | null = null;
            let screening = { blocked: false, reason: null as string | null, message: "" };
            try {
                const base64ForOcr = fileBuffer.toString("base64");
                const ocr = await analyzeOrgDocument(base64ForOcr, payload.imageMimeType, orgName, GEMINI_API_KEY.value());
                ocrDetail = {
                    documentType: ocr.documentType,
                    uniqueNumber: ocr.uniqueNumber,
                    extractedName: ocr.extractedName,
                    nameMatch: ocr.nameMatch,
                    address: ocr.address,
                };
                screening = screenOrgDocument(ocr, orgName);
            } catch (ocrErr) {
                // Gemini 장애·타임아웃 등 — 정상 신청을 막지 않는다. 트리거가 나중에 다시 시도한다.
                captureError(ocrErr as Error, { context: "submitOrgApplication.ocr", orgId });
                log("WARNING", "submitOrgApplication", "OCR 실패 → 심사 생략하고 접수", {
                    orgId,
                    email,
                    error: (ocrErr as Error).message,
                });
            }

            // 6. Firestore 문서 생성
            const now = FieldValue.serverTimestamp();
            const baseDoc: Record<string, unknown> = {
                name: orgName,
                applicantName: payload.applicantName.trim(),
                applicantEmail: email,
                applicantPhone: payload.applicantPhone.trim(),
                applicantUid: "anonymous-app", // 익명 로그인 대체 플래그
                message: payload.message ? payload.message.trim() : "",
                aiVerified: false,
                uniqueNumberImageUrl,
                createdAt: now,
                updatedAt: now,
            };
            if (ocrDetail) {
                // 트리거(autoApproveOrgApplication)가 이 값을 재사용해 Gemini 를 다시 호출하지 않는다.
                baseDoc.aiVerifyDetail = ocrDetail;
                baseDoc.ocrSource = "submit";
                baseDoc.uniqueNumber = (ocrDetail.uniqueNumber as string) || "";
                baseDoc.address = (ocrDetail.address as string) || "";
            }

            if (screening.blocked) {
                // 접수 거부 — 기록은 남긴다(superAdmin 이 어떤 서류가 거부됐는지 확인·구제 가능).
                await orgRef.set({
                    ...baseDoc,
                    status: "rejected",
                    autoRejected: true,
                    rejectionReasonCode: screening.reason,
                    rejectionReasonDetail: screening.message,
                    rejectedAt: now,
                });
                log("INFO", "submitOrgApplication", "서류 심사 불합격 → 접수 거부", {
                    orgId,
                    email,
                    reason: screening.reason,
                });
                throw new HttpsError("failed-precondition", screening.message, { reason: screening.reason });
            }

            await orgRef.set({ ...baseDoc, status: "pending" });

            log("INFO", "submitOrgApplication", "신청 완료", { orgId, email });

            return {
                success: true,
                orgId,
                uniqueNumberImageUrl,
            };
        } catch (err: unknown) {
            // 의도적으로 던진 사용자 오류(파일 크기 초과, 서류 심사 불합격 등)는 그대로 전달한다.
            // 여기서 internal 로 덮으면 신청자가 "시스템 오류"만 보고 원인을 알 수 없다.
            if (err instanceof HttpsError) throw err;
            log("ERROR", "submitOrgApplication", "업로드 또는 저장 처리 중 시스템 오류", {
                email,
                error: (err as Error).message,
                stack: (err as Error).stack,
            });
            throw new HttpsError("internal", "신청을 처리하는 중에 시스템 오류가 발생했습니다.");
        }
    })
);
