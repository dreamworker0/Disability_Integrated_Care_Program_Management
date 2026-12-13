/**
 * sentry.ts — Cloud Functions Sentry 초기화
 *
 * @sentry/node로 서버사이드 에러를 수집한다.
 * 프론트엔드와 같은 Sentry 프로젝트를 사용하되,
 * environment: 'cloud-functions' 태그로 구분한다.
 *
 * 테스트 환경(NODE_ENV=test)에서는 Sentry를 초기화하지 않는다(Sentry 쪽 동작은 noop).
 *
 * Discord 알림 경로는 **captureError 하나**다 — Sentry 초기화 여부와 무관하게 에러당 1회 보낸다.
 * 예전에는 captureError 가 Sentry 미초기화 시 조기 반환해 Discord 도 보내지 않았고, helpers.log("ERROR")
 * 가 captureError 에 더해 sendDiscordAlert 를 따로 불러 DSN 이 설정된 운영에서는 에러마다 Discord 가
 * 2건 나갔다. 발송 Promise 는 추적해 두고 flushSentry() 가 함께 기다린다 — Gen2 에서 응답 후
 * 기다리지 않은 Promise 는 CPU 회수로 유실될 수 있다(wrapHttps/wrapHandler 가 종료 전에 flush 한다).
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
/** 마지막 flush 이후 Sentry 로 보낸 이벤트 수 — 0 이면 flush 를 생략해 정상 경로 지연을 없앤다. */
let _unflushedSentryEvents = 0;
/** 아직 끝나지 않은 Discord 발송 */
const _pendingDiscordAlerts = new Set<Promise<void>>();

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
import { redactPiiContext } from "./piiMask";

/** Discord 발송을 시작하고 추적한다. 실패는 흡수한다(알림 실패가 본 처리를 깨면 안 된다). */
function trackDiscordAlert(options: Parameters<typeof sendDiscordAlert>[0]): void {
    let sent: Promise<void>;
    try {
        sent = sendDiscordAlert(options); // 동기적으로 시작 — 호출 직후 발송이 이미 나가 있다
    } catch (e: unknown) {
        sent = Promise.reject(e);
    }
    const p: Promise<void> = sent
        .catch((e: unknown) => console.error("[Discord] 발송 실패", e))
        .finally(() => {
            _pendingDiscordAlerts.delete(p);
        });
    _pendingDiscordAlerts.add(p);
}

/**
 * 에러를 Sentry(설정돼 있으면)와 Discord(항상)로 보낸다 — 에러 알림의 단일 경로.
 * Discord 발송은 추적되며 flushSentry() 가 기다린다.
 * context.function 이 있으면 Discord 제목에 함수 이름을 싣는다(helpers.log 가 넘긴다).
 */
export function captureError(error: unknown, context: Record<string, unknown> = {}): void {
    const errorMessage = error instanceof Error ? error.message : String(error);

    const sentry = getSentry();
    if (sentry) {
        if (error instanceof Error) {
            sentry.captureException(error, { extra: context });
        } else {
            sentry.captureMessage(errorMessage, {
                level: "error",
                extra: context,
            });
        }
        _unflushedSentryEvents++;
    }

    const fn = typeof context.function === "string" && context.function ? context.function : null;
    let contextJson: string;
    try {
        // Discord 는 외부 공용 채널이다 — 이메일·전화번호 키는 가려서 싣는다(utils/piiMask.ts).
        // Sentry 쪽은 dataCollection 설정이 이미 개인정보를 걸러 원문 context 를 그대로 둔다.
        contextJson = JSON.stringify(redactPiiContext(context), null, 2);
    } catch {
        contextJson = "(직렬화 불가)";
    }
    const fence = "```";
    trackDiscordAlert({
        title: fn ? `🚨 Cloud Function Error: ${fn}` : "🚨 Cloud Functions Exception",
        description: `**Error:** ${errorMessage}\n\n**Context:**\n${fence}json\n${contextJson}\n${fence}`.substring(0, 3999),
        color: 16711680, // Red
    });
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
    _unflushedSentryEvents++;
}

/**
 * 보낸 알림(Sentry 이벤트 + 진행 중인 Discord 발송)이 끝날 때까지 기다린다.
 * Cloud Functions의 짧은 수명주기에서 이벤트가 유실되지 않도록 핸들러 종료 전에 부른다.
 * 보낼 것이 없으면 즉시 끝난다. 어느 쪽이 실패해도 throw 하지 않는다.
 */
export async function flushSentry(timeoutMs = 2000): Promise<void> {
    const tasks: Promise<unknown>[] = [..._pendingDiscordAlerts];
    if (_sentry && _unflushedSentryEvents > 0) {
        _unflushedSentryEvents = 0;
        tasks.push(_sentry.flush(timeoutMs));
    }
    if (tasks.length === 0) return;
    await Promise.allSettled(tasks);
}
