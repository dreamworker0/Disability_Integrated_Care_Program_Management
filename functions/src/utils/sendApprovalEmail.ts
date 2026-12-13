/**
 * sendApprovalEmail — 기관 승인 시 이메일 발송 (서버사이드)
 *
 * 프론트엔드 EmailJS 키 노출을 방지하기 위해 Cloud Function으로 이전.
 * notifyNewApplication.ts의 nodemailer/Gmail SMTP 패턴을 재활용한다.
 */
import { onCall, HttpsError } from "firebase-functions/v2/https";
import * as nodemailer from "nodemailer";
import { checkRateLimitByUid } from "./rateLimit";
import { RATE_LIMITS } from "./constants";
import { GMAIL_APP_PASSWORD } from "./secretParams";
import { getServiceUrl } from "./serviceUrls";
import { sendDiscordAlert } from "./discord";
import { escapeHtml } from "./miniMarkdown";
import { maskEmail } from "./piiMask";

const SERVICE_URL = getServiceUrl();

function createTransporter() {
    return nodemailer.createTransport({
        service: "gmail",
        auth: {
            user: process.env.GMAIL_USER,
            pass: process.env.GMAIL_APP_PASSWORD?.trim(), // 시크릿 끝 개행 방지
        },
    });
}

/**
 * 승인 메일 발송 실패를 Discord 로 알린다.
 *
 * 이 경로에는 알림이 하나도 없었다(2026-09-11 발견). 실패하면 승인된 기관이 초대코드를
 * 못 받는데 console.error 만 남아 Cloud Logging 을 직접 열어보기 전까지 아무도 몰랐다.
 * functions 쪽 Sentry 는 SENTRY_DSN_FUNCTIONS 미설정으로 프로덕션에서 no-op 이라
 * Discord 가 유일하게 살아 있는 채널이다.
 *
 * 수신자 메일 주소를 함께 싣는 것은 notifyNewApplication 의 "기관 이메일" 필드와 같은
 * 기준이다 — 어느 기관의 어느 주소로 못 갔는지가 곧 대응 정보다.
 * sendDiscordAlert 는 실패를 자체 흡수하고 웹훅 미설정 시 no-op 이라 호출이 안전하지만,
 * 기존 호출부 관례대로 catch 를 한 번 더 붙인다.
 */
async function notifyEmailFailure(orgName: string, recipientEmail: string, reason: string): Promise<void> {
    await sendDiscordAlert({
        title: "🚨 ✉️ 기관 승인 이메일 전송 실패",
        description: `**${orgName}** 기관의 승인 메일을 보내지 못했습니다. 초대코드가 전달되지 않았으니 수동 안내가 필요합니다.

**오류**: ${reason}`,
        fields: [
            { name: "기관", value: orgName, inline: true },
            // 주소는 가린다(외부 공용 채널). 원문은 기관 이름으로 신청 관리 화면에서 찾는다.
            { name: "수신자", value: maskEmail(recipientEmail), inline: true },
        ],
    }).catch(e => console.error("Discord alert error:", e));
}

export async function sendApprovalEmailHelper(
    recipientEmail: string,
    orgName: string,
    inviteCode: string,
    applicantName?: string
): Promise<{ success: boolean; message?: string }> {
    // 받는 주소는 하나만 — 쉼표·세미콜론·공백이 섞이면 nodemailer 가 여러 수신자로 나눠 보낸다.
    // 신청 단계(submitOrgApplication)가 이미 막지만, 예전 문서나 다른 호출 경로를 위해 여기서도 막는다.
    if (!recipientEmail || /[\s,;<>]/.test(recipientEmail) || (recipientEmail.match(/@/g) || []).length !== 1) {
        await notifyEmailFailure(orgName, recipientEmail, "받는 주소 형식 오류(주소 하나가 아님)");
        return { success: false, message: "이메일 주소 형식 오류" };
    }

    // Gmail 환경변수 확인
    if (!process.env.GMAIL_USER || !process.env.GMAIL_APP_PASSWORD?.trim()) {
        console.error("GMAIL_USER 또는 GMAIL_APP_PASSWORD 환경변수가 설정되지 않았습니다.");
        // 이 분기는 승인 메일이 **전건** 실패한다는 뜻이라 조용히 두면 안 된다.
        await notifyEmailFailure(orgName, recipientEmail, "GMAIL_USER/GMAIL_APP_PASSWORD 환경변수 미설정");
        return { success: false, message: "GMAIL 설정 미비" };
    }

    // 기관명·신청자 이름은 로그인 없이 받은 신청서 값이다 — HTML 본문에는 이스케이프해서 넣는다
    // (2026-12-13 보안 점검: 꺾쇠가 그대로 들어가 공식 메일에 남의 링크를 심을 수 있었다).
    const displayName = escapeHtml(applicantName || orgName);
    const orgNameHtml = escapeHtml(orgName);
    const serviceUrl = `${SERVICE_URL}?code=${inviteCode}`;

    const mailOptions = {
        from: `"장애인 통합돌봄 기록 시스템" <${process.env.GMAIL_USER}>`,
        to: recipientEmail,
        subject: `[통합돌봄기록] ${orgName} 기관 승인 완료`,
        html: `
            <div style="font-family: 'Apple SD Gothic Neo', 'Malgun Gothic', sans-serif; max-width: 600px; margin: 0 auto; padding: 20px;">
                <div style="background: linear-gradient(135deg, #3B82F6, #2563EB); color: white; padding: 24px; border-radius: 12px 12px 0 0;">
                    <h2 style="margin: 0; font-size: 20px;">✅ 기관 승인이 완료되었습니다</h2>
                </div>
                <div style="background: #F8FAFC; padding: 24px; border: 1px solid #E2E8F0; border-top: none; border-radius: 0 0 12px 12px;">
                    <p style="color: #1E293B; font-size: 16px;">안녕하세요, <strong>${displayName}</strong>님!</p>
                    <p style="color: #475569;"><strong>${orgNameHtml}</strong> 기관의 신청이 승인되었습니다.</p>
                    <div style="background: white; border: 1px solid #E2E8F0; border-radius: 8px; padding: 16px; margin: 16px 0; text-align: center;">
                        <p style="color: #64748B; font-size: 14px; margin: 0 0 8px;">초대 코드</p>
                        <p style="color: #1E293B; font-size: 24px; font-weight: 700; margin: 0; letter-spacing: 2px;">${inviteCode}</p>
                    </div>
                    <p style="color: #475569; font-size: 14px;">위 초대 코드를 직원들에게 공유하여 기관에 가입하도록 안내해 주세요.</p>
                    <div style="margin-top: 20px; text-align: center;">
                        <a href="${serviceUrl}"
                           style="display: inline-block; background: #3B82F6; color: white; padding: 12px 28px; border-radius: 8px; text-decoration: none; font-weight: 600;">
                            서비스 바로가기
                        </a>
                    </div>
                </div>
                <p style="text-align: center; color: #94A3B8; font-size: 12px; margin-top: 16px;">
                    이 메일은 장애인 통합돌봄 기록 시스템에서 자동 발송되었습니다.
                </p>
            </div>
        `,
    };

    try {
        const transporter = createTransporter();
        await transporter.sendMail(mailOptions);
        console.log(`승인 이메일 전송 완료: to=${recipientEmail}, org=${orgName}`);
        return { success: true };
    } catch (err: unknown) {
        const message = (err as Error).message;
        console.error("승인 이메일 전송 실패:", message);
        await notifyEmailFailure(orgName, recipientEmail, message);
        return { success: false, message };
    }
}

export const sendApprovalEmail = onCall(
    // enforceAppCheck 는 생략하면 기본값이 false 다 — 반드시 명시한다(2026-08-02 추가).
    // superAdmin 이 브라우저에서 httpsCallable 로만 호출한다(lib/emailService → useOrgApplications).
    { region: "asia-northeast3", enforceAppCheck: true, secrets: [GMAIL_APP_PASSWORD] },
    async (request) => {
        // 인증 확인
        if (!request.auth) {
            throw new HttpsError("unauthenticated", "인증이 필요합니다.");
        }
        // superAdmin 권한 확인
        if (request.auth.token.role !== "superAdmin") {
            throw new HttpsError("permission-denied", "시스템 관리자만 사용할 수 있습니다.");
        }

        // Rate Limiting
        await checkRateLimitByUid(
            "sendApprovalEmail",
            request.auth.uid,
            RATE_LIMITS.sendApprovalEmail.max,
            RATE_LIMITS.sendApprovalEmail.windowSec
        );

        // 파라미터 검증
        const { recipientEmail, orgName, inviteCode, applicantName } = request.data;
        if (!recipientEmail || !orgName || !inviteCode) {
            throw new HttpsError("invalid-argument", "recipientEmail, orgName, inviteCode는 필수입니다.");
        }

        const result = await sendApprovalEmailHelper(recipientEmail, orgName, inviteCode, applicantName);
        if (!result.success) {
            throw new HttpsError("internal", result.message || "이메일 발송에 실패했습니다.");
        }

        return { success: true };
    }
);
