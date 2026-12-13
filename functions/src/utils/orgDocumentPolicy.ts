/**
 * orgDocumentPolicy — 기관 신청 증빙서류 접수/승인 판정 정책 (순수 함수)
 *
 * OCR 결과 하나를 두 곳이 서로 다른 목적으로 읽는다:
 *   - submitOrgApplication  : 접수 자체를 막을지 (verdict === "block")
 *   - autoApproveOrgApplication : 자동 승인까지 갈지 (verdict === "pass")
 * 두 판정이 갈라지지 않도록 규칙을 이 모듈 하나로 모은다. 외부 I/O 없음 — 테스트 가능.
 *
 * ⚠️ 차단은 **명백한 부적격 + 판독 불가**로 한정한다 (2026-08-13 결정).
 *    기관명 표기 차이, 비영리 근거 부족 같은 "애매함"은 차단이 아니라 review(접수 후 수동 검토)다.
 *    정상 기관이 OCR 오판 하나로 서비스 진입 자체를 못 하는 쪽이, 이상한 서류가 pending 에
 *    쌓이는 것보다 훨씬 나쁘다. 같은 이유로 **OCR 시스템 장애는 절대 차단 사유가 아니다**
 *    (호출자가 review 로 처리한다 — submitOrgApplication 참고).
 */
import type { OcrResult } from "./orgDocumentOcr";

/**
 * 일일 총량 캡에 걸려 접수 단계(submitOrgApplication) OCR 을 건너뛴 신청 문서의 `ocrSkippedReason` 값.
 * autoApproveOrgApplication 은 이 값을 보면 OCR 을 다시 시도하지 않고 수동 심사로 넘긴다 — 예전에는
 * 캡 초과 건이 aiVerifyDetail 없이 저장되면서 트리거가 상한 없이 OCR 을 대신 돌려, 캡이 비용 방어가
 * 되지 못했다.
 */
export const OCR_SKIPPED_DAILY_CAP = "daily_cap";

export type OrgDocumentVerdict = "pass" | "review" | "block";

export type OrgDocumentReasonCode =
    | "ok"
    | "needs_review"
    | "unreadable"
    | "ineligible_document"
    | "for_profit";

export interface OrgDocumentPolicyResult {
    verdict: OrgDocumentVerdict;
    reasonCode: OrgDocumentReasonCode;
    /** 신청자에게 그대로 보여줄 안내 문구. verdict 가 "block" 일 때만 의미가 있다. */
    message: string;
    /** 비영리 서류로 판별됐는지 — 자동 승인 조건 중 하나. */
    nonProfit: boolean;
}

/** 어떤 서류를 받는지 — 차단 안내문에 항상 함께 붙인다. */
const ACCEPTED_DOCUMENTS_GUIDE =
    "고유번호증 또는 비영리 법인·단체 명의의 사업자등록증을 업로드해주세요.";

/**
 * 비영리 서류 여부 판별 (엄격). 고유번호증은 비영리 확정, 그 외 서류는
 * 사업자번호 중간 2자리 + 기관명 키워드 점수가 임계값(50) 이상일 때만 비영리로 본다.
 * 영리(주식회사 등)는 점수가 낮아 자동 승인되지 않고 pending 으로 남는다.
 */
export function isNonProfitDocument(
    documentType: string | null,
    uniqueNumber: string | null,
    extractedName: string | null,
    orgName: string,
): boolean {
    const docType = (documentType || "").replace(/\s+/g, "");
    if (docType.includes("고유번호")) return true;

    let score = 0;
    if (uniqueNumber) {
        const mid = uniqueNumber.match(/\d{3}-(\d{2})-\d{5}/)?.[1];
        if (mid === "82") score += 40;
        else if (mid === "81") score -= 40;
        else if (mid === "80") score -= 30;
    }
    const name = `${extractedName || ""} ${orgName || ""}`.toLowerCase();
    if (name.includes("사회복지")) score += 40;
    if (name.includes("사단법인") || name.includes("재단법인")) score += 30;
    if (name.includes("비영리")) score += 30;
    if (name.includes("사회적협동조합")) score += 40;
    else if (name.includes("협동조합")) score += 20;
    if (name.includes("복지관") || name.includes("복지센터")) score += 20;
    if (name.includes("주식회사") || name.includes("(주)")) score -= 50;
    if (name.includes("유한회사") || name.includes("유한책임")) score -= 40;

    return score >= 50;
}

/**
 * 영리 회사임이 **표기로 확정**되는가. 중간 2자리(사업자번호) 같은 간접 신호는
 * 여기 넣지 않는다 — 비영리 단체도 번호 체계가 제각각이라 오차단 위험이 크다.
 * 상호에 주식회사·유한회사가 박혀 있으면 오해의 여지가 없으므로 이것만 확정 신호로 쓴다.
 */
function hasForProfitMarker(name: string): boolean {
    const n = name.replace(/\s+/g, "").toLowerCase();
    return n.includes("주식회사")
        || n.includes("(주)")
        || n.includes("㈜")
        || n.includes("유한회사")
        || n.includes("유한책임회사");
}

/** 사업자등록번호·고유번호 검증번호 가중치 (앞 9자리용) */
const BUSINESS_NUMBER_WEIGHTS = [1, 3, 7, 1, 3, 7, 1, 3, 5];

/**
 * 고유번호·사업자등록번호가 형식(10자리)과 국세청 검증번호 규칙에 맞는가.
 * 하이픈·공백은 무시한다. 고유번호(가운데 82 등)도 같은 규칙으로 발급된다.
 *
 * 자동 승인의 마지막 관문이다(evaluateOrgDocument 4번). 모델이 그럴듯한 숫자를 지어내거나
 * 위조 이미지에 아무 숫자나 적어도 검증번호까지 맞을 확률은 1/10 이다 — 완전한 확인은
 * 국세청 상태조회지만, 여기서는 하루 자동 승인 상한(autoApproveOrgApplication)과 함께 쓴다.
 */
export function isValidBusinessNumber(value: string | null | undefined): boolean {
    if (!value) return false;
    const digits = value.replace(/[\s-]/g, "");
    if (!/^\d{10}$/.test(digits)) return false;
    const d = digits.split("").map(Number);
    let sum = 0;
    for (let i = 0; i < 9; i++) sum += d[i] * BUSINESS_NUMBER_WEIGHTS[i];
    sum += Math.floor((d[8] * 5) / 10);
    return (10 - (sum % 10)) % 10 === d[9];
}

/**
 * OCR 결과로 접수/승인 여부를 판정한다.
 *
 * @param ocr analyzeOrgDocument 결과
 * @param orgName 신청서에 적힌 기관명
 */
export function evaluateOrgDocument(ocr: OcrResult, orgName: string): OrgDocumentPolicyResult {
    const nonProfit = isNonProfitDocument(ocr.documentType, ocr.uniqueNumber, ocr.extractedName, orgName);

    // 1) 판독 불가 — 서류 종류조차 알 수 없다. 신청자가 다시 찍어 올리면 해결되는 문제라 차단한다.
    if (!ocr.legible || ocr.documentCategory === "판독불가") {
        return {
            verdict: "block",
            reasonCode: "unreadable",
            message:
                "업로드하신 파일에서 글자를 읽을 수 없습니다. 밝은 곳에서 서류 전체가 잘리지 않게 다시 촬영해 올려주세요. "
                + ACCEPTED_DOCUMENTS_GUIDE,
            nonProfit,
        };
    }

    // 2) 명백히 다른 서류 — 신고증/신분증/통장사본 등. 어떤 서류로 읽혔는지 알려줘야 다시 올릴 수 있다.
    //    단, 문서 제목(documentType)이 인정 서류를 가리키는데 분류만 "기타서류"로 온 자기모순은
    //    모델 오분류일 가능성이 높으므로 차단하지 않고 수동 검토로 내린다(아래 5번).
    const titleSuggestsEligible = /고유번호|사업자등록|법인등기|설립허가|비영리민간단체등록/
        .test((ocr.documentType || "").replace(/\s+/g, ""));
    const miscategorized = ocr.documentCategory === "기타서류" && titleSuggestsEligible;
    if (!miscategorized && (ocr.documentCategory === "사회복지시설신고증" || ocr.documentCategory === "기타서류")) {
        const detected = ocr.documentCategory === "사회복지시설신고증"
            ? "사회복지시설신고증"
            : (ocr.documentType?.trim() || "비영리 증빙으로 인정되지 않는 서류");
        return {
            verdict: "block",
            reasonCode: "ineligible_document",
            message: `${detected}(으)로 확인되어 접수할 수 없습니다. ${ACCEPTED_DOCUMENTS_GUIDE}`,
            nonProfit,
        };
    }

    // 3) 영리 회사 — 상호에 주식회사/유한회사가 있거나, 모델이 영리로 단정했고 비영리 근거도 없을 때.
    const forProfitByName = hasForProfitMarker(`${ocr.extractedName || ""} ${orgName || ""}`);
    if (!nonProfit && (forProfitByName || ocr.entityType === "영리")) {
        return {
            verdict: "block",
            reasonCode: "for_profit",
            message: `영리 목적의 사업자 서류로 확인되어 접수할 수 없습니다. ${ACCEPTED_DOCUMENTS_GUIDE}`,
            nonProfit: false,
        };
    }

    // 4) 자동 승인 조건 — 비영리 + 기관명 일치 + **검증번호까지 맞는** 고유번호(사업자번호).
    //
    //    서류는 로그인 없이 누구나 올리고, 판정은 모델이 이미지를 읽은 결과뿐이다. "고유번호증"이라고
    //    그려 넣은 가짜 이미지 한 장으로 자동 승인이 나면 승인 알림톡·메일이 신청서에 적힌 아무
    //    번호·주소로 나간다(2026-12-13 보안 점검). 그래서 예전의 "번호를 못 읽어도 고유번호증이면
    //    통과" 분기를 없애고, 번호 형식과 국세청 검증번호(마지막 자리)가 맞을 때만 자동 승인한다.
    //    번호를 못 읽었거나 틀린 건은 거절이 아니라 수동 검토로 내린다 — 정상 기관은 늦어질 뿐 막히지 않는다.
    if (nonProfit && ocr.nameMatch && isValidBusinessNumber(ocr.uniqueNumber)) {
        return { verdict: "pass", reasonCode: "ok", message: "", nonProfit: true };
    }

    // 5) 그 외 애매한 경우 — 접수는 받고 superAdmin 이 수동 검토한다.
    return { verdict: "review", reasonCode: "needs_review", message: "", nonProfit };
}
