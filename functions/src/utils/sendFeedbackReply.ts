/**
 * sendFeedbackReply — 슈퍼관리자가 피드백에 답변을 발송
 *
 * onCall 함수 (슈퍼관리자 전용).
 * 답변을 Firestore에 저장하고 질문자에게 전달한다.
 *  - 로그인 사용자의 건의: FCM 푸시 + 앱 내 알림
 *  - 비로그인 문의(authorUid = PUBLIC_INQUIRY_AUTHOR_UID): 문의 때 받은 이메일로 답변 메일.
 *    그 authorUid 는 실제 계정이 아니라 푸시·앱 안 알림이 아무에게도 닿지 않는다.
 *
 * 메일이 실패해도 답변 저장은 되돌리지 않는다(실패는 sendInquiryReplyEmail 이 Discord 로 알린다).
 * 대신 응답의 channel·emailSent 로 운영자 화면에 알려, 직접 연락할 수 있게 한다.
 */
import { onCall, HttpsError } from "firebase-functions/v2/https";
import { getFirestore, FieldValue } from "firebase-admin/firestore";
import { sendPushToUser, createInAppNotification } from "./sendNotification";
import { markdownToPlainText } from "./miniMarkdown";
import { sendInquiryReplyEmail } from "./sendInquiryReplyEmail";
import { PUBLIC_INQUIRY_AUTHOR_UID } from "./constants";
import { GMAIL_APP_PASSWORD } from "./secretParams";

/**
 * 답변이 어디로 전달됐는지 — 운영자 화면이 결과 토스트를 고르는 데 쓴다.
 *  - email: 비로그인 문의, 메일 발송 시도(성공 여부는 emailSent)
 *  - app: 로그인 사용자, 푸시 + 앱 내 알림
 *  - none: 받을 사람 정보가 없어 전달하지 못함(답변은 저장됨)
 */
export type FeedbackReplyChannel = "email" | "app" | "none";

export interface SendFeedbackReplyResult {
    success: true;
    channel: FeedbackReplyChannel;
    /** channel 이 email 일 때만 의미가 있다 */
    emailSent?: boolean;
}

/** 푸시 알림 미리보기 길이 — 알림창은 서식을 못 그리므로 기호를 걷은 글자를 이만큼 자른다 */
const PUSH_PREVIEW_MAX = 80;

/**
 * 푸시 미리보기 글자. 답변은 마크다운이라(운영자 답변 칸의 서식 단추) 그대로 자르면 `**`·`#` 같은
 * 기호가 알림창에 보인다. 기호를 걷고, 줄바꿈은 한 칸 띄움으로 바꿔 한 줄로 만든 뒤 자른다.
 */
export function buildReplyPushPreview(replyText: string): string {
    const plain = markdownToPlainText(replyText).replace(/\s*\n\s*/g, " ").trim();
    return plain.length > PUSH_PREVIEW_MAX ? plain.slice(0, PUSH_PREVIEW_MAX) + "..." : plain;
}

const db = getFirestore();

export const sendFeedbackReply = onCall(
    {
        region: "asia-northeast3",
        timeoutSeconds: 30,
        enforceAppCheck: true,
        // 비로그인 문의 답변 메일(sendInquiryReplyEmail)이 process.env 로 읽는다 — 빠뜨리면 전건 실패
        secrets: [GMAIL_APP_PASSWORD],
    },
    async (request): Promise<SendFeedbackReplyResult> => {
        // 1. 인증 확인
        if (!request.auth) {
            throw new HttpsError("unauthenticated", "인증이 필요합니다.");
        }

        // 2. superAdmin 권한 확인
        if (request.auth.token.role !== "superAdmin") {
            throw new HttpsError("permission-denied", "시스템 관리자만 사용할 수 있습니다.");
        }

        // 3. 요청 데이터 검증
        const { feedbackId, replyText } = request.data as {
            feedbackId?: string;
            replyText?: string;
        };

        if (!feedbackId || !replyText?.trim()) {
            throw new HttpsError("invalid-argument", "feedbackId와 replyText가 필요합니다.");
        }

        // 4. 피드백 문서 조회
        const feedbackRef = db.collection("feedbacks").doc(feedbackId);
        const feedbackDoc = await feedbackRef.get();

        if (!feedbackDoc.exists) {
            throw new HttpsError("not-found", "해당 의견을 찾을 수 없습니다.");
        }

        const feedbackData = feedbackDoc.data()!;

        // 이미 답변 완료된 의견인지 확인
        if (feedbackData.status === "resolved") {
            throw new HttpsError("already-exists", "이미 답변이 발송된 의견입니다.");
        }

        // 5. 답변 저장
        await feedbackRef.update({
            reply: replyText.trim(),
            repliedAt: FieldValue.serverTimestamp(),
            repliedBy: "superAdmin",
            status: "resolved",
        });

        // 6. 질문자에게 전달
        const targetUid = feedbackData.authorUid || feedbackData.uid;
        const orgId = feedbackData.organizationId || "";

        // 6-1. 비로그인 문의 — 실제 계정이 없으니 푸시·앱 안 알림 대신 메일로
        if (targetUid === PUBLIC_INQUIRY_AUTHOR_UID) {
            const recipientEmail = typeof feedbackData.userEmail === "string" ? feedbackData.userEmail.trim() : "";
            if (!recipientEmail) {
                console.warn(`[sendFeedbackReply] 비로그인 문의에 이메일 없음: ${feedbackId}`);
                return { success: true, channel: "none" };
            }
            const question = feedbackData.message || feedbackData.content;
            const emailSent = await sendInquiryReplyEmail({
                feedbackId,
                recipientEmail,
                userName: typeof feedbackData.userName === "string" ? feedbackData.userName : undefined,
                question: typeof question === "string" ? question : undefined,
                replyText: replyText.trim(),
            });
            return { success: true, channel: "email", emailSent };
        }

        // 6-2. 로그인 사용자 — 푸시 + 앱 내 알림
        if (targetUid) {
            // 답변 미리보기 (알림에 표시할 짧은 평문)
            const previewText = buildReplyPushPreview(replyText);

            // FCM 푸시 알림
            await sendPushToUser(targetUid, {
                title: "의견에 답변이 도착했습니다",
                body: previewText,
            });

            // 앱 내 알림 (전체 내용 저장 — 알림함이 마크다운 서식대로 그린다)
            await createInAppNotification(
                targetUid,
                "feedback_reply",
                "의견에 답변이 도착했습니다",
                replyText.trim(),
                orgId
            );

            console.log(`[sendFeedbackReply] 답변 발송 완료: ${feedbackId} → ${targetUid}`);
            return { success: true, channel: "app" };
        }

        console.warn(`[sendFeedbackReply] 질문자 UID 없음: ${feedbackId}`);
        return { success: true, channel: "none" };
    }
);
