/**
 * aiText — 앱이 AI 를 부르는 단일 창구. Claude 가 기본, Gemini 는 예비다(2026-12-16 결정).
 *
 * ## 왜 이렇게 나눴는가
 *
 * - **기능별 모델**: 'AI에게 묻기'는 매번 FAQ 전체(약 1만 토큰)를 싣고 사용자가 답을 기다리므로
 *   싸고 빠른 Haiku(`fast`). 피드백 답변 초안은 말투 품질이, 기관 서류 OCR 은 자동 승인을 가르는
 *   판독 정확도가 중요하고 건수가 적어 Sonnet(`quality`). Opus 는 셋 다 과하다(비용 40배·느림).
 * - **예비 처리**: Claude 가 어떤 이유로든 답을 못 주면(장애·한도·키 없음·거절·지원하지 않는 파일
 *   형식) 같은 입력으로 Gemini 를 부른다. 두 번째 호출까지 실패해야 호출자에게 오류가 간다.
 * - **사고(thinking) 끔**: 셋 다 짧은 판독·작성이라 Gemini flash-lite 시절처럼 바로 답하게 한다.
 *   Haiku 5.5 는 `{type: "disabled"}`, Sonnet 5.5 는 disabled 가 400 이라 `{type: "between_tools"}`
 *   (도구가 없으면 사고하지 않는다). 둘 다 effort `high` 이하에서만 받으며, 기본값이 그 범위다.
 * - **샘플링 값 없음**: Haiku 5.5·Sonnet 5.5 는 `temperature` 등 기본값이 아닌 샘플링 값을 400 으로
 *   거절한다. Gemini 예비 호출에만 예전 설정을 그대로 넘긴다.
 *
 * 입력 형식은 Gemini 의 parts(`{text}` / `{inlineData}`)를 그대로 쓴다 — 기존 호출부와
 * `loadFeedbackImageParts` 가 이미 이 모양이라, Claude 용으로는 여기서만 바꿔 싣는다.
 */
import Anthropic from "@anthropic-ai/sdk";
import { createGeminiClient } from "./gemini";

/** 기능 등급 → Claude 모델. */
export const CLAUDE_MODELS = {
    fast: "claude-haiku-5-5",
    quality: "claude-sonnet-5-5",
} as const;

export type AiTier = keyof typeof CLAUDE_MODELS;

/** 예비 Gemini 모델 — Claude 로 옮기기 전까지 세 기능이 모두 쓰던 모델. */
export const GEMINI_FALLBACK_MODEL = "gemini-3.1-flash-lite";

export type AiPart =
    | { text: string }
    | { inlineData: { data: string; mimeType: string } };

export interface AiKeys {
    anthropic: string;
    gemini: string;
}

export interface AiTextRequest {
    /** 로그 접두어. 예: "[askAI]" */
    label: string;
    tier: AiTier;
    parts: AiPart[];
    /** Claude 응답 최대 토큰. */
    maxTokens: number;
    keys: AiKeys;
    /**
     * Claude 한 번 시도의 제한 시간과 재시도 횟수. 함수 제한 시간 안에 Gemini 예비 호출이 들어갈
     * 여유를 남기도록 호출부마다 정한다.
     */
    claude: { timeoutMs: number; maxRetries: number };
    /** Gemini 예비 호출에만 넘기는 설정(예전 동작 유지용). */
    geminiConfig?: { maxOutputTokens?: number; temperature?: number; responseMimeType?: string };
}

export interface AiTextResult {
    text: string;
    provider: "claude" | "gemini";
}

/** Claude 이미지 블록이 받는 형식. HEIC 등은 Gemini 로 넘긴다. */
const CLAUDE_IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/gif", "image/webp"]);

/** Claude 에 실을 수 없는 입력 — 오류가 아니라 Gemini 로 넘기는 신호. */
export class UnsupportedForClaudeError extends Error {}

/** Claude 가 정상 답을 주지 않은 경우(거절·빈 응답). */
export class ClaudeNoAnswerError extends Error {}

/** Gemini parts → Claude content 블록. 지원하지 않는 형식이면 UnsupportedForClaudeError. */
export function toClaudeContent(parts: AiPart[]): Anthropic.ContentBlockParam[] {
    return parts.map((part): Anthropic.ContentBlockParam => {
        if ("text" in part) return { type: "text", text: part.text };
        const { data, mimeType } = part.inlineData;
        if (mimeType === "application/pdf") {
            return { type: "document", source: { type: "base64", media_type: "application/pdf", data } };
        }
        if (CLAUDE_IMAGE_TYPES.has(mimeType)) {
            return {
                type: "image",
                source: {
                    type: "base64",
                    media_type: mimeType as "image/jpeg" | "image/png" | "image/gif" | "image/webp",
                    data,
                },
            };
        }
        throw new UnsupportedForClaudeError(`지원하지 않는 첨부 형식: ${mimeType}`);
    });
}

/** 등급별 사고 설정 — 위 머리말 '사고(thinking) 끔' 참고. */
export function thinkingFor(tier: AiTier): Anthropic.ThinkingConfigParam {
    return tier === "fast" ? { type: "disabled" } : { type: "between_tools" };
}

async function callClaude(req: AiTextRequest): Promise<string> {
    const apiKey = req.keys.anthropic.trim();
    if (!apiKey) throw new UnsupportedForClaudeError("ANTHROPIC_API_KEY 가 비어 있음");

    const content = toClaudeContent(req.parts);
    const client = new Anthropic({
        apiKey,
        timeout: req.claude.timeoutMs,
        maxRetries: req.claude.maxRetries,
    });
    const response = await client.messages.create({
        model: CLAUDE_MODELS[req.tier],
        max_tokens: req.maxTokens,
        thinking: thinkingFor(req.tier),
        messages: [{ role: "user", content }],
    });

    if (response.stop_reason === "refusal") {
        const category = response.stop_details?.category ?? "unknown";
        throw new ClaudeNoAnswerError(`응답 거절(category=${category})`);
    }
    const text = response.content
        .map((block) => (block.type === "text" ? block.text : ""))
        .join("")
        .trim();
    if (!text) throw new ClaudeNoAnswerError(`빈 응답(stop_reason=${response.stop_reason})`);
    return text;
}

async function callGemini(req: AiTextRequest): Promise<string> {
    const ai = createGeminiClient(req.keys.gemini);
    const response = await ai.models.generateContent({
        model: GEMINI_FALLBACK_MODEL,
        contents: [{ role: "user", parts: req.parts }],
        ...(req.geminiConfig ? { config: req.geminiConfig } : {}),
    });
    return response.text?.trim() || "";
}

/** 로그용 실패 사유 — 요청 본문(개인정보가 섞일 수 있음)은 싣지 않는다. */
function describeFailure(err: unknown): string {
    if (err instanceof Anthropic.APIError) return `${err.constructor.name}(status=${err.status ?? "없음"})`;
    if (err instanceof Error) return err.message;
    return String(err);
}

/**
 * Claude 로 답을 만들고, 실패하면 Gemini 로 대신 만든다.
 * Gemini 까지 실패하면 그 오류를 그대로 던진다(호출부의 기존 오류 처리가 받는다).
 */
export async function generateAiText(req: AiTextRequest): Promise<AiTextResult> {
    try {
        const text = await callClaude(req);
        return { text, provider: "claude" };
    } catch (err) {
        console.warn(`${req.label} Claude 실패 → Gemini 로 대신 처리: ${describeFailure(err)}`);
    }
    const text = await callGemini(req);
    return { text, provider: "gemini" };
}
