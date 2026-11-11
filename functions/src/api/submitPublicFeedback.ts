import { onCall, HttpsError } from "firebase-functions/v2/https";
import { getFirestore, FieldValue } from "firebase-admin/firestore";
import { checkRateLimitByIp, checkRateLimitByUid, clientIpOf } from "../utils/rateLimit";
import { PUBLIC_INQUIRY_AUTHOR_UID } from "../utils/constants";

/**
 * 본문·이름 길이 상한. 문의 본문은 generateFeedbackDraft 가 그대로 Gemini 프롬프트와 Discord 에
 * 싣는다 — 상한이 없으면 비로그인 호출 한 번으로 큰 토큰 비용을 낼 수 있다. 로그인 사용자의
 * feedbacks 직접 생성도 rules 에서 message 2000자로 막고 있어 같은 값을 쓴다.
 */
const PUBLIC_FEEDBACK_MESSAGE_MAX = 2000;
const PUBLIC_FEEDBACK_NAME_MAX = 100;

/** 같은 IP 의 시간당 문의 상한 — 이메일 상한은 이메일을 바꾸면 우회된다. */
const IP_HOURLY_MAX = 10;

export const submitPublicFeedback = onCall(
    { 
        region: "asia-northeast3", 
        timeoutSeconds: 30,
        enforceAppCheck: true,
    },
    async (request) => {
        // 입력 정보 추출
        const { userName, userEmail, message } = request.data;
        
        // 유효성 검사
        if (!userName || typeof userName !== 'string' || userName.trim().length === 0) {
            throw new HttpsError("invalid-argument", "이름을 입력해주세요.");
        }
        if (userName.trim().length > PUBLIC_FEEDBACK_NAME_MAX) {
            throw new HttpsError("invalid-argument", `이름은 ${PUBLIC_FEEDBACK_NAME_MAX}자 이내로 입력해주세요.`);
        }
        const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
        if (!userEmail || typeof userEmail !== 'string' || !EMAIL_REGEX.test(userEmail.trim())) {
            throw new HttpsError("invalid-argument", "유효한 이메일 주소를 입력해주세요.");
        }
        if (!message || typeof message !== 'string' || message.trim().length === 0) {
            throw new HttpsError("invalid-argument", "문의 내용을 입력해주세요.");
        }
        if (message.trim().length > PUBLIC_FEEDBACK_MESSAGE_MAX) {
            throw new HttpsError("invalid-argument", `문의 내용은 ${PUBLIC_FEEDBACK_MESSAGE_MAX}자 이내로 입력해주세요.`);
        }

        // IP 기준 상한 — IP 를 모르면 건너뛴다(clientIpOf 주석).
        const ip = clientIpOf(request.rawRequest);
        if (ip && await checkRateLimitByIp("submitPublicFeedback", ip, IP_HOURLY_MAX, 3600)) {
            throw new HttpsError("resource-exhausted", "요청이 너무 많습니다. 1시간 후 다시 시도해주세요.");
        }

        // Rate Limit: 동일 이메일로 1시간에 5회 이상 제출 방지
        const safeEmail = userEmail.trim().toLowerCase();
        await checkRateLimitByUid("submitPublicFeedback", safeEmail, 5, 3600);

        try {
            const db = getFirestore();
            
            await db.collection("feedbacks").add({
                type: 'inquiry', // 퍼블릭 문의 명시
                authorUid: PUBLIC_INQUIRY_AUTHOR_UID, // 익명 처리 (DB 필수 항목 회피)
                userName: userName.trim(),
                userEmail: safeEmail,
                message: message.trim(),
                content: message.trim(), // 호환성을 위해 둘 다 저장
                status: 'unread',
                createdAt: FieldValue.serverTimestamp(),
            });

            return { success: true };
        } catch (error) {
            // Rate limit 에러는 그대로 전파
            if (error instanceof HttpsError) throw error;
            console.error("public feedback error:", error);
            throw new HttpsError("internal", "문의 등록 중 서버 오류가 발생했습니다.");
        }
    }
);
