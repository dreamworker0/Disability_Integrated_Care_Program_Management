/**
 * autoApproveOrgApplication — 신규 기관 신청 자동 승인 (OCR 기반, 엄격 기준)
 *
 * submitOrgApplication 이 status:"pending" 문서를 생성하면 이 트리거가 증빙서류 판정 결과를 보고
 * **엄격한 조건을 모두 만족할 때만** 자동 승인한다. 하나라도 불충족이면 status:"pending" 을 유지해
 * superAdmin 이 신청 관리 화면에서 수동 검토한다 (자동 거절은 하지 않는다 — fail-safe).
 *
 * 자동 승인 조건 (AND):
 *   1. 서류상 기관명 = 신청 기관명 (nameMatch)
 *   2. 고유번호(사업자/고유)가 형식·국세청 검증번호까지 맞음 — 못 읽었거나 틀리면 수동 검토
 *      (2026-12-13 보안 점검: 예전엔 "고유번호증이면 번호 없어도 통과"였고, 위조 이미지 한 장으로
 *      승인돼 알림톡·메일이 아무 번호·주소로 나갈 수 있었다)
 *   3. 비영리 문서로 판별됨 (고유번호증 또는 비영리 키워드/사업자번호 점수)
 *   4. 중복 신청 아님 — 고유번호 기준, 번호가 없으면 기관명 기준
 *   5. 하루 자동 승인 상한(AUTO_APPROVE_DAILY_MAX) 이내 — 넘으면 수동 검토
 *      (실제 신규 신청은 하루 한 자릿수. 위조가 판정을 뚫어도 하루 피해를 이 숫자로 묶는다)
 * 1~3 의 판정은 utils/orgDocumentPolicy 의 evaluateOrgDocument 하나로 통일돼 있다 —
 * 접수 차단(submitOrgApplication)과 자동 승인이 서로 다른 기준으로 갈라지지 않게 하기 위해서다.
 *
 * ⚠️ OCR 은 2026-08-13 부터 submitOrgApplication 이 접수 전에 이미 수행하고 결과를 문서의
 *    aiVerifyDetail 에 남긴다. 그 값이 있으면 여기서 **다시 OCR 하지 않는다**(같은 이미지에 Gemini 두 번 = 비용 2배).
 *    aiVerifyDetail 이 없는 문서(OCR 장애로 접수된 건, 과거 문서, 다른 경로로 생성된 문서)만 직접 분석한다.
 *    단, 접수 단계가 **일일 OCR 총량 캡**에 걸려 건너뛴 건(ocrSkippedReason: "daily_cap")은 분석하지 않고
 *    수동 심사로 넘긴다 — 여기서 대신 돌리면 캡이 비용 방어가 되지 못한다(2026-11 외부 평가 P1).
 *
 * ⚠️ 멱등성·경합: onDocumentCreated 는 at-least-once 이므로 같은 생성 이벤트가 두 번 전달될 수 있고,
 *    OCR 중 superAdmin 이 수동 승인할 수도 있다. 이벤트 스냅샷만 믿고 승인하면 초대코드가 덮어써지고
 *    비멱등 알림톡이 중복 발송된다. 따라서 승인 확정은 **트랜잭션 안에서 라이브 문서를 재확인**하고
 *    (status 가 여전히 pending 일 때만) 확정하며, 중복 고유번호 검사도 같은 트랜잭션에서 수행해
 *    동시 신청 경합까지 직렬화한다. 비멱등 발송은 트랜잭션이 실제로 승인을 성사시킨 실행에서만 1회 한다.
 *    (cloud-functions 룰 §3.4 — 경합 가능한 쓰기는 runTransaction 안에서 재조회 후 검증)
 *
 * ⚠️ 자동 승인은 2026-06 대규모 리팩터에서 제거됐던 기능을, 엄격 기준(이름 불일치 시 승인 안 함)으로
 *    2026-07-22 재도입한 것이다. 예전 코드처럼 nameMatch 조건을 완화하지 말 것.
 */
import { onDocumentCreated } from "firebase-functions/v2/firestore";
import { getFirestore, FieldValue, type Firestore } from "firebase-admin/firestore";
import { analyzeOrgDocument, downloadFileAsBase64, isOrgNameMatch, type OcrResult } from "../utils/orgDocumentOcr";
import { evaluateOrgDocument, OCR_SKIPPED_DAILY_CAP } from "../utils/orgDocumentPolicy";
import { sendApprovalSideEffects } from "../utils/sendApprovalSideEffects";
import { GEMINI_API_KEY, GMAIL_APP_PASSWORD, ALIMTALK_PROXY_TOKEN } from "../utils/secretParams";
import { captureError } from "../utils/sentry";
import { certificatePathOf } from "../utils/certificatePath";
import { allocateInviteCode, generateInviteCodeCandidate, inviteCodeFields } from "../utils/inviteCode";
import { checkRateLimitByUid } from "../utils/rateLimit";

/**
 * 저장된 aiVerifyDetail(submitOrgApplication 이 접수 시 기록) → OcrResult 복원.
 * 필드가 빠져 있으면 판정이 관대해지는 쪽이 아니라 보수적인 쪽(불명/판독 여부는 실제 값으로 추론)으로 채운다.
 */
function ocrFromDetail(detail: Record<string, unknown>, orgName: string): OcrResult {
    const str = (v: unknown) => (typeof v === "string" && v.trim() ? v : null);
    const documentType = str(detail.documentType);
    const uniqueNumber = str(detail.uniqueNumber);
    const extractedName = str(detail.extractedName);

    // nameMatch 는 저장된 값과 무관하게 analyzeOrgDocument 와 **같은 함수**(isOrgNameMatch)로 다시 판정한다.
    // 저장된 false 는 그대로 존중하고(접수 단계가 이미 불일치로 봤다), 저장된 true 도 현재 규칙을
    // 통과해야 인정한다 — 규칙이 엄격해지기 전에 기록된 값이 느슨한 부분일치를 들여오지 않게 한다.
    const nameMatch = detail.nameMatch !== false
        && !!extractedName
        && !!orgName.trim()
        && isOrgNameMatch(orgName, extractedName);

    const category = str(detail.documentCategory);
    const entity = detail.entityType;

    return {
        documentType,
        uniqueNumber,
        extractedName,
        nameMatch,
        address: str(detail.address),
        aiVerified: nameMatch && !!uniqueNumber,
        raw: "",
        documentCategory: (category as OcrResult["documentCategory"]) ?? null,
        entityType: entity === "비영리" || entity === "영리" ? entity : "불명",
        // legible 미저장(구버전 문서) → 무언가 읽어낸 흔적이 있으면 판독된 것으로 본다.
        legible: detail.legible === false
            ? false
            : detail.legible === true || !!(documentType || uniqueNumber || extractedName),
    };
}

/** 자동 승인 본체가 쓰는 외부 의존성 — 테스트에서 주입한다. */
export interface AutoApproveDeps {
    db: Firestore;
    /** Storage 객체 경로 → base64 */
    downloadFile: (storagePath: string) => Promise<{ base64: string; mimeType: string }>;
    /** OCR(Gemini) 분석 */
    analyze: (base64: string, mimeType: string, orgName: string) => Promise<OcrResult>;
    /** 승인 확정 후 비멱등 부수효과(알림톡/이메일/관리자 상태전환) */
    sendSideEffects: (
        orgId: string,
        org: Record<string, unknown>,
        inviteCode: string,
        source: string,
    ) => Promise<void>;
    reportError: (err: Error, context: Record<string, unknown>) => void;
    /** 초대코드 후보 생성기(CSPRNG). 중복 확인은 트랜잭션 안의 allocateInviteCode 가 한다. */
    generateInviteCode: () => string;
    /**
     * 하루 자동 승인 상한을 1건 소모한다. 남아 있으면 true, 다 썼거나 확인에 실패하면 false.
     * 확인 실패를 통과로 보지 않는다 — 상한이 위조 승인의 마지막 방어선이고, 놓쳐도 수동 검토일 뿐이다.
     */
    consumeAutoApproveQuota: () => Promise<boolean>;
}

/** 하루(24시간 창) 자동 승인 상한. 넘는 건은 pending 으로 남아 superAdmin 이 검토한다. */
export const AUTO_APPROVE_DAILY_MAX = 5;

async function consumeAutoApproveQuotaDefault(): Promise<boolean> {
    try {
        await checkRateLimitByUid("autoApproveOrg", "__global__", AUTO_APPROVE_DAILY_MAX, 86400, { failClosed: true });
        return true;
    } catch {
        return false;
    }
}

function defaultDeps(): AutoApproveDeps {
    return {
        consumeAutoApproveQuota: consumeAutoApproveQuotaDefault,
        db: getFirestore(),
        downloadFile: downloadFileAsBase64,
        analyze: (base64, mimeType, orgName) =>
            analyzeOrgDocument(base64, mimeType, orgName, GEMINI_API_KEY.value()),
        sendSideEffects: sendApprovalSideEffects,
        reportError: captureError,
        generateInviteCode: generateInviteCodeCandidate,
    };
}

/**
 * 자동 승인 본체 — 트리거 래퍼와 분리해 테스트에서 직접 호출한다. 동작은 분리 전 인라인 본문과 동일하다.
 *
 * @param orgId 신청 문서 ID
 * @param after 생성 이벤트의 문서 데이터
 * @param imageLocation 증빙 이미지의 Storage 객체 경로. 없으면 undefined.
 *        트리거가 certificatePathOf(경로 필드 우선, 과거 문서는 URL 에서 추출)로 구해 넘긴다.
 */
export async function processOrgApplication(
    orgId: string,
    after: Record<string, unknown>,
    imageLocation: string | undefined,
    deps: AutoApproveDeps,
): Promise<void> {
    // (블록은 분리 전 트리거 본문의 들여쓰기를 유지해 diff 를 줄이려는 것 — 의미 없음)
    {
        // 신규 pending 신청만 대상. 이미 결정났으면(승인/거절/탈퇴) 무시.
        // (aiVerified===true 조기 종료는 제거했다 — 접수 단계 OCR 이 이 값을 미리 채우므로,
        //  그 조건을 남겨두면 정상 검증된 신청이 오히려 자동 승인에서 빠진다.)
        if (after.status !== "pending") return;

        const prefilled = after.aiVerifyDetail;
        const hasPrefilled = !!prefilled && typeof prefilled === "object";

        // 접수 단계가 일일 OCR 총량 캡에 걸려 분석을 건너뛴 건 — 여기서 OCR 을 대신 돌리면 캡이 무의미해진다.
        // pending 유지, superAdmin 수동 검토(필요하면 신청 관리 화면의 'AI 재분석').
        if (!hasPrefilled && after.ocrSkippedReason === OCR_SKIPPED_DAILY_CAP) {
            console.log(`[AutoApprove] 접수 단계 OCR 일일 캡 초과 건 → OCR 생략, pending 유지: ${orgId}`);
            return;
        }

        const imagePath = imageLocation;
        if (!imagePath && !hasPrefilled) {
            // 증빙 없음 → 자동 판별 불가. pending 유지, superAdmin 수동 검토.
            console.log(`[AutoApprove] 증빙서류 없음 → pending 유지: ${orgId}`);
            return;
        }

        const orgName = (after.name as string) || "";
        const { db } = deps;

        try {
            // 값싼 라이브 사전 확인 — 재전달/수동 승인이 이미 처리한 건이면 OCR 비용 없이 조기 종료.
            // (권위 있는 멱등성 보장은 아래 트랜잭션이 담당)
            const pre = await db.doc(`organizations/${orgId}`).get();
            const preData = pre.data();
            if (!preData || preData.status !== "pending") {
                console.log(`[AutoApprove] 이미 처리됨/대상 아님 → 스킵: ${orgId}`);
                return;
            }

            // 접수 단계에서 이미 분석했으면 재사용, 아니면(=OCR 장애로 접수됐거나 과거 문서) 직접 분석.
            let ocr: OcrResult;
            if (hasPrefilled) {
                ocr = ocrFromDetail(prefilled as Record<string, unknown>, orgName);
                console.log(`[AutoApprove] 접수 단계 OCR 결과 재사용: ${orgId}`);
            } else {
                const { base64, mimeType } = await deps.downloadFile(imagePath as string);
                ocr = await deps.analyze(base64, mimeType, orgName);
            }

            // OCR 결과는 승인 여부와 무관하게 항상 기록 → 수동 검토 보조 + 재분석 결과 제공.
            const detailUpdate: Record<string, unknown> = {
                aiVerified: ocr.aiVerified,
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
                uniqueNumber: ocr.uniqueNumber || "",
                address: ocr.address || "",
            };

            // 엄격 기준: 비영리 + nameMatch + 고유번호 (evaluateOrgDocument 의 "pass").
            // 하나라도 불충족이면 pending 유지 — 자동 거절은 하지 않는다.
            const policy = evaluateOrgDocument(ocr, orgName);
            const nonProfit = policy.nonProfit;
            let wantApprove = policy.verdict === "pass";
            if (wantApprove && !(await deps.consumeAutoApproveQuota())) {
                console.log(`[AutoApprove] 하루 자동 승인 상한(${AUTO_APPROVE_DAILY_MAX}건) 초과 → pending 유지: ${orgName} (${orgId})`);
                wantApprove = false;
            }

            // 승인 확정은 트랜잭션으로: 라이브 상태 재확인(멱등성) + 중복 고유번호 재확인(경합 직렬화) + 문서 쓰기.
            // 트랜잭션 콜백은 재시도될 수 있으므로 내부에서는 순수 Firestore read/write 만 수행한다(외부 I/O 금지).
            const outcome = await db.runTransaction(async (tx) => {
                const ref = db.doc(`organizations/${orgId}`);
                const cur = await tx.get(ref);
                if (!cur.exists) return { approved: false as const };
                // 재전달/수동 승인이 이미 상태를 바꿨으면 중단 (비멱등 발송·초대코드 덮어쓰기 방지)
                if (cur.data()?.status !== "pending") return { approved: false as const };

                if (!wantApprove) {
                    tx.update(ref, detailUpdate); // pending 유지 + 검증 상세 기록
                    return { approved: false as const };
                }

                // 중복 재확인 — 트랜잭션 내 쿼리로 동시 신청 경합까지 직렬화한다.
                // 열쇠는 고유번호가 1순위지만, 번호를 못 읽은 건도 자동 승인 대상이 되므로
                // (고유번호증 + 기관명 일치) 그때는 기관명으로 대신 막는다. 중복 방지 장치 없이
                // 자동 승인이 나가면 같은 기관이 두 번 개설돼 데이터가 갈라진다.
                const dupQuery = ocr.uniqueNumber
                    ? db.collection("organizations")
                        .where("uniqueNumber", "==", ocr.uniqueNumber)
                        .where("status", "in", ["pending", "approved"])
                    : db.collection("organizations")
                        .where("name", "==", orgName)
                        .where("status", "in", ["pending", "approved"]);
                const dupSnap = await tx.get(dupQuery);
                if (dupSnap.docs.some((d) => d.id !== orgId)) {
                    tx.update(ref, detailUpdate); // 중복이면 승인 보류, pending 유지
                    return { approved: false as const, duplicate: true };
                }

                // 초대코드는 CSPRNG + 트랜잭션 내 중복 확인으로 확보한다. 예전에는
                // Math.random() 으로 만들고 중복 검사도 없었다 — 예측 가능한 코드는 그 기관의
                // 이용자 민감정보 전체를 열고, 중복 코드는 직원을 남의 기관으로 보낸다
                // (utils/inviteCode.ts 주석). 아래 tx.update 보다 앞이라 "쓰기 전 읽기" 제약도 지킨다.
                const inviteCode = await allocateInviteCode(
                    tx, db.collection("organizations"), orgId, deps.generateInviteCode,
                );
                tx.update(ref, {
                    ...detailUpdate,
                    status: "approved",
                    approvedAt: FieldValue.serverTimestamp(),
                    // 코드와 발급 시각은 항상 함께 쓴다(inviteCodeFields 주석)
                    ...inviteCodeFields(inviteCode),
                });
                return { approved: true as const, inviteCode };
            });

            if (outcome.approved) {
                console.log(`[AutoApprove] 자동 승인 확정: ${orgName} (${orgId}), 초대코드: ${outcome.inviteCode}`);
                // 비멱등 발송(알림톡/이메일)은 승인을 실제로 성사시킨 이 실행에서만 1회 수행.
                await deps.sendSideEffects(orgId, after, outcome.inviteCode, "AutoApprove");
            } else {
                console.log(
                    `[AutoApprove] 자동 승인 미충족/보류 → pending 유지: ${orgName} (${orgId}) ` +
                    `nameMatch=${ocr.nameMatch}, uniqueNumber=${!!ocr.uniqueNumber}, nonProfit=${nonProfit}, ` +
                    `verdict=${policy.verdict}/${policy.reasonCode}` +
                    ("duplicate" in outcome && outcome.duplicate ? ", duplicate=true" : ""),
                );
            }
        } catch (err) {
            // OCR/발송 실패는 신청을 막지 않는다 — pending 유지, superAdmin 수동 검토로 진행.
            deps.reportError(err as Error, { context: "autoApproveOrgApplication", orgId });
            console.error(`[AutoApprove] 처리 실패 → pending 유지: ${orgId}: ${(err as Error).message}`);
        }
    }
}

export const autoApproveOrgApplication = onDocumentCreated(
    {
        document: "organizations/{orgId}",
        region: "asia-northeast3",
        memory: "512MiB",
        timeoutSeconds: 120,
        // minInstances 미지정 = 0 유지 (상시 워밍 512MiB 재도입 금지 — do-not-reintroduce R4)
        secrets: [GEMINI_API_KEY, GMAIL_APP_PASSWORD, ALIMTALK_PROXY_TOKEN],
    },
    async (event) => {
        const after = event.data?.data();
        if (!after) return;
        // 경로 필드(uniqueNumberImagePath) 우선, 과거 문서는 토큰 URL 에서 경로를 추출한다.
        const imageLocation = certificatePathOf(after) ?? undefined;
        await processOrgApplication(event.params.orgId, after, imageLocation, defaultDeps());
    },
);
