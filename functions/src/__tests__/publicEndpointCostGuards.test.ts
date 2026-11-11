/**
 * 비로그인 공개 콜러블의 비용 방어 — submitOrgApplication(OCR) · submitPublicFeedback(→ Gemini 초안).
 *
 * 무엇을 고정하는가:
 *   - submitOrgApplication: 허용 MIME 밖이면 OCR 전에 거부, IP 상한, 일일 OCR 캡 초과 건에
 *     ocrSkippedReason 표시(트리거가 OCR 을 대신 돌리지 않게 — autoApproveOrgApplication.test 참고).
 *   - submitPublicFeedback: 본문 2000자 상한, IP 상한.
 */
import { HttpsError, type CallableRequest } from "firebase-functions/v2/https";

const mockCheckRateLimitByUid = jest.fn();
const mockCheckRateLimitByIp = jest.fn();
jest.mock("../utils/rateLimit", () => ({
    checkRateLimitByUid: (...a: unknown[]) => mockCheckRateLimitByUid(...a),
    checkRateLimitByIp: (...a: unknown[]) => mockCheckRateLimitByIp(...a),
    clientIpOf: jest.requireActual("../utils/rateLimit").clientIpOf,
}));

const mockOrgSet = jest.fn().mockResolvedValue(undefined);
const mockFeedbackAdd = jest.fn().mockResolvedValue({ id: "fb-1" });
jest.mock("firebase-admin/firestore", () => ({
    getFirestore: () => ({
        collection: (name: string) => ({
            doc: () => ({ id: "org-new", set: mockOrgSet }),
            add: name === "feedbacks" ? mockFeedbackAdd : jest.fn(),
        }),
    }),
    FieldValue: { serverTimestamp: () => ({ __ts: true }) },
}));
const mockFileSave = jest.fn().mockResolvedValue(undefined);
jest.mock("firebase-admin/storage", () => ({
    getStorage: () => ({ bucket: () => ({ file: () => ({ save: mockFileSave }) }) }),
}));
jest.mock("firebase-functions/params", () => ({
    defineSecret: () => ({ value: () => "test-key" }),
}));

const mockAnalyze = jest.fn();
jest.mock("../utils/orgDocumentOcr", () => ({
    analyzeOrgDocument: (...a: unknown[]) => mockAnalyze(...a),
}));
jest.mock("../utils/helpers", () => ({
    log: jest.fn(),
    wrapHandler: (_name: string, fn: unknown) => fn,
}));

import { submitOrgApplication } from "../api/submitOrgApplication";
import { submitPublicFeedback } from "../api/submitPublicFeedback";

type Runnable = { run: (req: unknown) => Promise<unknown> };
const callOrgApp = (data: Record<string, unknown>, ip = "1.2.3.4") =>
    (submitOrgApplication as unknown as Runnable).run({
        data,
        rawRequest: { ip, headers: {} },
    } as unknown as CallableRequest);
const callFeedback = (data: Record<string, unknown>, ip = "1.2.3.4") =>
    (submitPublicFeedback as unknown as Runnable).run({
        data,
        rawRequest: { ip, headers: {} },
    } as unknown as CallableRequest);

const validApplication = (overrides: Record<string, unknown> = {}) => ({
    orgName: "행복복지관",
    applicantName: "홍길동",
    applicantEmail: "a@example.com",
    applicantPhone: "010-0000-0000",
    message: "",
    imageBase64: Buffer.from("fake-image").toString("base64"),
    imageMimeType: "image/jpeg",
    ...overrides,
});

const reviewOcr = {
    documentType: "고유번호증",
    documentCategory: "고유번호증",
    entityType: "비영리",
    legible: true,
    uniqueNumber: null,
    extractedName: "다른기관",
    nameMatch: false,
    address: null,
    aiVerified: false,
    raw: "{}",
};

async function expectHttpsError(p: Promise<unknown>, code: string) {
    const err = await p.then(() => null, (e: unknown) => e);
    expect(err).toBeInstanceOf(HttpsError);
    expect((err as HttpsError).code).toBe(code);
}

beforeEach(() => {
    jest.clearAllMocks();
    mockCheckRateLimitByUid.mockResolvedValue(undefined);
    mockCheckRateLimitByIp.mockResolvedValue(false);
    mockAnalyze.mockResolvedValue(reviewOcr);
});

describe("submitOrgApplication — 비용 방어", () => {
    it("허용하지 않는 MIME 은 OCR·업로드 전에 거부한다", async () => {
        await expectHttpsError(callOrgApp(validApplication({ imageMimeType: "image/svg+xml" })), "invalid-argument");
        expect(mockAnalyze).not.toHaveBeenCalled();
        expect(mockFileSave).not.toHaveBeenCalled();
    });

    it.each(["image/jpeg", "image/png", "image/webp", "application/pdf"])("%s 는 받는다", async (mime) => {
        await callOrgApp(validApplication({ imageMimeType: mime }));
        expect(mockOrgSet).toHaveBeenCalledTimes(1);
    });

    it("IP 상한을 넘으면 OCR 전에 resource-exhausted", async () => {
        mockCheckRateLimitByIp.mockResolvedValue(true);
        await expectHttpsError(callOrgApp(validApplication()), "resource-exhausted");
        expect(mockCheckRateLimitByIp).toHaveBeenCalledWith("submitOrgApplication", "1.2.3.4", 10, 3600);
        expect(mockAnalyze).not.toHaveBeenCalled();
    });

    it("IP 를 알 수 없으면 IP 상한은 건너뛴다(공용 버킷으로 정상 사용자를 막지 않는다)", async () => {
        await (submitOrgApplication as unknown as Runnable).run({
            data: validApplication(),
            rawRequest: { headers: {} },
        });
        expect(mockCheckRateLimitByIp).not.toHaveBeenCalled();
        expect(mockOrgSet).toHaveBeenCalledTimes(1);
    });

    it("일일 OCR 캡을 넘으면 OCR 없이 접수하되 ocrSkippedReason 을 남긴다", async () => {
        mockCheckRateLimitByUid.mockImplementation(async (name: string) => {
            if (name === "submitOrgApplicationOcr") throw new HttpsError("resource-exhausted", "cap");
        });

        await callOrgApp(validApplication());

        expect(mockAnalyze).not.toHaveBeenCalled();
        const saved = mockOrgSet.mock.calls[0][0];
        expect(saved.ocrSkippedReason).toBe("daily_cap");
        expect(saved.aiVerifyDetail).toBeUndefined();
    });

    it("OCR 을 정상 수행한 건에는 ocrSkippedReason 을 남기지 않는다", async () => {
        await callOrgApp(validApplication());

        const saved = mockOrgSet.mock.calls[0][0];
        expect(saved.ocrSkippedReason).toBeUndefined();
        expect(saved.aiVerifyDetail).toBeDefined();
    });
});

describe("submitPublicFeedback — 비용 방어", () => {
    const valid = (overrides: Record<string, unknown> = {}) => ({
        userName: "홍길동",
        userEmail: "a@example.com",
        message: "문의합니다",
        ...overrides,
    });

    it("본문이 2000자를 넘으면 저장하지 않는다", async () => {
        await expectHttpsError(callFeedback(valid({ message: "가".repeat(2001) })), "invalid-argument");
        expect(mockFeedbackAdd).not.toHaveBeenCalled();
    });

    it("2000자까지는 받는다", async () => {
        await callFeedback(valid({ message: "가".repeat(2000) }));
        expect(mockFeedbackAdd).toHaveBeenCalledTimes(1);
    });

    it("IP 상한을 넘으면 저장하지 않는다", async () => {
        mockCheckRateLimitByIp.mockResolvedValue(true);
        await expectHttpsError(callFeedback(valid()), "resource-exhausted");
        expect(mockCheckRateLimitByIp).toHaveBeenCalledWith("submitPublicFeedback", "1.2.3.4", 10, 3600);
        expect(mockFeedbackAdd).not.toHaveBeenCalled();
    });
});
