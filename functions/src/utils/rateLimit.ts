/**
 * rateLimit — Firestore 기반 Rate Limiting 유틸리티
 * 사용자(uid) 또는 IP별로 요청 횟수를 제한한다.
 */
import { createHash } from "node:crypto";
import { isIP } from "node:net";
import { getFirestore, FieldValue } from "firebase-admin/firestore";
import { HttpsError } from "firebase-functions/https";
import { log } from "./helpers";

const RATE_LIMIT_COLLECTION = "_rateLimits";

/**
 * 시간 윈도우 키 생성 (분 단위 또는 시간 단위)
 */
function getWindowKey(windowSeconds: number): string {
    const now = Date.now();
    const windowMs = windowSeconds * 1000;
    const windowStart = Math.floor(now / windowMs) * windowMs;
    return String(windowStart);
}

/**
 * Rate Limit 검사 (onCall 함수용 — uid 기반)
 *
 * @param functionName 함수 이름 (예: "ocrDocument")
 * @param uid 사용자 UID
 * @param maxRequests 윈도우 내 최대 요청 수
 * @param windowSeconds 시간 윈도우 (초)
 * @param options.failClosed true 면 저장소(Firestore) 장애 시 통과시키지 않고 throw 한다.
 *        기본(false)은 장애 시 기능 차단을 피하려 통과시킨다. 비용이 큰 경로를 클라이언트가
 *        직접 발화시킬 수 있는 곳(예: feedbacks 생성 트리거의 Gemini 호출)에서만 켠다.
 * @throws HttpsError("resource-exhausted") 초과 시
 * @throws HttpsError("unavailable") failClosed 이고 확인에 실패했을 때
 */
export async function checkRateLimitByUid(
    functionName: string,
    uid: string,
    maxRequests: number,
    windowSeconds: number,
    options: { failClosed?: boolean } = {},
): Promise<void> {
    const windowKey = getWindowKey(windowSeconds);
    const docId = `${functionName}:${uid}:${windowKey}`;

    const db = getFirestore();
    const ref = db.collection(RATE_LIMIT_COLLECTION).doc(docId);

    try {
        const result = await db.runTransaction(async (tx) => {
            const doc = await tx.get(ref);
            const currentCount = doc.exists ? (doc.data()?.count || 0) : 0;

            if (currentCount >= maxRequests) {
                return { exceeded: true, count: currentCount };
            }

            tx.set(ref, {
                count: FieldValue.increment(1),
                functionName,
                uid,
                expiresAt: new Date(Date.now() + windowSeconds * 1000),
                updatedAt: FieldValue.serverTimestamp(),
            }, { merge: true });

            return { exceeded: false, count: currentCount + 1 };
        });

        if (result.exceeded) {
            log("WARNING", functionName, "Rate limit exceeded", { uid, count: result.count, maxRequests, windowSeconds });
            throw new HttpsError(
                "resource-exhausted",
                `요청이 너무 많습니다. ${windowSeconds >= 3600 ? Math.floor(windowSeconds / 3600) + "시간" : Math.floor(windowSeconds / 60) + "분"} 후 다시 시도해주세요.`
            );
        }
    } catch (err) {
        // HttpsError는 그대로 재전파
        if (err instanceof HttpsError) throw err;
        if (options.failClosed) {
            log("WARNING", functionName, "Rate limit check failed, rejecting request (failClosed)", { uid, error: (err as Error).message });
            throw new HttpsError("unavailable", "잠시 후 다시 시도해주세요.");
        }
        // Firestore 접근 에러 등은 Rate Limit을 무시하고 통과 (장애 시 기능 차단 방지)
        log("WARNING", functionName, "Rate limit check failed, allowing request", { uid, error: (err as Error).message });
    }
}

/**
 * Rate Limit 검사 (onRequest 함수용 — IP 기반)
 *
 * @param functionName 함수 이름 (예: "holidayProxy")
 * @param ip 클라이언트 IP
 * @param maxRequests 윈도우 내 최대 요청 수
 * @param windowSeconds 시간 윈도우 (초)
 * @returns true면 초과, false면 통과
 */
export async function checkRateLimitByIp(
    functionName: string,
    ip: string,
    maxRequests: number,
    windowSeconds: number
): Promise<boolean> {
    const windowKey = getWindowKey(windowSeconds);
    // IP 를 그대로 문서 ID 에 넣지 않고 해시한다. 예전에는 문자 치환만 해서, 아주 긴 값을 넣으면
    // 문서 ID 길이 한도(1500바이트)를 넘겨 트랜잭션이 실패했고 — 실패는 통과로 처리되므로 —
    // 횟수 제한을 건너뛸 수 있었다(2026-12-13 보안 점검). 해시는 길이가 고정이고 원래 IP 도 남기지 않는다.
    const safeIp = hashKey(ip);
    const docId = `${functionName}:${safeIp}:${windowKey}`;

    const db = getFirestore();
    const ref = db.collection(RATE_LIMIT_COLLECTION).doc(docId);

    try {
        const result = await db.runTransaction(async (tx) => {
            const doc = await tx.get(ref);
            const currentCount = doc.exists ? (doc.data()?.count || 0) : 0;

            if (currentCount >= maxRequests) {
                return true; // exceeded
            }

            tx.set(ref, {
                count: FieldValue.increment(1),
                functionName,
                ipHash: safeIp,
                expiresAt: new Date(Date.now() + windowSeconds * 1000),
                updatedAt: FieldValue.serverTimestamp(),
            }, { merge: true });

            return false; // not exceeded
        });

        if (result) {
            log("WARNING", functionName, "Rate limit exceeded (IP)", { ipHash: safeIp, maxRequests, windowSeconds });
        }
        return result;
    } catch (err) {
        // Firestore 에러 시 Rate Limit을 무시하고 통과
        log("WARNING", functionName, "Rate limit check failed (IP), allowing request", { ipHash: safeIp, error: (err as Error).message });
        return false;
    }
}

/**
 * onCall 요청의 클라이언트 IP. 알 수 없으면 null.
 *
 * 비로그인 공개 콜러블(submitOrgApplication·submitPublicFeedback)은 이메일 같은 자기신고 값으로만
 * 세면 값을 바꿔가며 무제한 호출할 수 있어서 IP 로도 센다. IP 를 모를 때 "unknown" 한 버킷으로
 * 세면 모든 요청이 한 카운터를 공유해 정상 사용자까지 막히므로, 호출부는 null 이면 IP 상한을 건너뛴다.
 */
export function clientIpOf(rawRequest: { ip?: string; headers?: Record<string, unknown> } | undefined): string | null {
    if (!rawRequest) return null;
    // X-Forwarded-For 는 "요청자가 직접 적어 보낸 값들…, 구글 프런트엔드가 붙인 실제 접속 IP" 순서다.
    // 맨 앞 값(그리고 trust proxy 가 켜진 Express 의 req.ip)은 요청자가 마음대로 정할 수 있어서,
    // 요청마다 다른 값을 적으면 IP 상한이 매번 새로 시작됐다(2026-12-13 보안 점검). 그래서 **맨 뒤** 값을 쓴다.
    const forwarded = rawRequest.headers?.["x-forwarded-for"];
    const header = Array.isArray(forwarded) ? forwarded.join(",") : forwarded;
    if (typeof header === "string") {
        const last = header.split(",").map((s) => s.trim()).filter(Boolean).pop();
        if (last && isIP(last)) return last;
    }
    if (typeof rawRequest.ip === "string" && isIP(rawRequest.ip)) return rawRequest.ip;
    return null;
}

/** 횟수 제한 문서 ID 에 쓰는 고정 길이 키 — 입력 길이와 무관하게 32자. */
function hashKey(value: string): string {
    return createHash("sha256").update(value).digest("hex").slice(0, 32);
}

/**
 * 만료된 Rate Limit 문서 정리
 * (주의: 현재 시스템 스케줄러에서 해제되었습니다. 비용 최적화를 위해
 * GCP Firestore 콘솔에서 `expiresAt` 필드에 TTL 정책을 설정하여 수명주기를 자동 관리해야 합니다.)
 */
export async function cleanupExpiredRateLimits(): Promise<number> {
    const db = getFirestore();
    const now = new Date();

    const expired = await db.collection(RATE_LIMIT_COLLECTION)
        .where("expiresAt", "<", now)
        .limit(500)
        .get();

    if (expired.empty) return 0;

    const batch = db.batch();
    expired.docs.forEach((doc) => batch.delete(doc.ref));
    await batch.commit();

    log("INFO", "cleanupRateLimits", `Cleaned up ${expired.size} expired rate limit entries`);
    return expired.size;
}
