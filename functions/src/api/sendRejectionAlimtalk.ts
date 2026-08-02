/**
 * sendRejectionAlimtalk — 기관 신청 반려 시 신청자에게 알림톡 발송 (Callable, 템플릿 UJ_8528)
 *
 * superAdmin 이 신청 관리 화면에서 사유를 선택해 거절하면, 프론트가 먼저 문서에
 * status:"rejected" + rejectionReasonCode/Detail 을 쓰고 이 함수를 호출한다.
 * 발송 문구는 클라이언트가 보낸 텍스트가 아니라 **문서에 기록된 사유 코드**로 서버에서
 * 조립한다 — 실제로 남은 기록과 신청자가 받은 문구가 어긋나지 않도록.
 *
 * 승인 알림(sendManualApprovalAlimtalk)과 달리 이메일 폴백은 없다. 반려용 이메일
 * 템플릿이 없고, 반려는 승인처럼 후속 조치(초대코드 등록)를 막지 않기 때문이다.
 * 발송 실패는 예외로 올리지 않고 { success: false } 로 돌려 거절 자체를 되돌리지 않는다.
 */
import { onCall, HttpsError } from "firebase-functions/v2/https";
import { getFirestore, Timestamp } from "firebase-admin/firestore";
import { sendRejectionAlimtalk as sendRejectionAlimtalkHelper } from "../utils/sendAlimtalk";
import { captureWarning } from "../utils/sentry";
import { ALIMTALK_PROXY_TOKEN } from "../utils/secretParams";

/**
 * 기관 신청 반려 사유 코드 → 신청자에게 발송될 문구.
 * `src/lib/constants.ts` 의 ORG_REJECTION_REASONS 와 **동기 유지** 필수
 * (notifyNewApplication.ts 의 WITHDRAWAL_REASON_LABELS 와 같은 규약).
 */
const REJECTION_REASON_LABELS: Record<string, string> = {
    document_mismatch: "증빙서류의 기관명이 신청 정보와 일치하지 않습니다.",
    document_unclear: "증빙서류를 확인할 수 없습니다. (사본이 불명확하거나 일부가 누락됨)",
    not_nonprofit: "비영리 기관으로 확인되지 않았습니다.",
    duplicate: "이미 등록된 기관입니다. (중복 신청)",
    invalid_contact: "신청자 정보 또는 연락처를 확인할 수 없습니다.",
    etc: "기타 사유",
};

/** Firestore Timestamp | Date | 문자열을 "2026년 7월 29일" 형태로 */
function formatAppliedAt(value: unknown): string {
    let date: Date | null = null;
    if (value instanceof Timestamp) date = value.toDate();
    else if (value instanceof Date) date = value;
    else if (value && typeof value === "object" && typeof (value as { seconds?: number }).seconds === "number") {
        date = new Date((value as { seconds: number }).seconds * 1000);
    }
    // 신청일자를 못 읽어도 발송은 진행한다 — 변수 자리가 비면 알리고가 템플릿 불일치로 거부한다.
    if (!date || Number.isNaN(date.getTime())) return "확인 불가";
    return date.toLocaleDateString("ko-KR", {
        year: "numeric",
        month: "long",
        day: "numeric",
        timeZone: "Asia/Seoul",
    });
}

export const sendRejectionAlimtalk = onCall(
    // enforceAppCheck 는 지정하지 않으면 기본값이 false 라, 이 함수만 다른 callable 과 달리
    // App Check 를 요구하지 않고 있었다(2026-08-02 발견). 프로젝트 App Check 는 등록돼 있고
    // 프론트엔드도 ReCaptchaV3Provider 로 초기화하므로(src/lib/firebase.ts) 토큰은 정상 발급된다.
    // httpsCallable 호출이라 토큰은 자동 첨부된다.
    { region: "asia-northeast3", enforceAppCheck: true, secrets: [ALIMTALK_PROXY_TOKEN] },
    async (request) => {
        if (!request.auth) {
            throw new HttpsError("unauthenticated", "인증이 필요합니다.");
        }
        if (request.auth.token.role !== "superAdmin") {
            throw new HttpsError("permission-denied", "시스템 관리자만 사용할 수 있습니다.");
        }

        const { orgId } = request.data as { orgId?: string };
        if (!orgId) {
            throw new HttpsError("invalid-argument", "orgId가 필요합니다.");
        }

        const db = getFirestore();
        const orgDoc = await db.doc(`organizations/${orgId}`).get();
        if (!orgDoc.exists) {
            throw new HttpsError("not-found", "기관을 찾을 수 없습니다.");
        }

        const org = orgDoc.data()!;

        // 반려 상태가 아닌 기관에 반려 안내가 나가면 안 된다. 프론트가 문서 쓰기 →
        // 호출 순서를 지키지 않았거나 중간에 상태가 되돌려진 경우를 여기서 막는다.
        if (org.status !== "rejected") {
            console.warn(`[Rejection] 반려 상태가 아니어서 발송 중단: ${orgId} (status=${org.status})`);
            return { success: false, message: "반려 상태인 기관만 반려 안내를 보낼 수 있습니다." };
        }

        const phone = org.applicantPhone as string | undefined;
        const centerName = (org.name as string) || "";
        const name = (org.applicantName as string) || centerName;

        if (!phone) {
            console.warn(`[Rejection] 전화번호 없음: ${centerName} (${orgId})`);
            return { success: false, message: "신청자 전화번호가 없습니다." };
        }

        const code = (org.rejectionReasonCode as string) || "etc";
        const detail = ((org.rejectionReasonDetail as string) || "").trim();
        const label = REJECTION_REASON_LABELS[code] || REJECTION_REASON_LABELS.etc;
        const reason = detail ? `${label}\n${detail}` : label;

        console.log(`[Rejection] 반려 안내 발송 시작: ${centerName} (${orgId}), 사유=${code}`);
        const result = await sendRejectionAlimtalkHelper(
            phone,
            name,
            centerName,
            formatAppliedAt(org.createdAt),
            reason,
        );

        if (!result.success) {
            // 반려는 이미 확정됐고 알림만 실패한 상태 — 운영자가 수동 연락할 수 있게 경고를 남긴다.
            captureWarning("Rejection alimtalk delivery failed", {
                orgId,
                centerName,
                rejectionReasonCode: code,
                alimtalkErrorCode: result.code,
                alimtalkErrorMessage: result.message,
            });
            return {
                success: false,
                message: result.message || "반려 안내 알림톡 발송에 실패했습니다.",
            };
        }

        return { success: true, message: "반려 안내 알림톡이 발송되었습니다." };
    }
);
