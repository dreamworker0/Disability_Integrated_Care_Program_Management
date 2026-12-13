/**
 * ocrDocument 호출 권한·비용 상한 회귀 테스트
 *
 * 2026-12-13 보안 점검: imageBase64 직접 판독 경로는 로그인 여부만 확인해서, 기관에 속하지 않은
 * 아무 구글 계정이나 계정당 분당 3회씩 Gemini 멀티모달 호출을 태울 수 있었다. 전체 상한도 없었다.
 * 화면에서 이 함수를 부르는 곳은 superAdmin 신청 관리(storagePath)뿐이다.
 */
const mockCheckRateLimitByUid = jest.fn();
const mockAnalyze = jest.fn();
const mockDownload = jest.fn();

jest.mock("firebase-functions/params", () => ({
    defineSecret: () => ({ value: () => "test-key" }),
}));
jest.mock("../utils/rateLimit", () => ({
    checkRateLimitByUid: (...a: unknown[]) => mockCheckRateLimitByUid(...a),
}));
jest.mock("../utils/orgDocumentOcr", () => ({
    analyzeOrgDocument: (...a: unknown[]) => mockAnalyze(...a),
    downloadFileAsBase64: (...a: unknown[]) => mockDownload(...a),
}));

import { ocrDocument, OCR_DOCUMENT_DAILY_MAX } from "../api/ocrDocument";

type Runnable = { run: (req: unknown) => Promise<unknown> };
const call = (data: unknown, token: Record<string, unknown> | null) =>
    (ocrDocument as unknown as Runnable).run({
        data,
        auth: token ? { uid: "u1", token } : undefined,
        rawRequest: { headers: {} },
    });

async function errorOf(p: Promise<unknown>): Promise<{ code?: string }> {
    try {
        await p;
    } catch (e) {
        return e as { code?: string };
    }
    throw new Error("거부되지 않았다");
}

const IMAGE = Buffer.from("img").toString("base64");

beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(console, "error").mockImplementation(() => undefined);
    mockCheckRateLimitByUid.mockResolvedValue(undefined);
    mockAnalyze.mockResolvedValue({ nameMatch: true });
    mockDownload.mockResolvedValue({ base64: IMAGE, mimeType: "image/jpeg" });
});

afterEach(() => {
    jest.restoreAllMocks();
});

describe("ocrDocument — imageBase64 직접 판독은 superAdmin 만", () => {
    it.each([
        ["기관 없는 계정", { role: "employee", orgId: null }],
        ["직원", { role: "employee", orgId: "org-a" }],
        ["기관 관리자", { role: "admin", orgId: "org-a" }],
    ])("%s 은(는) 거부되고 Gemini 를 부르지 않는다", async (_label, token) => {
        const err = await errorOf(call({ imageBase64: IMAGE, mimeType: "image/jpeg" }, token));
        expect(err.code).toBe("permission-denied");
        expect(mockAnalyze).not.toHaveBeenCalled();
        // 거부된 요청은 상한 카운터도 소모하지 않는다
        expect(mockCheckRateLimitByUid).not.toHaveBeenCalled();
    });

    it("superAdmin 은 판독할 수 있다", async () => {
        await call({ imageBase64: IMAGE, mimeType: "image/jpeg", orgName: "행복" }, { role: "superAdmin" });
        expect(mockAnalyze).toHaveBeenCalledTimes(1);
    });

    it("허용하지 않는 형식(text/html 등)은 superAdmin 이어도 invalid-argument", async () => {
        const err = await errorOf(call({ imageBase64: IMAGE, mimeType: "text/html" }, { role: "superAdmin" }));
        expect(err.code).toBe("invalid-argument");
        expect(mockAnalyze).not.toHaveBeenCalled();
    });

    it("로그인하지 않으면 unauthenticated", async () => {
        const err = await errorOf(call({ imageBase64: IMAGE }, null));
        expect(err.code).toBe("unauthenticated");
    });
});

describe("ocrDocument — 함수 전체 하루 상한", () => {
    it("사용자별 분당 상한과 함께 전체 하루 상한을 실패 시 거부(failClosed)로 확인한다", async () => {
        await call({ storagePath: "organizations/org-a/uniqueNumberImage.jpg" }, { role: "superAdmin" });

        expect(mockCheckRateLimitByUid).toHaveBeenCalledWith(
            "ocrDocumentDaily", "__global__", OCR_DOCUMENT_DAILY_MAX, 86400, { failClosed: true },
        );
    });

    it("전체 상한을 넘으면 Gemini 를 부르지 않는다", async () => {
        mockCheckRateLimitByUid.mockImplementation(async (name: string) => {
            if (name === "ocrDocumentDaily") throw Object.assign(new Error("exhausted"), { code: "resource-exhausted" });
        });

        const err = await errorOf(call({ storagePath: "organizations/org-a/uniqueNumberImage.jpg" }, { role: "superAdmin" }));
        expect(err.code).toBe("resource-exhausted");
        expect(mockAnalyze).not.toHaveBeenCalled();
    });

    it("기관 관리자는 자기 기관 증빙을 storagePath 로 판독할 수 있다(기존 동작 유지)", async () => {
        await call({ storagePath: "organizations/org-a/uniqueNumberImage.jpg" }, { role: "admin", orgId: "org-a" });
        expect(mockAnalyze).toHaveBeenCalledTimes(1);
    });
});
