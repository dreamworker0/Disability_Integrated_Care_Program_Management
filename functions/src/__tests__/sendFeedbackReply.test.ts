/**
 * sendFeedbackReply 단위 테스트 — 답변의 마크다운 처리.
 *
 * 운영자 답변 칸에 서식 단추가 생겨 답변이 마크다운으로 저장된다. 그래서 못 박는 것:
 *  1. 푸시 알림 미리보기는 서식을 못 그리므로 기호(**, #, >, [](...))를 걷은 한 줄 평문을 80자로 자른다
 *  2. 앱 안 알림과 피드백 문서에는 원문(마크다운)을 그대로 저장한다 — 알림함이 서식대로 그린다
 *
 * 그리고 전달 경로(2026-12-10):
 *  3. 비로그인 문의(authorUid = public-inquiry)는 실제 계정이 없으니 푸시·앱 안 알림 대신 userEmail 로 메일
 *  4. 메일이 실패해도 답변 저장은 유지하고, 응답으로 실패를 알린다(화면이 경고 토스트를 띄운다)
 */
type CallHandler = (request: unknown) => Promise<{ success: boolean; channel?: string; emailSent?: boolean }>;

const mockGet = jest.fn();
const mockUpdate = jest.fn();
const mockSendPush = jest.fn();
const mockCreateInApp = jest.fn();
const mockSendInquiryEmail = jest.fn();
const mockOnCallOpts: unknown[] = [];

jest.mock("firebase-functions/v2/https", () => {
    class HttpsError extends Error {
        code: string;
        constructor(code: string, message: string) {
            super(message);
            this.code = code;
        }
    }
    return {
        HttpsError,
        onCall: (opts: unknown, handler: CallHandler) => {
            mockOnCallOpts.push(opts);
            return handler;
        },
    };
});

jest.mock("firebase-admin/firestore", () => ({
    getFirestore: () => ({
        collection: () => ({
            doc: () => ({ get: mockGet, update: mockUpdate }),
        }),
    }),
    FieldValue: { serverTimestamp: () => "SERVER_TS" },
}));

jest.mock("../utils/sendNotification", () => ({
    sendPushToUser: (...args: unknown[]) => mockSendPush(...args),
    createInAppNotification: (...args: unknown[]) => mockCreateInApp(...args),
}));

jest.mock("../utils/sendInquiryReplyEmail", () => ({
    sendInquiryReplyEmail: (...args: unknown[]) => mockSendInquiryEmail(...args),
}));

import { sendFeedbackReply, buildReplyPushPreview } from "../utils/sendFeedbackReply";
import { GMAIL_APP_PASSWORD } from "../utils/secretParams";

const call = sendFeedbackReply as unknown as CallHandler;

function request(replyText: string, role = "superAdmin") {
    return { auth: { uid: "sa", token: { role } }, data: { feedbackId: "fb-1", replyText } };
}

beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(console, "log").mockImplementation(() => {});
    mockGet.mockResolvedValue({
        exists: true,
        data: () => ({ status: "unread", authorUid: "user-1", organizationId: "org-1" }),
    });
    mockUpdate.mockResolvedValue(undefined);
    mockSendPush.mockResolvedValue(undefined);
    mockCreateInApp.mockResolvedValue(undefined);
});

describe("buildReplyPushPreview", () => {
    it("서식 기호를 걷고 줄바꿈을 한 칸 띄움으로 바꾼다", () => {
        expect(buildReplyPushPreview("## 안내\n**반영했습니다.** [사용 안내](https://a.kr)\n> 인용\n- 하나\n- 둘"))
            .toBe("안내 반영했습니다. 사용 안내 인용 • 하나 • 둘");
    });

    it("기호를 걷은 뒤 80자로 자르고 말줄임을 붙인다", () => {
        const body = "가".repeat(100);
        const preview = buildReplyPushPreview(`**${body}**`);
        expect(preview).toBe("가".repeat(80) + "...");
        expect(preview).not.toContain("*");
    });

    it("80자 이하면 자르지 않는다", () => {
        expect(buildReplyPushPreview("  확인했습니다.  ")).toBe("확인했습니다.");
    });
});

describe("sendFeedbackReply", () => {
    it("푸시는 평문 미리보기, 앱 안 알림과 문서에는 마크다운 원문을 보낸다", async () => {
        const reply = "**반영했습니다**\n- 다음 배포에 들어갑니다";
        await expect(call(request(`  ${reply}  `))).resolves.toEqual({ success: true, channel: "app" });

        expect(mockUpdate).toHaveBeenCalledWith(expect.objectContaining({ reply, status: "resolved" }));
        // 로그인 사용자의 건의는 메일로 보내지 않는다 — 기존 경로 그대로
        expect(mockSendInquiryEmail).not.toHaveBeenCalled();
        expect(mockSendPush).toHaveBeenCalledWith("user-1", {
            title: "의견에 답변이 도착했습니다",
            body: "반영했습니다 • 다음 배포에 들어갑니다",
        });
        expect(mockCreateInApp).toHaveBeenCalledWith(
            "user-1", "feedback_reply", "의견에 답변이 도착했습니다", reply, "org-1",
        );
    });

    it("최고 관리자가 아니면 거부한다", async () => {
        await expect(call(request("답변", "admin"))).rejects.toMatchObject({ code: "permission-denied" });
        expect(mockUpdate).not.toHaveBeenCalled();
    });

    it("이미 답변한 의견에는 다시 보내지 않는다", async () => {
        mockGet.mockResolvedValue({ exists: true, data: () => ({ status: "resolved", authorUid: "user-1" }) });
        await expect(call(request("답변"))).rejects.toMatchObject({ code: "already-exists" });
        expect(mockSendPush).not.toHaveBeenCalled();
    });

    it("작성자 UID 가 없으면 저장만 하고 none 으로 알린다", async () => {
        mockGet.mockResolvedValue({ exists: true, data: () => ({ status: "unread" }) });
        jest.spyOn(console, "warn").mockImplementation(() => {});
        await expect(call(request("답변"))).resolves.toEqual({ success: true, channel: "none" });
        expect(mockUpdate).toHaveBeenCalled();
        expect(mockSendPush).not.toHaveBeenCalled();
    });

    it("메일 비밀값(GMAIL_APP_PASSWORD)을 함수에 선언한다 — 빠뜨리면 메일이 전건 실패한다", () => {
        expect(mockOnCallOpts).toEqual([
            expect.objectContaining({ secrets: expect.arrayContaining([GMAIL_APP_PASSWORD]) }),
        ]);
    });
});

describe("sendFeedbackReply — 비로그인 문의", () => {
    const inquiry = {
        status: "unread",
        type: "inquiry",
        authorUid: "public-inquiry",
        userName: "홍길동",
        userEmail: "asker@example.com",
        message: "가입은 어떻게 하나요?",
        content: "가입은 어떻게 하나요?",
    };

    beforeEach(() => {
        mockGet.mockResolvedValue({ exists: true, data: () => inquiry });
    });

    it("푸시·앱 안 알림 대신 문의 이메일로 답변 메일을 보낸다", async () => {
        mockSendInquiryEmail.mockResolvedValue(true);
        const reply = "**기관 신청**부터 해 주세요.\n- 승인 후 초대코드가 갑니다";

        await expect(call(request(`  ${reply}  `))).resolves.toEqual({ success: true, channel: "email", emailSent: true });

        expect(mockUpdate).toHaveBeenCalledWith(expect.objectContaining({ reply, status: "resolved" }));
        expect(mockSendInquiryEmail).toHaveBeenCalledWith({
            feedbackId: "fb-1",
            recipientEmail: "asker@example.com",
            userName: "홍길동",
            question: "가입은 어떻게 하나요?",
            replyText: reply,
        });
        // 'public-inquiry' 는 실제 계정이 아니다 — 거기로 보내면 아무에게도 닿지 않는다
        expect(mockSendPush).not.toHaveBeenCalled();
        expect(mockCreateInApp).not.toHaveBeenCalled();
    });

    it("메일이 실패해도 답변 저장은 유지하고 emailSent: false 로 알린다", async () => {
        mockSendInquiryEmail.mockResolvedValue(false);

        await expect(call(request("답변"))).resolves.toEqual({ success: true, channel: "email", emailSent: false });

        expect(mockUpdate).toHaveBeenCalledWith(expect.objectContaining({ reply: "답변", status: "resolved" }));
        expect(mockSendPush).not.toHaveBeenCalled();
    });

    it("이메일이 없으면 메일을 보내지 않고 none 으로 알린다", async () => {
        mockGet.mockResolvedValue({ exists: true, data: () => ({ ...inquiry, userEmail: "  " }) });
        jest.spyOn(console, "warn").mockImplementation(() => {});

        await expect(call(request("답변"))).resolves.toEqual({ success: true, channel: "none" });

        expect(mockSendInquiryEmail).not.toHaveBeenCalled();
        expect(mockSendPush).not.toHaveBeenCalled();
        expect(mockCreateInApp).not.toHaveBeenCalled();
    });
});
