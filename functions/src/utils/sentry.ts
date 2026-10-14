/**
 * sentry.ts — Cloud Functions Sentry 초기화
 *
 * @sentry/node로 서버사이드 에러를 수집한다.
 * 프론트엔드와 같은 Sentry 프로젝트를 사용하되,
 * environment: 'cloud-functions' 태그로 구분한다.
 *
 * 테스트 환경(NODE_ENV=test)에서는 Sentry를 초기화하지 않고
 * captureError/flushSentry는 noop으로 동작한다.
 */

import type { NodeOptions } from "@sentry/node";

const DSN = process.env.SENTRY_DSN_FUNCTIONS || "";
const IS_TEST = process.env.NODE_ENV === "test";

/**
 * Sentry 로 보내는 데이터 범위 — **비워 두면 안 된다.**
 * @sentry/node 11 부터 이 옵션을 비우면 사용자 정보(IP)·쿠키·HTTP 요청/응답 본문·DB 쿼리 데이터를
 * 기본으로 수집한다(v10 은 sendDefaultPii 를 비워 두면 수집하지 않았다). callable 요청 본문에는 이용자
 * 이름 등 개인정보가 담기므로, 공식 마이그레이션 가이드(v10-to-v11)의 "v10 기본 유지" 설정을 명시한다.
 * stackFrameVariables(지역 변수 값)는 v10 에서도 켜져 있던 값이라 그대로 둔다(2026-10-14).
 */
const PII_HEADER_DENY = ["forwarded", "-ip", "remote-", "via", "-user"];
export const SENTRY_DATA_COLLECTION: NonNullable<NodeOptions["dataCollection"]> = {
    userInfo: false,
    cookies: false,
    httpHeaders: { request: { deny: PII_HEADER_DENY }, response: { deny: PII_HEADER_DENY } },
    httpBodies: [],
    urlQueryParams: { deny: PII_HEADER_DENY },
    genAI: { inputs: false, outputs: false },
    databaseQueryData: false,
    queues: false,
    graphQL: { document: false, variables: false },
};

interface SentryLike {
    init(options: Pick<NodeOptions, "dsn" | "environment" | "tracesSampleRate" | "dataCollection">): void;
    captureException(error: unknown, options?: { extra?: Record<string, unknown> }): void;
    captureMessage(message: string, options?: { level?: string; extra?: Record<string, unknown> }): void;
    flush(timeoutMs?: number): Promise<boolean>;
}

let _sentry: SentryLike | null = null;
let _sentryInitialized = false;

function getSentry(): SentryLike | null {
    if (_sentryInitialized) return _sentry;
    _sentryInitialized = true;
    
    if (DSN && !IS_TEST) {
        try {
            // 지연 로드 의도: DSN 미설정·테스트 환경에서 @sentry/node 를 아예 로드하지 않아
            // 콜드스타트를 아낀다. 이 함수는 동기 경로라 dynamic import() 로 바꿀 수 없고,
            // tsconfig 가 module: commonjs 이므로 require 는 런타임에 실재한다.
            // eslint-disable-next-line @typescript-eslint/no-require-imports
            _sentry = require("@sentry/node");
            _sentry?.init({
                dsn: DSN,
                environment: "cloud-functions",
                tracesSampleRate: 0,
                dataCollection: SENTRY_DATA_COLLECTION,
            });
        } catch {
            // @sentry/node 로드 실패 시 무시
        }
    }
    return _sentry;
}

import { sendDiscordAlert } from "./discord";

/**
 * Sentry에 에러를 전송한다.
 * DSN이 설정되지 않거나 테스트 환경이면 아무것도 하지 않는다.
 */
export function captureError(error: unknown, context: Record<string, unknown> = {}): void {
    const sentry = getSentry();
    if (!sentry) return;
    
    let errorMessage: string;

    if (error instanceof Error) {
        errorMessage = error.message;
        sentry.captureException(error, { extra: context });
    } else {
        errorMessage = String(error);
        sentry.captureMessage(errorMessage, {
            level: "error",
            extra: context,
        });
    }

    // 디스코드 웹훅 알림 병행 발송 (Fire-and-forget)
    sendDiscordAlert({
        title: "🚨 Cloud Functions Exception",
        description: `**Error:** ${errorMessage}\n\n**Context:**\n\`\`\`json\n${JSON.stringify(context, null, 2)}\n\`\`\``.substring(0, 3999),
        color: 16711680, // Red
    }).catch(() => {});
}

/**
 * Sentry에 경고 메시지를 전송한다.
 */
export function captureWarning(message: string, context: Record<string, unknown> = {}): void {
    const sentry = getSentry();
    if (!sentry) return;
    sentry.captureMessage(message, {
        level: "warning",
        extra: context,
    });
}

/**
 * 비동기 핸들러의 에러를 Sentry에 flush한다.
 * Cloud Functions의 짧은 수명주기에서 이벤트가 유실되지 않도록 보장.
 */
export async function flushSentry(timeoutMs = 2000): Promise<void> {
    if (!_sentry) return;
    await _sentry.flush(timeoutMs);
}
