/**
 * helpers — Cloud Functions 공통 유틸리티
 * 구조화 로깅, HTTP 에러 래퍼, Callable 에러 래퍼
 */
import type { Request, Response } from "express";
import { getAuth } from "firebase-admin/auth";
import { HttpsError } from "firebase-functions/v2/https";
import { captureError, flushSentry } from "./sentry";

type Severity = "DEBUG" | "INFO" | "WARNING" | "ERROR";

/**
 * HTTP 요청에서 Firebase Auth ID 토큰을 검증
 * Authorization: Bearer <idToken> 헤더에서 토큰을 추출하여 검증한다.
 * @returns 검증된 사용자 UID, 실패 시 null
 */
export async function verifyAuthToken(req: Request): Promise<string | null> {
    const authHeader = req.headers.authorization;
    if (!authHeader?.startsWith("Bearer ")) return null;
    const idToken = authHeader.slice(7);
    try {
        const decoded = await getAuth().verifyIdToken(idToken);
        return decoded.uid;
    } catch {
        return null;
    }
}

/**
 * 구조화 로깅 — Cloud Logging에서 severity 기반 필터링 가능
 */
export function log(severity: Severity, functionName: string, message: string, extra: Record<string, unknown> = {}): void {
    const entry = {
        severity,
        function: functionName,
        message,
        timestamp: new Date().toISOString(),
        ...extra,
    };

    if (severity === "ERROR") {
        console.error(JSON.stringify(entry));
        // Sentry + Discord 는 captureError 한 곳에서 보낸다(에러당 Discord 1회 — sentry.ts 머리 주석).
        // 발송은 추적되며 wrapHttps/wrapHandler 가 종료 전에 flushSentry() 로 기다린다.
        captureError(new Error(message), { function: functionName, ...extra });
    } else if (severity === "WARNING") {
        console.warn(JSON.stringify(entry));
    } else if (severity === "DEBUG") {
        console.debug(JSON.stringify(entry));
    } else {
        console.log(JSON.stringify(entry));
    }
}

/**
 * onRequest 핸들러용 에러 래퍼
 * try-catch를 감싸서 일관된 에러 응답과 구조화 로깅 제공
 */
export function wrapHttps(functionName: string, handler: (req: Request, res: Response) => Promise<void>): (req: Request, res: Response) => Promise<void> {
    return async (req: Request, res: Response) => {
        try {
            await handler(req, res);
            // 핸들러가 log("ERROR") 후 정상 종료한 경우에도 발송을 기다린다(보낼 게 없으면 즉시 끝).
            await flushSentry();
        } catch (err: unknown) {
            const error = err as Error;
            log("ERROR", functionName, error.message, {
                stack: error.stack,
                method: req.method,
                path: req.path,
            });
            await flushSentry(); // Sentry 이벤트 + Discord 발송 완료 대기
            if (!res.headersSent) {
                res.status(500).json({ error: `${functionName} 처리 중 오류가 발생했습니다.` });
            }
        }
    };
}

/**
 * onCall / onDocumentCreated 등 비-HTTP 핸들러용 에러 래퍼
 *
 * - HttpsError (클라이언트 에러: invalid-argument, resource-exhausted 등):
 *   WARNING 레벨로만 로깅 → Discord 알림 없음
 * - 그 외 예상치 못한 시스템 오류:
 *   ERROR 레벨로 로깅 → Discord 알림 발송
 */
export function wrapHandler<T extends unknown[], R>(functionName: string, handler: (...args: T) => Promise<R>): (...args: T) => Promise<R> {
    return async (...args: T) => {
        try {
            return await handler(...args);
        } catch (err: unknown) {
            const error = err as Error;
            if (err instanceof HttpsError) {
                // 클라이언트 에러 — Discord 알림 없이 WARNING만 기록
                log("WARNING", functionName, `[${err.code}] ${error.message}`);
            } else {
                // 예상치 못한 시스템 오류 — ERROR + Discord 알림
                log("ERROR", functionName, error.message, { stack: error.stack });
            }
            throw err; // 호출자에게 에러 전파
        } finally {
            // 성공·실패 모두 — 핸들러 안의 log("ERROR") 발송까지 끝난 뒤 반환한다(보낼 게 없으면 즉시 끝).
            await flushSentry();
        }
    };
}
