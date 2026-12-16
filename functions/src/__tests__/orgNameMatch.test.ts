/**
 * isOrgNameMatch — 기관 신청 자동 승인의 기관명 대조 규칙.
 *
 * 예전 규칙("한쪽이 다른 쪽을 포함하면 일치")은 "복지" 같은 짧은 신청명이 남의 서류와 일치로
 * 판정돼 고유번호 선점·사칭 자동 승인이 가능했다. 법인격 표기를 뗀 핵심명 기준으로, 부분일치는
 * 최소 길이·길이 비율을 만족할 때만 인정한다.
 */
jest.mock("firebase-admin/storage", () => ({ getStorage: jest.fn() }));
const mockGenerateAiText = jest.fn();
jest.mock("../utils/aiText", () => ({
    ...jest.requireActual("../utils/aiText"),
    generateAiText: (...a: unknown[]) => mockGenerateAiText(...a),
}));

import {
    analyzeOrgDocument,
    coreOrgName,
    isOrgNameMatch,
    ORG_DOCUMENT_RESPONSE_SCHEMA,
    OrgDocumentOcrParseError,
} from "../utils/orgDocumentOcr";

describe("coreOrgName — 법인격 표기·공백·구두점 제거", () => {
    it.each([
        ["사회복지법인 행복복지관", "행복복지관"],
        ["(복)행복복지관", "행복복지관"],
        ["사단법인 한국장애인복지협회", "한국장애인복지협회"],
        ["(사)한국장애인복지협회", "한국장애인복지협회"],
        ["㈔한국장애인복지협회", "한국장애인복지협회"],
        ["재단법인 하늘재단", "하늘재단"],
        ["(재단법인) 하늘재단", "하늘재단"],
        ["행복 복지관", "행복복지관"],
    ])("%s → %s", (input, expected) => {
        expect(coreOrgName(input)).toBe(expected);
    });
});

describe("isOrgNameMatch", () => {
    it("핵심명이 같으면 법인격 표기·공백 차이와 무관하게 일치", () => {
        expect(isOrgNameMatch("행복복지관", "사회복지법인 행복복지관")).toBe(true);
        expect(isOrgNameMatch("(사)한국장애인복지협회", "사단법인 한국장애인복지협회")).toBe(true);
        expect(isOrgNameMatch("Happy Center", "happycenter")).toBe(true);
    });

    it("짧은 신청명(4자 미만)은 남의 서류 이름에 포함돼도 일치가 아니다", () => {
        expect(isOrgNameMatch("복지", "사단법인 한국장애인복지협회")).toBe(false);
        expect(isOrgNameMatch("장애인", "한국장애인")).toBe(false);
    });

    it("길이 비율이 0.7 미만인 부분일치는 일치가 아니다", () => {
        // 9자 vs 15자 = 0.6
        expect(isOrgNameMatch("한국장애인복지협회", "한국장애인복지협회서울지부")).toBe(false);
        // 신청명이 더 긴 경우도 같다
        expect(isOrgNameMatch("한국장애인복지협회서울지부", "한국장애인복지협회")).toBe(false);
    });

    it("길이·비율을 모두 만족하는 부분일치는 인정한다", () => {
        // 7자 vs 9자 ≈ 0.78
        expect(isOrgNameMatch("행복나눔복지관", "행복나눔복지관분관")).toBe(true);
    });

    it("포함 관계가 아니면 길이가 비슷해도 일치가 아니다", () => {
        expect(isOrgNameMatch("행복나눔복지관", "희망나눔복지관")).toBe(false);
    });

    it("법인격 표기만 있는 이름은 비교할 핵심이 없어 일치가 아니다", () => {
        expect(isOrgNameMatch("사단법인", "사단법인")).toBe(false);
        expect(isOrgNameMatch("", "행복복지관")).toBe(false);
    });
});

describe("analyzeOrgDocument — nameMatch 가 isOrgNameMatch 를 따른다", () => {
    async function analyzeWith(extractedName: string, orgName: string) {
        mockGenerateAiText.mockResolvedValue({
            provider: "claude",
            text: JSON.stringify({
                documentType: "고유번호증",
                documentCategory: "고유번호증",
                entityType: "비영리",
                legible: true,
                uniqueNumber: "123-82-12345",
                extractedName,
                address: "주소",
            }),
        });
        jest.spyOn(console, "log").mockImplementation(() => undefined);
        return analyzeOrgDocument("BASE64", "image/jpeg", orgName, { anthropic: "a", gemini: "g" });
    }

    afterEach(() => jest.restoreAllMocks());

    it("짧은 신청명은 남의 서류와 일치로 보지 않아 aiVerified 도 false", async () => {
        const r = await analyzeWith("사단법인 한국장애인복지협회", "복지");
        expect(r.nameMatch).toBe(false);
        expect(r.aiVerified).toBe(false);
    });

    it("법인격 표기만 다르면 일치", async () => {
        const r = await analyzeWith("사회복지법인 행복복지관", "행복복지관");
        expect(r.nameMatch).toBe(true);
        expect(r.aiVerified).toBe(true);
    });

    it("해석할 수 없는 응답은 '판독 불가'가 아니라 OCR 실패로 던진다 (정상 신청이 거부되지 않게)", async () => {
        mockGenerateAiText.mockResolvedValue({ provider: "gemini", text: "판독 결과를 정리하지 못했습니다" });
        jest.spyOn(console, "error").mockImplementation(() => undefined);
        await expect(
            analyzeOrgDocument("BASE64", "image/jpeg", "행복복지관", { anthropic: "a", gemini: "g" }),
        ).rejects.toBeInstanceOf(OrgDocumentOcrParseError);
    });

    it("자동 승인을 가르는 판독이라 정확도 등급(quality)으로 서류와 키를 넘긴다", async () => {
        await analyzeWith("행복복지관", "행복복지관");
        expect(mockGenerateAiText).toHaveBeenCalledWith(expect.objectContaining({
            tier: "quality",
            keys: { anthropic: "a", gemini: "g" },
            parts: expect.arrayContaining([{ inlineData: { mimeType: "image/jpeg", data: "BASE64" } }]),
            jsonSchema: ORG_DOCUMENT_RESPONSE_SCHEMA,
            geminiConfig: { responseMimeType: "application/json" },
        }));
        // Claude 답이 JSON 이 아니면 Gemini 로 넘기도록 accept 를 건다
        const { accept } = mockGenerateAiText.mock.calls[0][0] as { accept: (t: string) => boolean };
        expect(accept('{"legible": true}')).toBe(true);
        expect(accept("설명문")).toBe(false);
    });
});
