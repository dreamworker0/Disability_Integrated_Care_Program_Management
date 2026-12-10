import { z } from 'zod';
import type { ToastType } from '../store/useToastStore';

/**
 * sendFeedbackReply 콜러블 응답 → 운영자 화면 토스트.
 *
 * 비로그인 문의의 답변은 메일로 나가는데, 메일이 실패해도 답변은 저장된다(서버가 되돌리지 않음).
 * 그때 "성공"만 띄우면 운영자는 문의자가 답을 못 받았다는 것을 모른다 — 그래서 결과를 나눠 알린다.
 * 응답은 서버 데이터라 `as` 로 묶지 않고 safeParse 한다(AI_RULES). 모양이 다르면(예: 배포 전
 * 옛 함수가 `{ success: true }` 만 돌려줄 때) 예전처럼 성공 토스트로 둔다.
 */
const replyResultSchema = z.object({
    channel: z.enum(['email', 'app', 'none']),
    emailSent: z.boolean().optional(),
});

export interface ReplyResultToast {
    message: string;
    type: ToastType;
    /** 경고는 운영자가 후속 조치를 해야 하니 오래 보인다 */
    duration?: number;
}

const WARNING_DURATION_MS = 10000;

export function feedbackReplyResultToast(data: unknown, recipientEmail?: string): ReplyResultToast {
    const parsed = replyResultSchema.safeParse(data);
    if (!parsed.success) return { message: '답변이 성공적으로 발송되었습니다.', type: 'success' };

    const { channel, emailSent } = parsed.data;
    const who = recipientEmail ? `(${recipientEmail})` : '';
    if (channel === 'email') {
        return emailSent
            ? { message: `답변을 문의자 이메일${who}로 보냈습니다.`, type: 'success' }
            : {
                message: `답변은 저장했지만 문의자 이메일${who}로 메일을 보내지 못했습니다. 문의자에게 직접 연락해 주세요.`,
                type: 'warning',
                duration: WARNING_DURATION_MS,
            };
    }
    if (channel === 'none') {
        return {
            message: '답변은 저장했지만 받을 사람 정보가 없어 전달되지 않았습니다.',
            type: 'warning',
            duration: WARNING_DURATION_MS,
        };
    }
    return { message: '답변이 성공적으로 발송되었습니다.', type: 'success' };
}
