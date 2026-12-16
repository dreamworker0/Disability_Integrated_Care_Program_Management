/**
 * generateAiText — Claude 가 기본, 실패하면 Gemini 가 대신 답한다(2026-12-16).
 *
 * 지켜야 할 것:
 *   - 등급별 모델(fast=Haiku, quality=Sonnet)과 사고 끔 설정. Haiku 5.5·Sonnet 5.5 는 기본값이 아닌
 *     샘플링 값(temperature)을 400 으로 거절하므로 Claude 요청에 실리면 안 된다.
 *   - Claude 가 답을 못 주는 모든 경우(키 없음·지원하지 않는 첨부·API 오류·거절·빈 응답)에 Gemini 로
 *     넘어가고, Gemini 에는 예전 설정이 그대로 간다.
 *   - 실패 로그에 요청 본문(직원이 이용자 정보를 적을 수 있음)을 싣지 않는다.
 *   - (PR #138 리뷰) JSON 을 받아야 하는 호출은 Claude 에 형식을 강제하고, 형식이 어긋나거나 잘린 답은
 *     Gemini 로 넘긴다. Claude 는 재시도하지 않고, Gemini 에도 시간 상한을 둔다.
 */
const mockCreate = jest.fn();
const mockCtorArgs: unknown[] = [];
const mockGeminiGenerate = jest.fn();

jest.mock("@anthropic-ai/sdk", () => {
    class APIError extends Error {
        status: number | undefined;
        constructor(status?: number, message?: string) {
            super(message);
            this.status = status;
        }
    }
    class Anthropic {
        static APIError = APIError;
        messages = { create: (...a: unknown[]) => mockCreate(...a) };
        constructor(opts: unknown) {
            mockCtorArgs.push(opts);
        }
    }
    return { __esModule: true, default: Anthropic };
});
jest.mock("../utils/gemini", () => ({
    createGeminiClient: () => ({ models: { generateContent: (...a: unknown[]) => mockGeminiGenerate(...a) } }),
}));

import Anthropic from "@anthropic-ai/sdk";
import {
    AiTextRequest,
    CLAUDE_MODELS,
    GEMINI_FALLBACK_MODEL,
    generateAiText,
    parseJsonObject,
    toClaudeContent,
} from "../utils/aiText";

const SECRET_PROMPT = "홍길동 이용자의 장애 정보";

function request(overrides: Partial<AiTextRequest> = {}): AiTextRequest {
    return {
        label: "[t]",
        tier: "fast",
        parts: [{ text: SECRET_PROMPT }],
        maxTokens: 500,
        keys: { anthropic: " a-key\n", gemini: "g-key" },
        claude: { timeoutMs: 12_000 },
        gemini: { timeoutMs: 14_000 },
        geminiConfig: { maxOutputTokens: 500, temperature: 0.3 },
        ...overrides,
    };
}

const claudeAnswer = (text: string, stop_reason = "end_turn") => ({
    stop_reason,
    content: [{ type: "text", text }],
});

let warn: jest.SpyInstance;

beforeEach(() => {
    mockCreate.mockReset();
    mockGeminiGenerate.mockReset().mockResolvedValue({ text: " 제미나이 답 " });
    mockCtorArgs.length = 0;
    warn = jest.spyOn(console, "warn").mockImplementation(() => undefined);
});

afterEach(() => warn.mockRestore());

describe("Claude 가 답하면 Gemini 를 부르지 않는다", () => {
    it("fast 등급은 Haiku · 사고 끔, temperature 를 싣지 않는다", async () => {
        mockCreate.mockResolvedValue(claudeAnswer(" 클로드 답 "));

        await expect(generateAiText(request())).resolves.toEqual({ text: "클로드 답", provider: "claude" });

        const params = mockCreate.mock.calls[0][0];
        expect(params).toEqual({
            model: CLAUDE_MODELS.fast,
            max_tokens: 500,
            thinking: { type: "disabled" },
            messages: [{ role: "user", content: [{ type: "text", text: SECRET_PROMPT }] }],
        });
        expect(params).not.toHaveProperty("temperature");
        // SDK 는 타임아웃도 재시도한다 — 재시도를 켜면 Claude 단계가 두 배로 늘어 Gemini 몫을 먹는다.
        expect(mockCtorArgs[0]).toEqual({ apiKey: "a-key", timeout: 12_000, maxRetries: 0 });
        expect(mockGeminiGenerate).not.toHaveBeenCalled();
    });

    it("quality 등급은 Sonnet · between_tools (Sonnet 5.5 는 disabled 를 거절한다)", async () => {
        mockCreate.mockResolvedValue(claudeAnswer("답"));

        await generateAiText(request({ tier: "quality" }));

        expect(mockCreate.mock.calls[0][0]).toMatchObject({
            model: CLAUDE_MODELS.quality,
            thinking: { type: "between_tools" },
        });
    });

    it("jsonSchema 가 있으면 structured outputs 로 형식을 강제한다", async () => {
        const schema = { type: "object", properties: {}, required: [], additionalProperties: false };
        mockCreate.mockResolvedValue(claudeAnswer("{}"));

        await generateAiText(request({ jsonSchema: schema }));

        expect(mockCreate.mock.calls[0][0].output_config).toEqual({ format: { type: "json_schema", schema } });
    });

    it("jsonSchema 가 없으면 output_config 를 보내지 않는다", async () => {
        mockCreate.mockResolvedValue(claudeAnswer("답"));
        await generateAiText(request());
        expect(mockCreate.mock.calls[0][0]).not.toHaveProperty("output_config");
    });
});

describe("Claude 가 답을 못 주면 Gemini 가 같은 입력으로 대신 답한다", () => {
    async function expectGeminiFallback(req: AiTextRequest = request()) {
        await expect(generateAiText(req)).resolves.toEqual({ text: "제미나이 답", provider: "gemini" });
        expect(mockGeminiGenerate).toHaveBeenCalledWith({
            model: GEMINI_FALLBACK_MODEL,
            contents: [{ role: "user", parts: req.parts }],
            config: { ...req.geminiConfig, abortSignal: expect.any(AbortSignal) },
        });
        // 실패 로그에 요청 본문이 실리지 않는다
        for (const call of warn.mock.calls) {
            expect(String(call[0])).not.toContain(SECRET_PROMPT);
        }
    }

    it("API 오류", async () => {
        mockCreate.mockRejectedValue(new Anthropic.APIError(529 as never, "overloaded" as never, undefined as never, undefined as never));
        await expectGeminiFallback();
        expect(warn).toHaveBeenCalledWith(expect.stringContaining("status=529"));
    });

    it("거절(refusal)", async () => {
        mockCreate.mockResolvedValue({ ...claudeAnswer(""), stop_reason: "refusal", stop_details: { category: "cyber" } });
        await expectGeminiFallback();
        expect(warn).toHaveBeenCalledWith(expect.stringContaining("category=cyber"));
    });

    it("빈 응답", async () => {
        mockCreate.mockResolvedValue(claudeAnswer("   "));
        await expectGeminiFallback();
    });

    it("max_tokens 로 잘린 응답 — JSON 이면 깨져 있고 글이면 중간에서 끊긴다", async () => {
        mockCreate.mockResolvedValue(claudeAnswer('{"draft": "앞부분', "max_tokens"));
        await expectGeminiFallback();
    });

    it("accept 가 거부한 응답(요구한 형식이 아님)", async () => {
        mockCreate.mockResolvedValue(claudeAnswer("JSON 이 아닌 설명문"));
        await expectGeminiFallback(request({ accept: (t) => parseJsonObject(t) !== null }));
        expect(warn).toHaveBeenCalledWith(expect.stringContaining("요구한 형식이 아닌 응답"));
    });

    it("Claude 키가 비어 있으면 Claude 를 부르지 않는다", async () => {
        await expectGeminiFallback(request({ keys: { anthropic: "  ", gemini: "g-key" } }));
        expect(mockCreate).not.toHaveBeenCalled();
    });

    it("Claude 가 받지 않는 첨부 형식(HEIC 등)은 Claude 를 부르지 않는다", async () => {
        const req = request({ parts: [{ text: "q" }, { inlineData: { data: "x", mimeType: "image/heic" } }] });
        await expectGeminiFallback(req);
        expect(mockCreate).not.toHaveBeenCalled();
    });

    it("geminiConfig 가 없어도 Gemini 에 시간 상한은 건다", async () => {
        mockCreate.mockRejectedValue(new Error("network"));
        await generateAiText(request({ geminiConfig: undefined }));
        expect(mockGeminiGenerate.mock.calls[0][0].config).toEqual({ abortSignal: expect.any(AbortSignal) });
    });

    it("Gemini 까지 실패하면 그 오류를 던진다", async () => {
        mockCreate.mockRejectedValue(new Error("claude down"));
        mockGeminiGenerate.mockRejectedValue(new Error("gemini down"));
        await expect(generateAiText(request())).rejects.toThrow("gemini down");
    });
});

describe("toClaudeContent — Gemini parts 를 Claude 블록으로", () => {
    it("텍스트·이미지·PDF", () => {
        expect(toClaudeContent([
            { text: "t" },
            { inlineData: { data: "img", mimeType: "image/png" } },
            { inlineData: { data: "pdf", mimeType: "application/pdf" } },
        ])).toEqual([
            { type: "text", text: "t" },
            { type: "image", source: { type: "base64", media_type: "image/png", data: "img" } },
            { type: "document", source: { type: "base64", media_type: "application/pdf", data: "pdf" } },
        ]);
    });
});

describe("parseJsonObject", () => {
    it.each([
        ['{"a": 1}', { a: 1 }],
        ['```json\n{"a": 1}\n```', { a: 1 }],
        ['결과입니다: {"a": 1} 끝', { a: 1 }],
        // 예전 정규식(/\{[\s\S]*?\}/)은 첫 } 에서 끊겨 이런 답을 놓쳤다
        ['{"draft": "괄호 } 가 든 답", "b": {"c": 2}}', { draft: "괄호 } 가 든 답", b: { c: 2 } }],
    ])("%s", (text, expected) => {
        expect(parseJsonObject(text)).toEqual(expected);
    });

    it.each(["", "JSON 아님", '{"a": ', "[1, 2]", "null"])("해석 불가 → null: %s", (text) => {
        expect(parseJsonObject(text)).toBeNull();
    });
});
