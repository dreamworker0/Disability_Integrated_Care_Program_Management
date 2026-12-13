/**
 * 건의 답변 초안의 말투 예시는 고정 문장이다 — 다른 기관의 실제 건의·답변을 읽지 않는다.
 *
 * 예전에는 최근 답변 완료 건의 5건을 기관 구분 없이 프롬프트에 넣어, 초안을 고치지 않고 보내면
 * 다른 기관의 내용이 새어 나갈 수 있었다(2026-12-13 보안 점검).
 */
import { readFileSync } from "fs";
import path from "path";
import { buildDraftStyleExamplesText } from "../utils/feedbackDraftExamples";

describe("buildDraftStyleExamplesText", () => {
    it("고정 예시만 돌려준다 (매번 같은 값)", () => {
        const text = buildDraftStyleExamplesText();
        expect(text).toContain("실제 사례가 아닌 예시");
        expect(buildDraftStyleExamplesText()).toBe(text);
    });

    it.each(["generateFeedbackDraft.ts", "regenerateFeedbackDraft.ts"])(
        "%s 는 프롬프트용으로 답변 완료 건의를 조회하지 않는다",
        (file) => {
            const src = readFileSync(path.join(__dirname, "..", "api", file), "utf-8");
            expect(src).not.toMatch(/where\(\s*"status"\s*,\s*"==",\s*"resolved"\s*\)/);
            expect(src).toContain("buildDraftStyleExamplesText()");
        },
    );
});
