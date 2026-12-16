/**
 * parseDraftResponse — 피드백 답변 초안 AI 응답 해석.
 *
 * PR #138 리뷰: 예전에는 해석 실패를 빈 초안으로 바꿔, 트리거는 인사말만 있는 초안을 저장하고
 * 재생성은 기존 초안을 빈 초안으로 덮어썼다. 이제 해석 실패·빈 초안은 null 이다.
 */
import { DRAFT_RESPONSE_SCHEMA, isUsableDraftResponse, parseDraftResponse } from "../utils/feedbackDraftResponse";

describe("parseDraftResponse", () => {
    it("정상 응답", () => {
        expect(parseDraftResponse('{"faqId": "app-install", "confidence": 0.85, "draft": " 초안 "}')).toEqual({
            faqId: "app-install",
            confidence: 0.85,
            draft: "초안",
        });
    });

    it("faqId 가 null 이거나 빠지면 null, confidence 가 숫자가 아니면 0", () => {
        expect(parseDraftResponse('{"faqId": null, "confidence": "높음", "draft": "초안"}')).toEqual({
            faqId: null,
            confidence: 0,
            draft: "초안",
        });
    });

    it("옛 응답 형식(faqIndex)도 읽는다", () => {
        expect(parseDraftResponse('{"faqIndex": "a", "confidence": 1, "draft": "초안"}')?.faqId).toBe("a");
    });

    it.each([
        ["JSON 아님", "죄송합니다"],
        ["초안 비어 있음", '{"faqId": null, "confidence": 0, "draft": "  "}'],
        ["초안 빠짐", '{"faqId": null, "confidence": 0}'],
    ])("%s → null", (_label, text) => {
        expect(parseDraftResponse(text)).toBeNull();
        expect(isUsableDraftResponse(text)).toBe(false);
    });
});

describe("DRAFT_RESPONSE_SCHEMA", () => {
    it("structured outputs 요구 사항 — 모든 속성 required, additionalProperties:false", () => {
        const schema = DRAFT_RESPONSE_SCHEMA as { properties: Record<string, unknown>; required: string[] };
        expect(schema.required.sort()).toEqual(Object.keys(schema.properties).sort());
        expect(DRAFT_RESPONSE_SCHEMA.additionalProperties).toBe(false);
    });
});
