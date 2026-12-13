/**
 * sendInquiryReplyEmail 단위 테스트 — 비로그인 문의 답변 메일.
 *
 * 못 박는 것:
 *  1. 답변(마크다운)은 서식 있는 HTML 로, 문의 원문과 이름은 서식 없이 이스케이프해서 싣는다
 *     — 문의는 로그인 없이 누구나 쓰는 글이라 태그가 메일에 살아 들어가면 안 된다
 *  2. 메일 프로그램이 HTML 을 못 그릴 때를 위해 평문 본문(text)도 함께 보낸다
 *  3. 실패(SMTP 오류·환경변수 미설정)는 예외 없이 false 를 돌려주고 Discord 로 알린다
 */
const mockSendDiscordAlert = jest.fn();
const mockSendMail = jest.fn();

jest.mock("../utils/discord", () => ({
    sendDiscordAlert: (...args: unknown[]) => mockSendDiscordAlert(...args),
}));

jest.mock("nodemailer", () => ({
    createTransport: () => ({ sendMail: (...args: unknown[]) => mockSendMail(...args) }),
}));

import {
    sendInquiryReplyEmail,
    buildInquiryReplyEmailHtml,
    buildInquiryReplyEmailText,
    INQUIRY_REPLY_SUBJECT,
} from "../utils/sendInquiryReplyEmail";

/** 원래 값이 없던 env 는 delete 로 복원 — `env.X = undefined` 는 문자열 "undefined"가 된다 */
function restoreEnv(key: string, original: string | undefined): void {
    if (original === undefined) delete process.env[key];
    else process.env[key] = original;
}

const input = {
    feedbackId: "fb-1",
    recipientEmail: "asker@example.com",
    userName: "홍길동",
    question: "가입은 어떻게\n하나요?",
    replyText: "**기관 신청**부터 해 주세요.\n- [안내](https://a.kr)",
};

describe("buildInquiryReplyEmailHtml", () => {
    it("답변은 서식대로, 이름·문의는 글자 그대로 싣는다", () => {
        const html = buildInquiryReplyEmailHtml(input);
        expect(html).toContain("<strong>홍길동</strong>님");
        expect(html).toContain("<strong>기관 신청</strong>부터 해 주세요.");
        expect(html).toContain('<a href="https://a.kr"');
        expect(html).toContain("가입은 어떻게<br>하나요?");
    });

    it("이름·문의 원문의 HTML 은 이스케이프되고, 문의 속 마크다운은 서식이 되지 않는다", () => {
        const html = buildInquiryReplyEmailHtml({
            userName: '<img src=x onerror="alert(1)">',
            question: "<script>x</script> **굵게** [누르기](https://evil.example)",
            replyText: "답변",
        });
        expect(html).not.toContain("<img");
        expect(html).not.toContain("<script");
        expect(html).toContain("&lt;img src=x onerror=&quot;alert(1)&quot;&gt;");
        expect(html).toContain("&lt;script&gt;x&lt;/script&gt; **굵게** [누르기](https://evil.example)");
        expect(html).not.toContain('href="https://evil.example"');
    });

    it("이름·문의가 없으면 그 자리를 비운다", () => {
        const html = buildInquiryReplyEmailHtml({ replyText: "답변" });
        expect(html).toContain("안녕하세요.");
        expect(html).not.toContain("보내 주신 문의");
    });
});

describe("buildInquiryReplyEmailText", () => {
    it("기호를 걷은 답변과 문의 원문을 평문으로 만든다", () => {
        expect(buildInquiryReplyEmailText(input)).toBe([
            "안녕하세요, 홍길동님.",
            "",
            "기관 신청부터 해 주세요.",
            "• 안내",
            "",
            "──────",
            "보내 주신 문의",
            "가입은 어떻게\n하나요?",
        ].join("\n"));
    });
});

describe("sendInquiryReplyEmail", () => {
    let originalUser: string | undefined;
    let originalPass: string | undefined;

    beforeEach(() => {
        jest.clearAllMocks();
        jest.spyOn(console, "log").mockImplementation();
        jest.spyOn(console, "error").mockImplementation();
        mockSendDiscordAlert.mockResolvedValue(undefined);
        originalUser = process.env.GMAIL_USER;
        originalPass = process.env.GMAIL_APP_PASSWORD;
        process.env.GMAIL_USER = "sender@test.local";
        process.env.GMAIL_APP_PASSWORD = "app-password";
    });

    afterEach(() => {
        restoreEnv("GMAIL_USER", originalUser);
        restoreEnv("GMAIL_APP_PASSWORD", originalPass);
    });

    it("문의 이메일로 HTML·평문 본문을 함께 보내고 true 를 돌려준다", async () => {
        mockSendMail.mockResolvedValue({ messageId: "ok" });

        await expect(sendInquiryReplyEmail(input)).resolves.toBe(true);

        expect(mockSendMail).toHaveBeenCalledWith({
            from: '"장애인 통합돌봄 기록 시스템" <sender@test.local>',
            to: "asker@example.com",
            subject: INQUIRY_REPLY_SUBJECT,
            html: buildInquiryReplyEmailHtml(input),
            text: buildInquiryReplyEmailText(input),
        });
        expect(mockSendDiscordAlert).not.toHaveBeenCalled();
    });

    it("SMTP 전송이 실패하면 예외 없이 false 를 돌려주고 Discord 로 알린다", async () => {
        mockSendMail.mockRejectedValue(new Error("Invalid login: 535 authentication failed"));

        await expect(sendInquiryReplyEmail(input)).resolves.toBe(false);

        expect(mockSendDiscordAlert).toHaveBeenCalledTimes(1);
        const alert = mockSendDiscordAlert.mock.calls[0][0];
        expect(alert.title).toContain("전송 실패");
        expect(alert.description).toContain("Invalid login");
        // 어느 문의로 못 갔는지가 대응 정보다. 주소는 외부 공용 채널이라 가려서 싣는다(utils/piiMask.ts).
        expect(alert.fields).toEqual(expect.arrayContaining([
            expect.objectContaining({ value: "fb-1" }),
            expect.objectContaining({ value: "as***@example.com" }),
        ]));
        expect(JSON.stringify(alert)).not.toContain("asker@example.com");
    });

    it("GMAIL 환경변수가 없으면 보내지 않고 false 를 돌려주며 Discord 로 알린다", async () => {
        delete process.env.GMAIL_APP_PASSWORD;

        await expect(sendInquiryReplyEmail(input)).resolves.toBe(false);

        expect(mockSendMail).not.toHaveBeenCalled();
        expect(mockSendDiscordAlert).toHaveBeenCalledTimes(1);
        expect(mockSendDiscordAlert.mock.calls[0][0].description).toContain("환경변수 미설정");
    });

    it("Discord 알림까지 실패해도 예외를 던지지 않는다", async () => {
        mockSendMail.mockRejectedValue(new Error("timeout"));
        mockSendDiscordAlert.mockRejectedValue(new Error("webhook down"));

        await expect(sendInquiryReplyEmail(input)).resolves.toBe(false);
    });
});
