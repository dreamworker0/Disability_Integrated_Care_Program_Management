import { onCall, HttpsError, CallableRequest } from "firebase-functions/v2/https";
import { getFirestore, FieldValue } from "firebase-admin/firestore";
import { getStorage } from "firebase-admin/storage";
import { v4 as uuidv4 } from "uuid";
import { log, wrapHandler } from "../utils/helpers";
import { checkRateLimitByIp, checkRateLimitByUid, clientIpOf } from "../utils/rateLimit";
import { analyzeOrgDocument, type OcrResult } from "../utils/orgDocumentOcr";
import { evaluateOrgDocument, OCR_SKIPPED_DAILY_CAP } from "../utils/orgDocumentPolicy";
import { GEMINI_API_KEY } from "../utils/secretParams";

/**
 * 접수 전 OCR 총량 캡 — 로그인 없이 호출되는 공개 엔드포인트에서 Gemini 를 부르게 되므로,
 * 이메일별 제한(3회/시간)만으로는 이메일을 바꿔가며 비용을 태우는 남용을 막지 못한다.
 * 실제 신규 신청은 하루 한 자릿수라 300 은 정상 운영에 닿지 않는 상한이다.
 */
const OCR_DAILY_GLOBAL_MAX = 300;

/**
 * 받는 증빙 파일 형식. 신청 화면(OrgApplicationPage)은 JPEG·PNG·PDF 를 받고 이미지는 JPEG 로
 * 압축해 보낸다. 그 밖의 MIME 은 Gemini 로 보낼 이유도, Storage 에 둘 이유도 없다.
 */
const ALLOWED_MIME_TYPES = new Set(["image/jpeg", "image/png", "image/webp", "application/pdf"]);

/** 같은 IP 의 시간당 신청 상한 — 이메일을 바꿔가며 OCR 비용을 태우는 반복을 IP 단위로도 막는다. */
const IP_HOURLY_MAX = 10;

/**
 * 신청자 휴대폰 번호 — 승인되면 초대 코드가 이 번호로 카카오 알림톡으로 간다(sendApprovalSideEffects·
 * sendManualApprovalAlimtalk). 사무실 유선 번호는 알림톡을 받지 못하므로 휴대폰 번호만 받는다.
 * 하이픈·공백은 무시하고 숫자만 본다. 신청 화면(useOrgApplication 의 isMobilePhoneNumber)과 같은 규칙.
 */
const MOBILE_PHONE_RE = /^(010\d{8}|01[16789]\d{7,8})$/; // 010 은 11자리뿐, 011·016~019 는 10~11자리

/** 입력 길이 상한 — 신청 화면(OrgApplicationPage)의 maxLength 와 같다. */
export const ORG_NAME_MAX = 100;
export const APPLICANT_NAME_MAX = 50;
export const MESSAGE_MAX = 500;
const EMAIL_MAX = 254;
/** 이메일 주소 한 개. 쉼표·공백·'/' 등은 받지 않는다. */
const EMAIL_RE = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}$/;
/** 기관명·이름에 넣을 수 없는 문자 — 줄바꿈 등 제어문자와 꺾쇠(< >). */
// eslint-disable-next-line no-control-regex
const NAME_FORBIDDEN_RE = /[\u0000-\u001f\u007f<>]/;

interface SubmitApplicationPayload {
    orgName: string;
    applicantName: string;
    applicantEmail: string;
    applicantPhone: string;
    message: string;
    imageBase64: string; // Base64 인코딩된 이미지 문자열 (data:image/jpeg;base64, 부분 제외)
    imageMimeType: string; // 예: "image/jpeg", "application/pdf"
}

interface ScreeningOutcome {
    verdict: "pass" | "review" | "block";
    reasonCode: string;
    message: string;
    /** OCR 을 실제로 수행했을 때만 존재. 실패 시 undefined → 문서에 검증 상세를 남기지 않는다. */
    ocr?: OcrResult;
}

/**
 * 접수 전 서류 판별. OCR → 정책 판정까지 수행하고, **어떤 실패도 신청을 막지 않는다**.
 *
 * OCR 실패(쿼터 소진·타임아웃·키 미설정)를 차단으로 취급하면 우리 쪽 장애가 곧 신규 기관 유입
 * 전면 중단이 된다. 그런 경우는 "판정 못 함"이 아니라 "판정 안 함"으로 보고 종전처럼 접수한 뒤
 * autoApproveOrgApplication 이 다시 OCR 을 시도하게 둔다(문서에 aiVerifyDetail 을 남기지 않으면 재분석한다).
 */
async function screenDocument(
    base64Data: string,
    mimeType: string,
    orgName: string,
    email: string,
): Promise<ScreeningOutcome> {
    const passthrough = (reasonCode: string): ScreeningOutcome => ({
        verdict: "review",
        reasonCode,
        message: "",
    });

    try {
        // 총량 캡 초과는 차단이 아니라 통과 — 비용 방어가 정상 신청을 삼키면 안 된다.
        // (초과 시 checkRateLimitByUid 가 HttpsError 를 던지므로 여기서 삼킨다)
        try {
            await checkRateLimitByUid("submitOrgApplicationOcr", "__global__", OCR_DAILY_GLOBAL_MAX, 86400);
        } catch {
            log("WARNING", "submitOrgApplication", "OCR 일일 총량 캡 초과 → 사전 판별 생략하고 접수", { email });
            return passthrough("ocr_capped");
        }

        const ocr = await analyzeOrgDocument(base64Data, mimeType, orgName, GEMINI_API_KEY.value());
        const policy = evaluateOrgDocument(ocr, orgName);
        return {
            verdict: policy.verdict,
            reasonCode: policy.reasonCode,
            message: policy.message,
            ocr,
        };
    } catch (err) {
        log("WARNING", "submitOrgApplication", "사전 서류 판별 실패 → 차단하지 않고 접수", {
            email,
            error: (err as Error).message,
        });
        return passthrough("ocr_unavailable");
    }
}

/**
 * submitOrgApplication
 * 기관 가입 신청서 및 비영리 증빙서류 업로드 (익명 로그인 대체용)
 * 미가입 사용자가 호출하므로 request.auth 검사를 생략하지만,
 * applicantEmail 기반으로 Rate Limit을 적용하여 스팸을 방지한다.
 *
 * 접수 전 서류 검증(2026-08-13): Storage 업로드·Firestore 생성 **이전에** OCR 로 서류를 판별해,
 * 명백한 부적격(다른 서류·영리 사업자)과 판독 불가는 접수 자체를 거부하고 신청자에게 사유를 돌려준다.
 * 그 전에는 무엇이 올라오든 pending 문서가 생겨 superAdmin 이 전부 손으로 걸러야 했다.
 * 애매한 건은 종전대로 접수 → 수동 검토이며, **OCR 자체가 실패하면(키 없음·타임아웃·쿼터) 차단하지 않는다** —
 * 신청자 잘못이 아닌 사유로 신규 기관 유입을 막으면 안 된다. 판정 규칙은 utils/orgDocumentPolicy.ts.
 * 여기서 얻은 OCR 결과는 문서에 함께 저장해 autoApproveOrgApplication 이 재분석 없이 재사용한다(중복 비용 방지).
 */
export const submitOrgApplication = onCall(
    {
        region: "asia-northeast3",
        memory: "512MiB",
        // OCR(Gemini) 왕복이 요청 안으로 들어왔다 — ocrDocument 와 동일한 120s.
        timeoutSeconds: 120,
        // 로그인 전 공개 엔드포인트 — App Check 로 봇 차단 (디버그 토큰 등록 완료 2026-06-11)
        enforceAppCheck: true,
        secrets: [GEMINI_API_KEY],
    },
    wrapHandler("submitOrgApplication", async (request: CallableRequest<Partial<SubmitApplicationPayload>>) => {
        // 1. 필수 값·형식 검증 — 무엇보다 먼저. 형식이 틀린 요청(빈 본문, 숫자 이메일 등)이 아래에서
        //    TypeError 로 터지면 wrapHandler 가 시스템 오류로 보고 Discord·Sentry 경보를 낸다.
        //    로그인 없이 부를 수 있는 함수라 그 경보를 반복해 진짜 경보를 묻을 수 있었다(2026-12-13 보안 점검).
        const payload = (request.data && typeof request.data === "object" ? request.data : {}) as Partial<SubmitApplicationPayload>;
        const isText = (v: unknown): v is string => typeof v === "string" && v.trim().length > 0;
        if (!isText(payload.orgName) || !isText(payload.applicantName) || !isText(payload.applicantEmail) || !isText(payload.applicantPhone)) {
            throw new HttpsError("invalid-argument", "필수 입력 항목이 누락되었습니다.");
        }
        if (payload.message !== undefined && payload.message !== null && typeof payload.message !== "string") {
            throw new HttpsError("invalid-argument", "추가 문의 사항 형식이 올바르지 않습니다.");
        }
        // 기관명·이름은 승인 알림톡·메일 본문에 그대로 들어간다 — 길이를 묶고 줄바꿈·꺾쇠를 받지 않는다.
        // (긴 문장이나 줄바꿈으로 공식 채널의 메시지 내용을 바꿔 쓰는 것을 막는다)
        if (payload.orgName.trim().length > ORG_NAME_MAX || NAME_FORBIDDEN_RE.test(payload.orgName)) {
            throw new HttpsError("invalid-argument", `기관명은 ${ORG_NAME_MAX}자 이내로, 줄바꿈이나 < > 기호 없이 입력해주세요.`);
        }
        if (payload.applicantName.trim().length > APPLICANT_NAME_MAX || NAME_FORBIDDEN_RE.test(payload.applicantName)) {
            throw new HttpsError("invalid-argument", `신청자 이름은 ${APPLICANT_NAME_MAX}자 이내로, 줄바꿈이나 < > 기호 없이 입력해주세요.`);
        }
        if ((payload.message ?? "").trim().length > MESSAGE_MAX) {
            throw new HttpsError("invalid-argument", `추가 문의 사항은 ${MESSAGE_MAX}자 이내로 입력해주세요.`);
        }
        // 이메일은 주소 하나만 — 승인 메일이 이 주소로 간다. 쉼표로 여러 주소를 넣거나
        // 아무 문자나 넣지 못하게 한다(이 값은 횟수 제한의 열쇠로도 쓰여 '/' 같은 문자가 들어가면 안 된다).
        if (payload.applicantEmail.trim().length > EMAIL_MAX || !EMAIL_RE.test(payload.applicantEmail.trim())) {
            throw new HttpsError("invalid-argument", "올바른 이메일 주소 하나를 입력해주세요.");
        }
        if (typeof payload.applicantPhone !== "string" || !MOBILE_PHONE_RE.test(payload.applicantPhone.replace(/[\s-]/g, ""))) {
            throw new HttpsError("invalid-argument", "카카오톡을 받을 수 있는 휴대폰 번호를 입력해주세요.");
        }
        if (!isText(payload.imageBase64) || !payload.imageMimeType) {
            throw new HttpsError("invalid-argument", "증빙서류 이미지 데이터가 누락되었습니다.");
        }
        if (typeof payload.imageMimeType !== "string" || !ALLOWED_MIME_TYPES.has(payload.imageMimeType)) {
            throw new HttpsError("invalid-argument", "증빙서류는 JPG·PNG·WEBP 이미지 또는 PDF 파일만 올릴 수 있습니다.");
        }

        const email = payload.applicantEmail.trim().toLowerCase();

        // IP 기준 상한 — 이메일 상한만으로는 이메일을 바꿔가며 반복할 수 있다. IP 를 모르면 건너뛴다(clientIpOf 주석).
        const ip = clientIpOf(request.rawRequest);
        if (ip && await checkRateLimitByIp("submitOrgApplication", ip, IP_HOURLY_MAX, 3600)) {
            throw new HttpsError("resource-exhausted", "요청이 너무 많습니다. 1시간 후 다시 시도해주세요.");
        }

        // 2. Rate Limit 검사: 동일 이메일 기준 시간당 6회 (무단 반복 요청 방지)
        // checkRateLimitByUid는 원래 uid 기반이지만, 이메일을 uid처럼 활용하여 제한.
        // 3회였던 것을 6회로 올렸다(2026-08-13) — 접수 전 서류 판별이 생기면서 "다시 촬영해 올리기"가
        // 정상 플로우의 일부가 됐고, 차단당한 시도도 이 카운터를 소모하기 때문이다.
        // 흐릿한 사진 두 번이면 남은 기회가 한 번뿐인 상황을 피한다.
        await checkRateLimitByUid("submitOrgApplication", email, 6, 3600);

        // 3. Base64 이미지 디코딩 + 용량 검증
        //    업로드·문서 생성보다 먼저 끝낸다 — 아래 서류 판별에서 차단되면 아무 흔적도 남기지 않기 위해.
        let fileBuffer: Buffer;
        let base64Data: string;
        try {
            // data: URI prefix가 섞여 왔을 경우를 대비한 안전 제거 정규식
            base64Data = payload.imageBase64.replace(/^data:([A-Za-z-+/]+);base64,/, '');
            fileBuffer = Buffer.from(base64Data, "base64");
        } catch (bufferErr) {
            log("ERROR", "submitOrgApplication", "이미지 디코딩 실패", { email, error: (bufferErr as Error).message });
            throw new HttpsError("invalid-argument", "잘못된 이미지 형식입니다.");
        }

        // 파일 용량 초과 검증 (5MB 제한)
        if (fileBuffer.byteLength > 5 * 1024 * 1024) {
            throw new HttpsError("out-of-range", "파일 크기는 5MB를 초과할 수 없습니다.");
        }

        // 4. 접수 전 서류 판별 — 명백한 부적격/판독 불가는 여기서 접수를 거부한다.
        const screening = await screenDocument(base64Data, payload.imageMimeType, payload.orgName.trim(), email);
        if (screening.verdict === "block") {
            log("INFO", "submitOrgApplication", "증빙서류 부적격 → 접수 거부", {
                email,
                reasonCode: screening.reasonCode,
                documentCategory: screening.ocr?.documentCategory ?? null,
                entityType: screening.ocr?.entityType ?? null,
            });
            throw new HttpsError("failed-precondition", screening.message);
        }

        try {
            const db = getFirestore();
            const storage = getStorage();
            const bucket = storage.bucket(); // 프로젝트 기본 버킷 (ID 하드코딩 금지 — utils/serviceUrls.ts 주석 참고)

            // 5. 새 기관 문서 ID 생성 (사전 발급)
            const orgRef = db.collection("organizations").doc();
            const orgId = orgRef.id;

            const isPdf = payload.imageMimeType === "application/pdf";
            const ext = isPdf ? "pdf" : "jpg";
            const filePath = `organizations/${orgId}/uniqueNumberImage.${ext}`;
            const file = bucket.file(filePath);

            log("INFO", "submitOrgApplication", "Uploading image", { email, orgId, size: fileBuffer.byteLength });

            // 다운로드 토큰은 계속 붙인다 — superAdmin 화면이 클라이언트 getDownloadURL 로 열람 URL 을
            // 받는데, 토큰 메타데이터가 없는 객체는 getDownloadURL 이 실패한다. 토큰 URL 자체는 저장하지
            // 않으므로 getDownloadURL 을 호출할 수 있는 사람(Storage 규칙상 superAdmin·해당 기관 admin)만 얻는다.
            await file.save(fileBuffer, {
                metadata: {
                    contentType: payload.imageMimeType,
                    metadata: {
                        firebaseStorageDownloadTokens: uuidv4(),
                    },
                },
            });

            // 6. Firestore 문서 생성
            //    OCR 을 이미 돌렸으면 그 결과를 함께 저장한다 → autoApproveOrgApplication 이 재분석 없이 재사용.
            const now = FieldValue.serverTimestamp();
            const ocr = screening.ocr;
            await orgRef.set({
                name: payload.orgName.trim(),
                applicantName: payload.applicantName.trim(),
                applicantEmail: email,
                applicantPhone: payload.applicantPhone.trim(),
                applicantUid: "anonymous-app", // 익명 로그인 대체 플래그
                message: payload.message ? payload.message.trim() : "",
                status: "pending",
                aiVerified: ocr ? ocr.aiVerified : false,
                // 토큰 URL 이 아니라 객체 경로만 저장한다 — 기관 문서는 직원도 읽으므로 토큰 URL 을 두면
                // Storage 규칙과 무관하게 파일이 열렸다. 열람은 getDownloadURL(규칙 적용)로 한다.
                uniqueNumberImagePath: filePath,
                ...(ocr
                    ? {
                        uniqueNumber: ocr.uniqueNumber || "",
                        address: ocr.address || "",
                        aiVerifyDetail: {
                            documentType: ocr.documentType,
                            documentCategory: ocr.documentCategory,
                            entityType: ocr.entityType,
                            legible: ocr.legible,
                            uniqueNumber: ocr.uniqueNumber,
                            extractedName: ocr.extractedName,
                            nameMatch: ocr.nameMatch,
                            address: ocr.address,
                        },
                    }
                    : {}),
                // 캡 초과로 OCR 을 건너뛰었으면 트리거도 OCR 하지 않게 표시한다(OCR_SKIPPED_DAILY_CAP 주석).
                ...(screening.reasonCode === "ocr_capped" ? { ocrSkippedReason: OCR_SKIPPED_DAILY_CAP } : {}),
                createdAt: now,
                updatedAt: now,
            });

            log("INFO", "submitOrgApplication", "신청 완료", {
                orgId,
                email,
                screening: screening.reasonCode,
            });

            return {
                success: true,
                orgId,
            };
        } catch (err: unknown) {
            // 의도적으로 던진 클라이언트 에러(용량 초과·서류 부적격 등)는 사유를 잃지 않도록 그대로 전파한다.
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
