/**
 * orgDocumentPolicy — 접수 차단/자동 승인 판정 규칙 테스트
 *
 * 이 규칙의 실패 비용은 방향에 따라 완전히 다르다:
 *   - 과차단(정상 기관을 막음) → 그 기관은 서비스에 들어올 방법이 없다. 최악.
 *   - 과통과(이상한 서류를 접수함) → superAdmin 이 손으로 거른다. 종전과 같음.
 * 그래서 "차단해야 한다"보다 "차단하면 안 된다" 케이스를 더 촘촘히 고정한다.
 */
import { evaluateOrgDocument, isNonProfitDocument, isValidBusinessNumber } from "../utils/orgDocumentPolicy";
import type { OcrResult } from "../utils/orgDocumentOcr";

describe("isValidBusinessNumber — 사업자등록번호·고유번호 검증번호", () => {
    it.each(["220-81-62517", "2208162517", "123-82-45679", " 123 82 45679 "])("올바른 번호 %s → true", (n) => {
        expect(isValidBusinessNumber(n)).toBe(true);
    });

    it.each([
        ["검증번호 틀림", "220-81-62518"],
        ["자릿수 부족", "123-82-4567"],
        ["자릿수 초과", "123-82-456790"],
        ["숫자 아님", "abc-de-fghij"],
        ["빈 값", ""],
        ["null", null],
    ])("%s → false", (_label, n) => {
        expect(isValidBusinessNumber(n)).toBe(false);
    });
});

function ocr(overrides: Partial<OcrResult> = {}): OcrResult {
    return {
        documentType: "고유번호증",
        uniqueNumber: "123-82-45679",
        extractedName: "행복복지관",
        nameMatch: true,
        address: "서울시 강남구",
        aiVerified: true,
        raw: "",
        documentCategory: "고유번호증",
        entityType: "비영리",
        legible: true,
        ...overrides,
    };
}

describe("evaluateOrgDocument — 접수 허용", () => {
    it("고유번호증 + 기관명 일치 → pass (자동 승인 대상)", () => {
        const result = evaluateOrgDocument(ocr(), "행복복지관");
        expect(result.verdict).toBe("pass");
        expect(result.nonProfit).toBe(true);
    });

    // 2026-12-13 보안 점검: 서류는 로그인 없이 누구나 올린다. "고유번호증"이라고 그린 가짜 이미지로
    // 자동 승인이 나지 않도록, 번호가 없거나 검증번호가 틀리면 자동 승인(pass) 대신 수동 검토(review)로 내린다.
    // 차단(block)은 아니다 — 정상 기관이 흐린 사진을 올려도 접수는 된다.
    it("고유번호증이어도 번호를 못 읽었으면 review — 접수는 되고 사람이 검토한다", () => {
        const result = evaluateOrgDocument(ocr({ uniqueNumber: null, aiVerified: false }), "행복복지관");
        expect(result.verdict).toBe("review");
    });

    it("분류가 비고 제목만 고유번호증이며 번호가 없으면 review", () => {
        const result = evaluateOrgDocument(
            ocr({ documentCategory: null, documentType: "고유 번호증", uniqueNumber: null }),
            "행복복지관",
        );
        expect(result.verdict).toBe("review");
    });

    it("고유번호의 검증번호(마지막 자리)가 틀리면 review", () => {
        const result = evaluateOrgDocument(ocr({ uniqueNumber: "123-82-45678" }), "행복복지관");
        expect(result.verdict).toBe("review");
    });

    it("고유번호증이 아닌 서류는 번호를 못 읽으면 여전히 review — 근거가 이름 키워드뿐이다", () => {
        const result = evaluateOrgDocument(
            ocr({
                documentType: "법인등기부등본",
                documentCategory: "법인등기부등본",
                extractedName: "사회복지법인 행복복지관",
                uniqueNumber: null,
            }),
            "행복복지관",
        );
        expect(result.verdict).toBe("review");
    });

    it("기관명이 다르면 차단이 아니라 review — 표기 차이로 정상 기관을 막지 않는다", () => {
        const result = evaluateOrgDocument(
            ocr({ extractedName: "사회복지법인 행복", nameMatch: false }),
            "행복복지관",
        );
        expect(result.verdict).toBe("review");
        expect(result.reasonCode).toBe("needs_review");
    });

    it("비영리 근거가 약해도(키워드 없음) 부적격 신호가 없으면 review", () => {
        const result = evaluateOrgDocument(
            ocr({
                documentType: "사업자등록증",
                documentCategory: "사업자등록증",
                entityType: "불명",
                extractedName: "한마음나눔터",
                uniqueNumber: "123-90-45678",
            }),
            "한마음나눔터",
        );
        expect(result.verdict).toBe("review");
    });

    it("분류만 '기타서류'이고 문서 제목은 고유번호증이면 오분류로 보고 review", () => {
        const result = evaluateOrgDocument(
            ocr({ documentCategory: "기타서류", documentType: "고유번호증" }),
            "행복복지관",
        );
        expect(result.verdict).not.toBe("block");
    });

    it("법인등기부등본은 그 자체로 차단하지 않는다", () => {
        const result = evaluateOrgDocument(
            ocr({
                documentType: "법인등기부등본",
                documentCategory: "법인등기부등본",
                extractedName: "사단법인 나눔",
                nameMatch: true,
            }),
            "사단법인 나눔",
        );
        expect(result.verdict).not.toBe("block");
    });
});

describe("evaluateOrgDocument — 접수 차단", () => {
    it("판독 불가 이미지는 재촬영 안내와 함께 차단", () => {
        const result = evaluateOrgDocument(
            ocr({ legible: false, documentCategory: "판독불가", documentType: null, uniqueNumber: null, extractedName: null }),
            "행복복지관",
        );
        expect(result.verdict).toBe("block");
        expect(result.reasonCode).toBe("unreadable");
        expect(result.message).toContain("다시 촬영");
    });

    it("사회복지시설신고증은 인정 서류가 아니므로 차단 (기관명이 비영리로 읽혀도)", () => {
        const result = evaluateOrgDocument(
            ocr({
                documentType: "사회복지시설신고증",
                documentCategory: "사회복지시설신고증",
                extractedName: "행복사회복지관",
                uniqueNumber: null,
            }),
            "행복사회복지관",
        );
        expect(result.verdict).toBe("block");
        expect(result.reasonCode).toBe("ineligible_document");
        expect(result.message).toContain("사회복지시설신고증");
    });

    it("통장사본 등 엉뚱한 서류는 차단", () => {
        const result = evaluateOrgDocument(
            ocr({
                documentType: "통장사본",
                documentCategory: "기타서류",
                uniqueNumber: null,
                extractedName: null,
                nameMatch: false,
                entityType: "불명",
            }),
            "행복돌봄센터",
        );
        expect(result.verdict).toBe("block");
        expect(result.reasonCode).toBe("ineligible_document");
    });

    it("주식회사 사업자등록증은 차단", () => {
        const result = evaluateOrgDocument(
            ocr({
                documentType: "사업자등록증",
                documentCategory: "사업자등록증",
                entityType: "영리",
                extractedName: "주식회사 행복케어",
                uniqueNumber: "123-81-45678",
                nameMatch: true,
            }),
            "주식회사 행복케어",
        );
        expect(result.verdict).toBe("block");
        expect(result.reasonCode).toBe("for_profit");
    });

    it("모델이 영리로 단정했고 비영리 근거도 없으면 차단", () => {
        const result = evaluateOrgDocument(
            ocr({
                documentType: "사업자등록증",
                documentCategory: "사업자등록증",
                entityType: "영리",
                extractedName: "행복케어",
                uniqueNumber: "123-11-45678",
            }),
            "행복케어",
        );
        expect(result.verdict).toBe("block");
        expect(result.reasonCode).toBe("for_profit");
    });

    it("영리로 읽혔어도 고유번호증이면 차단하지 않는다 — 서류가 더 강한 근거", () => {
        const result = evaluateOrgDocument(
            ocr({ entityType: "영리" }),
            "행복복지관",
        );
        expect(result.verdict).not.toBe("block");
    });
});

describe("isNonProfitDocument", () => {
    it("고유번호증은 무조건 비영리", () => {
        expect(isNonProfitDocument("고유번호증", null, null, "아무개단체")).toBe(true);
    });

    it("사회복지 키워드 + 비영리 사업자번호(82)는 비영리", () => {
        expect(isNonProfitDocument("사업자등록증", "123-82-45679", "사회복지법인 나눔", "나눔")).toBe(true);
    });

    it("주식회사는 비영리가 아니다", () => {
        expect(isNonProfitDocument("사업자등록증", "123-81-45678", "주식회사 케어", "주식회사 케어")).toBe(false);
    });
});
