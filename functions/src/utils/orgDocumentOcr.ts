/**
 * orgDocumentOcr — 기관 증빙 서류 OCR 코어 (Gemini)
 *
 * ocrDocument(콜러블 · superAdmin 'AI 재분석')과 autoApproveOrgApplication(트리거)이
 * 동일한 판별 로직을 공유하도록 프롬프트·다운로드·파싱을 이 모듈로 단일화한다.
 * 인증·Rate Limit·경로 인가는 호출자(콜러블)의 책임이며 여기서는 순수 OCR 만 수행한다.
 */
import { getStorage } from "firebase-admin/storage";
import { GoogleGenAI } from "@google/genai";

/**
 * 서류 종류 폐쇄 목록. 모델이 자유 문자열(documentType)로 답하면 표기 흔들림 때문에
 * 접수 차단 판정(orgDocumentPolicy)을 신뢰할 수 없으므로, 판정에 쓰는 값은 이 목록으로 강제한다.
 * documentType(자유 문자열)은 superAdmin 화면 표시용으로 그대로 유지한다.
 */
export const ORG_DOCUMENT_CATEGORIES = [
    "고유번호증",
    "사업자등록증",
    "법인등기부등본",
    "법인설립허가증",
    "비영리민간단체등록증",
    "사회복지시설신고증",
    "기타서류",
    "판독불가",
] as const;

export type OrgDocumentCategory = (typeof ORG_DOCUMENT_CATEGORIES)[number];

export type OrgEntityType = "비영리" | "영리" | "불명";

// 클라이언트(useOrgApplications 'AI 재분석')가 소비하는 계약 — 기관명 대조 검증.
export interface OcrResult {
    documentType: string | null;
    uniqueNumber: string | null;
    extractedName: string | null;
    nameMatch: boolean;
    address: string | null;
    aiVerified: boolean;
    raw: string;
    /** 폐쇄 목록으로 정규화된 서류 종류. 목록 밖 응답이면 null. */
    documentCategory: OrgDocumentCategory | null;
    /** 서류상 단체 성격. 모델이 단정하지 못하면 "불명". */
    entityType: OrgEntityType;
    /** 글자를 읽을 수 있었는지. false 면 재촬영 안내 대상. */
    legible: boolean;
}

/**
 * Storage 파일을 base64로 다운로드 (확장자 → MIME 추론)
 */
export async function downloadFileAsBase64(filePath: string): Promise<{ base64: string; mimeType: string }> {
    const bucket = getStorage().bucket();
    const file = bucket.file(filePath);

    const [buffer] = await file.download();
    const base64 = buffer.toString("base64");

    const ext = filePath.split(".").pop()?.toLowerCase() || "jpeg";
    const mimeMap: Record<string, string> = {
        jpg: "image/jpeg",
        jpeg: "image/jpeg",
        png: "image/png",
        gif: "image/gif",
        webp: "image/webp",
        pdf: "application/pdf",
    };
    const mimeType = mimeMap[ext] || "image/jpeg";

    return { base64, mimeType };
}

/**
 * 기관명 정규화 — 공백 제거 + 소문자화. 대조(nameMatch) 시 표기 차이를 흡수한다.
 */
export function normalizeName(name: string): string {
    return name.replace(/\s+/g, "").toLowerCase();
}

/**
 * 법인격 표기 — 기관의 "이름"이 아니라 법적 형태라서 대조 전에 뗀다.
 * 긴 표기를 먼저 둬야 "사회복지법인"이 "법인" 같은 짧은 표기에 먼저 잘리지 않는다.
 * (normalizeName 뒤에 적용하므로 공백 없는 소문자 기준)
 */
const LEGAL_ENTITY_MARKERS = [
    "사회복지법인",
    "사단법인",
    "재단법인",
    "(사회복지법인)",
    "(사단법인)",
    "(재단법인)",
    "(사복)",
    "(사단)",
    "(재단)",
    "(사)",
    "(재)",
    "(복)",
    "㈔",
    "㈕",
];

/** 부분일치를 인정할 최소 핵심명 길이(글자 수). "복지" 같은 일반명사 수준의 짧은 이름을 막는다. */
export const ORG_NAME_MIN_PARTIAL_LENGTH = 4;
/** 부분일치를 인정할 최소 길이 비율(짧은 쪽 / 긴 쪽). */
export const ORG_NAME_MIN_PARTIAL_RATIO = 0.7;

/**
 * 기관명의 핵심명 — 공백·대소문자를 정리하고 법인격 표기와 구두점을 뗀다.
 * "사회복지법인 행복복지관" 과 "(복)행복복지관" 이 모두 "행복복지관" 이 된다.
 */
export function coreOrgName(name: string): string {
    let core = normalizeName(name);
    for (const marker of LEGAL_ENTITY_MARKERS) {
        core = core.split(marker).join("");
    }
    // 법인격을 뗀 뒤 남는 빈 괄호·구두점 정리 (예: "행복복지관()" , "행복·복지관")
    return core.replace(/[()[\]{}「」『』<>·.,\-_'"]/g, "");
}

/**
 * 신청 기관명과 서류상 기관명이 같은 기관인가 — 자동 승인(nameMatch)의 근거.
 *
 * 예전 규칙은 "한쪽이 다른 쪽을 포함하면 일치"였다. 그러면 "복지" 처럼 짧게 신청한 사람이
 * 남의 "사단법인 한국장애인복지협회" 서류를 올려도 일치로 판정돼, 고유번호를 선점하거나
 * 기관을 사칭해 자동 승인을 받을 수 있었다(2026-11 외부 평가 P1).
 *
 * 이제 법인격 표기를 뗀 핵심명끼리 비교하고, 부분일치는 짧은 쪽이
 * ORG_NAME_MIN_PARTIAL_LENGTH 자 이상이면서 길이 비율이 ORG_NAME_MIN_PARTIAL_RATIO 이상일 때만
 * 인정한다. 애매하면 false — 자동 승인만 빠지고 superAdmin 수동 검토로 간다(자동 거절 없음).
 * analyzeOrgDocument 와 autoApproveOrgApplication 이 반드시 이 함수 하나를 쓴다.
 */
export function isOrgNameMatch(appliedName: string, extractedName: string): boolean {
    const applied = coreOrgName(appliedName);
    const extracted = coreOrgName(extractedName);
    // 법인격 표기만 있는 이름(예: "사단법인")은 비교할 핵심이 없다.
    if (!applied || !extracted) return false;
    if (applied === extracted) return true;

    const [shorter, longer] = applied.length <= extracted.length ? [applied, extracted] : [extracted, applied];
    const shortLen = [...shorter].length;
    const longLen = [...longer].length;
    if (shortLen < ORG_NAME_MIN_PARTIAL_LENGTH) return false;
    if (shortLen / longLen < ORG_NAME_MIN_PARTIAL_RATIO) return false;
    return longer.includes(shorter);
}

/** 모델 응답의 documentCategory 를 폐쇄 목록으로 정규화. 목록 밖이면 null(=판정 보류). */
function normalizeCategory(value: unknown): OrgDocumentCategory | null {
    if (typeof value !== "string") return null;
    const trimmed = value.replace(/\s+/g, "");
    return ORG_DOCUMENT_CATEGORIES.find((c) => c === trimmed) ?? null;
}

/** 모델 응답의 entityType 정규화. 셋 중 하나가 아니면 "불명"(=차단하지 않음). */
function normalizeEntityType(value: unknown): OrgEntityType {
    if (typeof value !== "string") return "불명";
    const trimmed = value.replace(/\s+/g, "");
    return trimmed === "비영리" || trimmed === "영리" ? trimmed : "불명";
}

/**
 * Gemini 로 서류를 분석해 문서유형·고유번호·기관명·주소를 추출하고, 신청 기관명과 대조한다.
 * @param base64Data 서류 이미지 base64 (data: prefix 제외)
 * @param mimeType 이미지 MIME 타입
 * @param orgName 신청한 기관명 (대조 기준)
 * @param apiKey Gemini API 키 (호출자가 defineSecret 값으로 주입)
 */
export async function analyzeOrgDocument(
    base64Data: string,
    mimeType: string,
    orgName: unknown,
    apiKey: string,
): Promise<OcrResult> {
    // 시크릿 값 끝의 개행·공백(Secret Manager 등록 시 흔함)이 인증 실패로 이어지지 않게 다듬는다.
    const ai = new GoogleGenAI({ apiKey: apiKey.trim() });

    const prompt = `이 이미지는 비영리 기관이 제출한 증빙 서류로 추정되는 문서입니다.
실제로는 전혀 다른 서류(신분증, 통장사본, 영수증, 안내문 등)이거나 알아볼 수 없는 사진일 수도 있습니다.
있는 그대로 판독해주세요. 증빙 서류라고 가정하지 마세요.

다음 항목을 추출해주세요:
1. documentType: 문서 제목에 적힌 문서 유형 그대로 (예: 고유번호증, 사업자등록증, 법인등기부등본)
2. documentCategory: 아래 목록 중 하나만 정확히 선택
   - "고유번호증" / "사업자등록증" / "법인등기부등본" / "법인설립허가증" / "비영리민간단체등록증"
   - "사회복지시설신고증"
   - "기타서류" (위 어디에도 해당하지 않는 문서 — 신분증, 주민등록등본, 통장사본, 영수증, 명함, 안내문 등)
   - "판독불가" (글자를 읽을 수 없거나, 문서가 아닌 사진이거나, 문서 일부만 찍혀 종류를 알 수 없음)
3. entityType: 서류상 단체의 성격 — "비영리" / "영리" / "불명"
   - 고유번호증, 비영리법인·사회복지법인·사단법인·재단법인·사회적협동조합 → "비영리"
   - 주식회사·유한회사 등 영리법인, 일반 개인사업자 → "영리"
   - 근거가 없으면 반드시 "불명" (추측 금지)
4. legible: 서류의 글자를 읽을 수 있으면 true, 흐릿·잘림·어두움 등으로 읽을 수 없으면 false
5. uniqueNumber: 고유번호 또는 사업자등록번호 (예: 000-00-00000)
6. extractedName: 서류에 기재된 기관/법인/단체명
7. address: 주소

반드시 아래 JSON 형식으로만 응답해주세요. 다른 텍스트 없이 JSON만:
{"documentType": "고유번호증", "documentCategory": "고유번호증", "entityType": "비영리", "legible": true, "uniqueNumber": "000-00-00000", "extractedName": "기관명", "address": "주소"}

확인할 수 없는 값은 null로 표시하세요.`;

    const response = await ai.models.generateContent({
        model: "gemini-3.1-flash-lite",
        // JSON 강제 — 모델이 항상 유효한 JSON 만 응답하도록 해 파싱 실패율을 낮춘다.
        // (아래 정규식 매칭은 방어적 폴백으로 유지)
        config: { responseMimeType: "application/json" },
        contents: [
            {
                role: "user",
                parts: [
                    {
                        inlineData: {
                            mimeType,
                            data: base64Data,
                        },
                    },
                    { text: prompt },
                ],
            },
        ],
    });

    const text = response.text?.trim() || "";

    const result: OcrResult = {
        documentType: null,
        uniqueNumber: null,
        extractedName: null,
        nameMatch: false,
        address: null,
        aiVerified: false,
        raw: text,
        documentCategory: null,
        entityType: "불명",
        legible: false,
    };

    try {
        const jsonMatch = text.match(/\{[\s\S]*?\}/);
        if (jsonMatch) {
            const parsed = JSON.parse(jsonMatch[0]);
            result.documentType = parsed.documentType || null;
            result.uniqueNumber = parsed.uniqueNumber || null;
            result.extractedName = parsed.extractedName || null;
            result.address = parsed.address || null;
            result.documentCategory = normalizeCategory(parsed.documentCategory);
            result.entityType = normalizeEntityType(parsed.entityType);
            // legible 은 모델이 빠뜨릴 수 있다. 명시적으로 false 일 때만 판독불가로 보고,
            // 누락 시에는 "무언가 읽어냈는가"(종류/번호/기관명 중 하나)로 대신 판단한다.
            // 초기값 false 를 그대로 두면 필드 하나 누락이 곧 접수 차단이 되어 과차단이 된다.
            result.legible = parsed.legible === false
                ? false
                : result.documentCategory !== "판독불가"
                    && !!(result.documentType || result.uniqueNumber || result.extractedName);
        }
    } catch (parseErr) {
        console.error("OCR JSON 파싱 실패:", parseErr);
    }

    // 기관명 대조 — 법인격 표기를 뗀 핵심명 기준, 부분일치는 길이·비율 조건이 있을 때만 (isOrgNameMatch).
    if (typeof orgName === "string" && orgName.trim() && result.extractedName) {
        result.nameMatch = isOrgNameMatch(orgName, result.extractedName);
    }
    // aiVerified: 기관명이 일치하고 고유번호까지 추출된 경우 자동 검증 통과로 표시.
    // (운영자 최종 승인 보조 신호 — 판정 규칙은 필요 시 조정 가능)
    result.aiVerified = result.nameMatch && !!result.uniqueNumber;

    console.log(
        `OCR 완료: nameMatch=${result.nameMatch}, aiVerified=${result.aiVerified}, ` +
        `category=${result.documentCategory}, entityType=${result.entityType}, legible=${result.legible}`,
    );

    return result;
}
