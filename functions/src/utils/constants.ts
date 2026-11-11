/**
 * constants — Cloud Functions 공통 상수
 *
 * Rate Limit 값은 Firebase Remote Config에서 실시간으로 가져온다.
 * Remote Config 미설정/오류 시 DEFAULT_RATE_LIMITS를 fallback으로 사용.
 */
import { getRemoteConfig } from "firebase-admin/remote-config";
import { log } from "./helpers";

/**
 * 비로그인 문의(submitPublicFeedback)가 feedbacks 문서에 넣는 authorUid.
 * 클라이언트는 rules 상 authorUid 를 자기 uid 로만 쓸 수 있으므로 이 값을 흉내 낼 수 없다.
 * generateFeedbackDraft 는 이 값이면 로그인 사용자 상한 대신 비로그인 문의 공용 상한(publicInquiryDraft)으로 센다.
 */
export const PUBLIC_INQUIRY_AUTHOR_UID = "public-inquiry";

// === Rate Limit 기본값 (Remote Config fallback) ===
export const DEFAULT_RATE_LIMITS = {

    holidayProxy: { max: 10, windowSec: 3600 },     // IP당 시간당 10회

    ocrDocument: { max: 3, windowSec: 60 },          // uid당 분당 3회
    joinOrganization: { max: 5, windowSec: 3600 },   // uid당 시간당 5회
    sendApprovalEmail: { max: 10, windowSec: 3600 },  // uid당 시간당 10회

    // 초대코드 재발급 — 정상 사용은 "직원 유출 의심 시 한 번" 수준이다. 연타를 막아
    // 코드 공간 탐색(발급된 코드를 훑어 남의 코드와 충돌시키기)을 어렵게 한다.
    regenerateInviteCode: { max: 5, windowSec: 3600 },  // uid당 시간당 5회
    // 기관 승인(superAdmin) — 신청이 몰리는 날을 감당할 여유는 두고, 자동화된 연타만 막는다.
    approveOrganization: { max: 30, windowSec: 3600 },  // uid당 시간당 30회

    // 로그인 사용자의 앱 내 건의(feedbacks 직접 생성) → generateFeedbackDraft 트리거.
    // 콜러블이 아니라 **클라이언트가 쓸 수 있는 문서의 생성 트리거**라 호출부 상한이 없었다 —
    // 로그인만 하면 addDoc 반복으로 Gemini(이미지 최대 5장) + Discord 를 무제한 발화시킬 수
    // 있었다. 트리거 안에서 작성자 uid 로 센다. 정상 건의는 하루 몇 건 수준이다.
    feedbackDraft: { max: 5, windowSec: 3600 },         // 작성자 uid당 시간당 5회
    // 비로그인 문의(submitPublicFeedback → feedbacks 생성)의 AI 초안·Discord. 작성자가 모두
    // PUBLIC_INQUIRY_AUTHOR_UID 라 **전체 공용** 상한이다. 콜러블의 이메일·IP 상한은 값을 바꾸면
    // 우회되므로 Gemini 비용의 마지막 방어선이 여기다. 실제 비로그인 문의는 하루 몇 건 수준.
    publicInquiryDraft: { max: 30, windowSec: 3600 },   // 전체 시간당 30회

    // 결제 — App Check를 끈 함수(SDK 제약)라 레이트리밋이 인증계정 남용·비용 증폭의 유일한 방어선.
    // 정상 결제는 버튼 클릭 단발성이라 분당 10회면 재시도 여유는 충분하고 무한 반복은 막는다.
    createOrder: { max: 10, windowSec: 60 },         // uid당 분당 10회
    confirmPayment: { max: 10, windowSec: 60 },      // uid당 분당 10회
} as const;

export type RateLimitKey = keyof typeof DEFAULT_RATE_LIMITS;
type RateLimitConfig = { max: number; windowSec: number };

// === 인메모리 캐시 (5분 TTL) ===
let cachedLimits: Record<string, RateLimitConfig> | null = null;
let cacheExpiry = 0;
const CACHE_TTL_MS = 5 * 60 * 1000;

/**
 * Remote Config에서 Rate Limit 값을 가져온다.
 * 캐시 유효 시 캐시 반환, 만료 시 새로 fetch.
 * 실패 시 DEFAULT_RATE_LIMITS fallback.
 */
export async function getRateLimits(name: RateLimitKey): Promise<RateLimitConfig> {
    // 캐시 유효 → 즉시 반환
    if (cachedLimits && Date.now() < cacheExpiry) {
        return cachedLimits[name] || DEFAULT_RATE_LIMITS[name];
    }

    try {
        const rc = getRemoteConfig();
        const template = await rc.getServerTemplate();
        const config = template.evaluate();
        const raw = config.getString("rate_limits");

        if (raw) {
            const parsed = JSON.parse(raw) as Record<string, RateLimitConfig>;
            cachedLimits = parsed;
            cacheExpiry = Date.now() + CACHE_TTL_MS;
            return parsed[name] || DEFAULT_RATE_LIMITS[name];
        }
    } catch (err) {
        const errorMsg = (err as Error).message;
        // Remote Config 템플릿 미설정은 정상적인 fallback 경로 → DEBUG
        const level = errorMsg.includes("NOT_FOUND") ? "DEBUG" : "WARNING";
        log(level, "constants", "Remote Config fetch failed, using defaults", {
            error: errorMsg,
        });
    }

    // fallback
    return DEFAULT_RATE_LIMITS[name];
}

// === 하위 호환성: 동기 접근이 필요한 곳에서 사용 ===
export const RATE_LIMITS = DEFAULT_RATE_LIMITS;

// === 파일 크기 제한 ===
/** base64 인코딩 최대 크기 (원본 ~5MB → base64 ~6.67MB, 여유분 포함 7MB) */
export const MAX_BASE64_SIZE = 7 * 1024 * 1024;
