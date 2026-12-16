/**
 * feedbackDraftResponse — 피드백 답변 초안 AI 응답의 형식과 해석.
 *
 * generateFeedbackDraft(트리거)와 regenerateFeedbackDraft(콜러블)가 같은 형식을 쓰므로 한 곳에 둔다.
 * Claude 에는 DRAFT_RESPONSE_SCHEMA 로 형식을 강제하고, 해석은 parseDraftResponse 하나로 한다.
 */
import { parseJsonObject } from "./aiText";

/** Claude structured outputs 스키마. 모든 속성 required + additionalProperties:false 가 요구 사항이다. */
export const DRAFT_RESPONSE_SCHEMA: Record<string, unknown> = {
    type: "object",
    properties: {
        faqId: { anyOf: [{ type: "string" }, { type: "null" }] },
        confidence: { type: "number" },
        draft: { type: "string" },
    },
    required: ["faqId", "confidence", "draft"],
    additionalProperties: false,
};

export interface DraftResponse {
    faqId: string | null;
    confidence: number;
    draft: string;
}

/**
 * AI 응답 → 초안. JSON 이 아니거나 초안 본문이 비어 있으면 null.
 * (예전에는 해석 실패를 빈 초안으로 바꿔 저장해, 인사말만 있는 초안이 남거나 기존 초안을 덮어썼다.)
 */
export function parseDraftResponse(text: string): DraftResponse | null {
    const parsed = parseJsonObject(text);
    if (!parsed) return null;
    const draft = typeof parsed.draft === "string" ? parsed.draft.trim() : "";
    if (!draft) return null;
    const faqId = parsed.faqId ?? parsed.faqIndex ?? null; // faqIndex: 옛 응답 형식 하위호환
    return {
        faqId: typeof faqId === "string" && faqId ? faqId : null,
        confidence: typeof parsed.confidence === "number" ? parsed.confidence : 0,
        draft,
    };
}

/** generateAiText 의 accept — Claude 답이 쓸 수 있는 초안인지. */
export const isUsableDraftResponse = (text: string): boolean => parseDraftResponse(text) !== null;
