/**
 * orgDocumentScreening — 접수 단계 증빙서류 1차 심사 (순수 함수)
 *
 * submitOrgApplication 이 OCR 결과를 받아 **접수를 아예 거부할지** 판정한다.
 *
 * ⚠️ 자동 승인 기준(autoApproveOrgApplication.isNonProfitDocument, 점수 50)을 그대로
 *    거절에 쓰면 안 된다. 그 기준은 "확실할 때만 통과"용이라 이름에 키워드가 없는 정상 기관
 *    (예: 지자체 위탁 센터)도 점수 미달로 걸리고, 그대로 차단하면 정상 기관이 신청조차 못 한다.
 *    여기서는 **명백히 아닌 경우만** 차단하고, 애매하면 통과시켜 기존대로 pending → 수동 검토로 보낸다.
 *
 * 차단 사유 코드는 src/lib/constants.ts 의 ORG_REJECTION_REASONS 와 같은 어휘를 쓴다
 * (superAdmin 신청 관리 화면이 그대로 라벨을 그린다).
 */

export type ScreeningReason = "document_unclear" | "not_nonprofit";

export interface ScreeningResult {
    /** true 면 접수를 거부한다 */
    blocked: boolean;
    reason: ScreeningReason | null;
    /** 신청자에게 보여줄 안내 문구 */
    message: string;
}

const PASS: ScreeningResult = { blocked: false, reason: null, message: "" };

/** 비영리로 볼 만한 신호 — 하나라도 있으면 차단하지 않는다(애매하면 사람이 본다). */
const NONPROFIT_HINTS = [
    "사회복지",
    "사단법인",
    "재단법인",
    "비영리",
    "사회적협동조합",
    "협동조합",
    "복지관",
    "복지센터",
    "자활",
    "장애인",
    "노인",
    "아동",
    "청소년",
    "교회",
    "성당",
    "종교",
    "학교",
    "어린이집",
];

/** 명백한 영리 법인격 표기 */
const FOR_PROFIT_HINTS = ["주식회사", "(주)", "㈜", "유한회사", "유한책임"];

/** 영리법인에 부여되는 사업자등록번호 중간 2자리 */
const FOR_PROFIT_MIDDLE_CODES = ["81", "86", "87", "88"];

function normalize(text: string | null | undefined): string {
    return (text || "").replace(/\s+/g, "").toLowerCase();
}

/**
 * 접수 차단 여부 판정.
 *
 * 차단은 두 가지 경우뿐이다:
 *   1. document_unclear — 고유번호도 기관명도 못 읽음 (증빙서류가 아닌 이미지)
 *   2. not_nonprofit    — 명백한 영리 서류 (영리법인 사업자번호 또는 주식회사·유한회사 표기)
 *
 * 고유번호증이거나 비영리 신호가 하나라도 있으면 무조건 통과시킨다.
 */
export function screenOrgDocument(
    ocr: {
        documentType: string | null;
        uniqueNumber: string | null;
        extractedName: string | null;
    },
    orgName: string,
): ScreeningResult {
    const docType = normalize(ocr.documentType);
    // 고유번호증은 비영리 확정 — 어떤 경우에도 차단하지 않는다.
    if (docType.includes("고유번호")) return PASS;

    // 1. 판독 불가 — 고유번호도 기관명도 못 읽었으면 증빙서류로 볼 수 없다.
    if (!ocr.uniqueNumber && !ocr.extractedName) {
        return {
            blocked: true,
            reason: "document_unclear",
            message:
                "업로드한 파일에서 기관명과 고유번호를 확인할 수 없습니다. " +
                "고유번호증(또는 사업자등록증·법인등기부등본) 전체가 선명하게 나오도록 다시 촬영해 첨부해주세요.",
        };
    }

    const names = `${normalize(ocr.extractedName)}${normalize(orgName)}`;

    // 비영리 신호가 있으면 애매한 것이므로 통과 → pending 으로 접수 후 수동 검토.
    if (NONPROFIT_HINTS.some((hint) => names.includes(hint))) return PASS;

    // 2. 명백한 영리 — 법인격 표기 또는 영리법인 사업자등록번호.
    const hasForProfitName = FOR_PROFIT_HINTS.some((hint) => names.includes(hint));
    const middle = ocr.uniqueNumber?.match(/\d{3}-(\d{2})-\d{5}/)?.[1] ?? null;
    const hasForProfitNumber = !!middle && FOR_PROFIT_MIDDLE_CODES.includes(middle);

    if (hasForProfitName || hasForProfitNumber) {
        return {
            blocked: true,
            reason: "not_nonprofit",
            message:
                "첨부하신 서류가 영리 법인(주식회사·유한회사 등) 서류로 확인됩니다. " +
                "이 서비스는 비영리 기관 전용이며, 비영리 기관이라면 고유번호증을 첨부해 다시 신청해주세요.",
        };
    }

    return PASS;
}
