/**
 * createGeminiClient — Gemini API 버전 고정.
 *
 * `@google/genai` 3.0 은 기본 API 버전을 v1beta → v1 로 바꿨다. 다른 테스트는 SDK 를 모킹하므로
 * 버전이 빠져도 아무것도 실패하지 않는다. 그래서 여기서 생성자 인자를 직접 고정한다.
 */
const constructorArgs: unknown[] = [];
jest.mock("@google/genai", () => ({
    GoogleGenAI: class {
        constructor(opts: unknown) {
            constructorArgs.push(opts);
        }
    },
}));

import { createGeminiClient, GEMINI_API_VERSION } from "../utils/gemini";

describe("createGeminiClient", () => {
    beforeEach(() => {
        constructorArgs.length = 0;
    });

    it("API 버전을 v1beta 로 명시한다 (SDK 기본값에 기대지 않는다)", () => {
        createGeminiClient("key");
        expect(GEMINI_API_VERSION).toBe("v1beta");
        expect(constructorArgs).toEqual([{ apiKey: "key", apiVersion: "v1beta" }]);
    });

    it("시크릿 값 앞뒤 공백·개행을 다듬는다", () => {
        createGeminiClient("  key\n");
        expect(constructorArgs).toEqual([{ apiKey: "key", apiVersion: "v1beta" }]);
    });
});
