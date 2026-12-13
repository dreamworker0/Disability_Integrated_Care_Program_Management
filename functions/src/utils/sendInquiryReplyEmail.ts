/**
 * sendInquiryReplyEmail — 비로그인 문의(랜딩 문의하기)에 운영자 답변을 메일로 보낸다.
 *
 * 비로그인 문의는 submitPublicFeedback 이 authorUid 를 PUBLIC_INQUIRY_AUTHOR_UID 로 저장한다.
 * 그 값은 실제 계정이 아니라서 푸시·앱 안 알림으로 보내면 아무에게도 닿지 않았다(2026-12-10 발견).
 * 문의자에게 닿는 유일한 연락처가 문의 때 받은 userEmail 이라 메일로 보낸다.
 *
 * 발송 경로는 기관 승인 메일(sendApprovalEmail.ts)과 같은 nodemailer + Gmail SMTP 다.
 * 이 헬퍼를 부르는 함수는 옵션에 `secrets: [GMAIL_APP_PASSWORD]` 를 선언해야 한다(secretParams.ts).
 *
 * 실패해도 예외를 던지지 않고 false 를 돌려준다 — 답변 저장은 이미 끝났고, 실패는 Discord 로 알린다.
 * functions 쪽 Sentry 는 프로덕션에서 no-op 이라 Discord 가 유일하게 살아 있는 채널이다.
 */
import * as nodemailer from "nodemailer";
import { sendDiscordAlert } from "./discord";
import { escapeHtml, markdownToPlainText, renderMarkdownEmailHtml } from "./miniMarkdown";
import { maskEmail } from "./piiMask";

export interface InquiryReplyEmailInput {
    feedbackId: string;
    recipientEmail: string;
    userName?: string;
    /** 문의 원문 — 사용자가 쓴 글자라 서식 없이 글자 그대로(이스케이프) 인용한다 */
    question?: string;
    /** 운영자 답변(마크다운) */
    replyText: string;
}

export const INQUIRY_REPLY_SUBJECT = "[통합돌봄기록] 문의하신 내용에 답변드립니다";

function createTransporter() {
    return nodemailer.createTransport({
        service: "gmail",
        auth: {
            user: process.env.GMAIL_USER,
            pass: process.env.GMAIL_APP_PASSWORD?.trim(), // 시크릿 끝 개행 방지
        },
    });
}

/** 여러 줄 글자를 서식 없이 HTML 로 — 모두 이스케이프하고 줄바꿈만 살린다 */
function plainToHtml(text: string): string {
    return escapeHtml(text).replace(/\r\n?/g, "\n").replace(/\n/g, "<br>");
}

/** 메일 HTML 본문. 메일 프로그램이 <style> 을 버리므로 스타일은 모두 인라인. */
export function buildInquiryReplyEmailHtml(input: Pick<InquiryReplyEmailInput, "userName" | "question" | "replyText">): string {
    const name = input.userName?.trim();
    const greeting = name ? `안녕하세요, <strong>${escapeHtml(name)}</strong>님.` : "안녕하세요.";
    const question = input.question?.trim();

    return `
        <div style="font-family: 'Apple SD Gothic Neo', 'Malgun Gothic', sans-serif; max-width: 600px; margin: 0 auto; padding: 20px;">
            <div style="background: linear-gradient(135deg, #3B82F6, #2563EB); color: white; padding: 24px; border-radius: 12px 12px 0 0;">
                <h2 style="margin: 0; font-size: 20px;">문의하신 내용에 답변드립니다</h2>
            </div>
            <div style="background: #F8FAFC; padding: 24px; border: 1px solid #E2E8F0; border-top: none; border-radius: 0 0 12px 12px;">
                <p style="color: #1E293B; font-size: 16px; margin: 0 0 16px;">${greeting}</p>
                <div style="background: white; border: 1px solid #E2E8F0; border-radius: 8px; padding: 16px; color: #1E293B; font-size: 15px; line-height: 1.6;">
                    ${renderMarkdownEmailHtml(input.replyText)}
                </div>
                ${question ? `
                <p style="color: #64748B; font-size: 13px; margin: 20px 0 6px;">보내 주신 문의</p>
                <div style="border-left: 3px solid #CBD5E1; padding: 4px 12px; color: #475569; font-size: 14px; line-height: 1.6;">${plainToHtml(question)}</div>` : ""}
            </div>
            <p style="text-align: center; color: #94A3B8; font-size: 12px; margin-top: 16px;">
                이 메일은 장애인 통합돌봄 기록 시스템의 문의하기에 남기신 이메일 주소로 발송되었습니다.
            </p>
        </div>
    `;
}

/** 메일 프로그램이 HTML 을 못 그릴 때 보일 평문 본문 */
export function buildInquiryReplyEmailText(input: Pick<InquiryReplyEmailInput, "userName" | "question" | "replyText">): string {
    const name = input.userName?.trim();
    const parts = [name ? `안녕하세요, ${name}님.` : "안녕하세요.", "", markdownToPlainText(input.replyText)];
    const question = input.question?.trim();
    if (question) parts.push("", "──────", "보내 주신 문의", question);
    return parts.join("\n");
}

async function notifyFailure(input: InquiryReplyEmailInput, reason: string): Promise<void> {
    // 수신자 주소를 싣는 것은 승인 메일 실패 알림(sendApprovalEmail.ts)과 같은 기준이다 —
    // 어느 문의의 어느 주소로 못 갔는지가 곧 대응 정보다(운영자가 직접 연락해야 한다).
    await sendDiscordAlert({
        title: "🚨 ✉️ 문의 답변 이메일 전송 실패",
        description: `비로그인 문의의 답변 메일을 보내지 못했습니다. 답변은 저장됐지만 문의자에게 전달되지 않았으니 직접 연락이 필요합니다.

**오류**: ${reason}`,
        fields: [
            { name: "문의 ID", value: input.feedbackId, inline: true },
            // 주소는 가린다(외부 공용 채널). 원문은 문의 ID 로 운영자 화면에서 찾는다.
            { name: "수신자", value: maskEmail(input.recipientEmail), inline: true },
        ],
    }).catch(e => console.error("Discord alert error:", e));
}

/** 답변 메일을 보낸다. 성공하면 true, 실패하면 Discord 로 알리고 false. 예외는 던지지 않는다. */
export async function sendInquiryReplyEmail(input: InquiryReplyEmailInput): Promise<boolean> {
    if (!process.env.GMAIL_USER || !process.env.GMAIL_APP_PASSWORD?.trim()) {
        console.error("GMAIL_USER 또는 GMAIL_APP_PASSWORD 환경변수가 설정되지 않았습니다.");
        await notifyFailure(input, "GMAIL_USER/GMAIL_APP_PASSWORD 환경변수 미설정");
        return false;
    }

    try {
        await createTransporter().sendMail({
            from: `"장애인 통합돌봄 기록 시스템" <${process.env.GMAIL_USER}>`,
            to: input.recipientEmail,
            subject: INQUIRY_REPLY_SUBJECT,
            html: buildInquiryReplyEmailHtml(input),
            text: buildInquiryReplyEmailText(input),
        });
        console.log(`[sendInquiryReplyEmail] 답변 메일 전송 완료: ${input.feedbackId}`);
        return true;
    } catch (err: unknown) {
        const message = err instanceof Error ? err.message : String(err);
        console.error("[sendInquiryReplyEmail] 답변 메일 전송 실패:", message);
        await notifyFailure(input, message);
        return false;
    }
}
