/**
 * sendFeedbackReply 단위 테스트 — 답변의 마크다운 처리.
 *
 * 운영자 답변 칸에 서식 단추가 생겨 답변이 마크다운으로 저장된다. 그래서 못 박는 것:
 *  1. 푸시 알림 미리보기는 서식을 못 그리므로 기호(**, #, >, [](...))를 걷은 한 줄 평문을 80자로 자른다
 *  2. 앱 안 알림과 피드백 문서에는 원문(마크다운)을 그대로 저장한다 — 알림함이 서식대로 그린다
 */
type CallHandler = (request: unknown) => Promise<{ success: boolean }>;

const mockGet = jest.fn();
const mockUpdate = jest.fn();
const mockSendPush = jest.fn();
const mockCreateInApp = jest.fn();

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
        onCall: (_opts: unknown, handler: CallHandler) => handler,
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

import { sendFeedbackReply, buildReplyPushPreview } from "../utils/sendFeedbackReply";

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
        await expect(call(request(`  ${reply}  `))).resolves.toEqual({ success: true });

        expect(mockUpdate).toHaveBeenCalledWith(expect.objectContaining({ reply, status: "resolved" }));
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
});
