/**
 * Cloud Functions 상태 리포트(`npm run health`)의 순수 로직.
 *
 * 파일·프로세스 IO 는 `scripts/check-functions-health.ts` 가 맡고, 여기는 테스트할 수 있는
 * 판정만 둔다(`publicInvokerPolicy.ts` 와 같은 나눔).
 *
 * ## 2026-11 감사 P2 에서 고친 것
 *
 * 예전 스크립트는 **아무것도 점검하지 못하면서 늘 exit 0 으로 끝났다.**
 *  - `functions:log --limit 100` — firebase-tools 에 `--limit` 옵션이 없다(`-n, --lines`).
 *    명령이 즉시 실패했고, catch 가 경고만 찍고 정상 종료했다.
 *  - `.firebaserc` 의 projects 가 일부러 비어 있어(원본 운영 프로젝트 오배포 방지) `--project` 없이는
 *    어떤 프로젝트의 로그도 읽지 못한다.
 *  - `2>/dev/null` 을 execSync 셸 문자열에 넣어 Windows(cmd.exe)에서는 경로 오류가 났다.
 *  - 함수 목록을 손으로 적어 두어 이미 삭제된 함수(`autoVerifyDocument`·`cleanupRateLimits`)를
 *    찾고, 실제 export 30여 개 중 8개만 집계했다.
 *  - 줄에 "error" 글자가 있는지로 셌다 — `errorCount: 0` 같은 정상 로그도 에러로 셌다.
 *
 * 그래서 함수 목록은 `functions/src/index.ts` 에서 유도하고, 로그는 `--json` 으로 받아
 * Cloud Logging 의 `severity` 로 센다.
 */

/** `functions/src/index.ts` 의 re-export 한 줄 — `publicInvokerPolicy.deriveFunctions` 와 같은 형태. */
const EXPORT_RE = /export \{ (\w+) \} from "\.\/([^"]+)"/g;

/** index.ts 에서 배포되는 함수 이름(= export 이름)을 순서대로 뽑는다. */
export function exportedFunctionNames(indexSource: string): string[] {
    return [...indexSource.matchAll(EXPORT_RE)].map(match => match[1]);
}

/** 기본 조회 줄 수 — firebase-tools 기본값(35)은 하루치 점검에 너무 적다. */
export const DEFAULT_LOG_LINES = 200;
/** Cloud Logging API 한 번에 받을 수 있는 상한(entries.list pageSize). */
export const MAX_LOG_LINES = 1000;

/** Firebase 프로젝트 ID 형태 — 셸·인자 주입을 막기 위해 실행 전에 검사한다. */
const PROJECT_ID_RE = /^[a-z][a-z0-9-]{4,28}[a-z0-9]$/;

export function isValidProjectId(projectId: string): boolean {
    return PROJECT_ID_RE.test(projectId);
}

/**
 * `firebase-tools` 에 넘길 인자. 셸을 거치지 않고 node 로 CLI 진입점을 직접 실행하므로
 * Windows·Linux 모두 같은 인자 배열을 쓴다.
 *
 * `--json` 이면 firebase-tools 가 콘솔 로거를 끄고 stdout 에 `{ status, result }` JSON 하나만 쓴다.
 */
export function buildLogArgs(projectId: string, lines: number): string[] {
    if (!isValidProjectId(projectId)) {
        throw new Error(`프로젝트 ID 형태가 아니다: ${JSON.stringify(projectId)}`);
    }
    if (!Number.isInteger(lines) || lines < 1 || lines > MAX_LOG_LINES) {
        throw new Error(`--lines 는 1~${MAX_LOG_LINES} 사이 정수여야 한다: ${lines}`);
    }
    return ['functions:log', '--json', '--lines', String(lines), '--project', projectId];
}

export interface LogEntry {
    severity?: string;
    timestamp?: string;
    /** gen1 은 function_name, gen2(Cloud Run)는 service_name(소문자) */
    resource?: { labels?: { function_name?: string; service_name?: string } };
    textPayload?: string;
    jsonPayload?: unknown;
}

export type ParseResult = { ok: true; entries: LogEntry[] } | { ok: false; error: string };

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** `firebase-tools functions:log --json` 의 stdout 을 해석한다. 형태가 다르면 실패로 돌려준다. */
export function parseLogOutput(stdout: string): ParseResult {
    let parsed: unknown;
    try {
        parsed = JSON.parse(stdout.trim());
    } catch {
        return { ok: false, error: `JSON 이 아닌 출력: ${stdout.trim().slice(0, 200) || '(빈 출력)'}` };
    }
    if (!isRecord(parsed)) return { ok: false, error: '예상과 다른 JSON 형태' };
    if (parsed.status !== 'success') {
        return { ok: false, error: typeof parsed.error === 'string' ? parsed.error : `status=${String(parsed.status)}` };
    }
    // 로그가 하나도 없으면 firebase-tools 는 result 로 빈 배열(또는 undefined)을 준다
    if (parsed.result === undefined || parsed.result === null) return { ok: true, entries: [] };
    if (!Array.isArray(parsed.result)) return { ok: false, error: 'result 가 배열이 아니다' };
    return { ok: true, entries: parsed.result.filter(isRecord).map(toLogEntry) };
}

/** 외부 JSON 을 캐스팅하지 않고 필요한 필드만 형태를 확인해 옮긴다. */
function toLogEntry(raw: Record<string, unknown>): LogEntry {
    const str = (value: unknown): string | undefined => (typeof value === 'string' ? value : undefined);
    const labels = isRecord(raw.resource) && isRecord(raw.resource.labels) ? raw.resource.labels : {};
    return {
        severity: str(raw.severity),
        timestamp: str(raw.timestamp),
        resource: { labels: { function_name: str(labels.function_name), service_name: str(labels.service_name) } },
        textPayload: str(raw.textPayload),
        jsonPayload: raw.jsonPayload,
    };
}

/** Cloud Logging severity 중 에러로 셀 것(ERROR 이상). */
const ERROR_SEVERITIES = new Set(['ERROR', 'CRITICAL', 'ALERT', 'EMERGENCY']);

export interface HealthSummary {
    total: number;
    errors: number;
    warnings: number;
    /** 함수별 에러 수 — 키는 index.ts 의 export 이름(대소문자 복원). 많은 순. */
    errorsByFunction: Array<[string, number]>;
    /** index.ts 에 없는 이름으로 찍힌 로그의 출처 — 삭제됐는데 배포에 남은 함수일 수 있다. */
    unknownSources: string[];
}

/**
 * 로그 항목의 출처를 index.ts 의 함수 이름으로 되돌린다. gen2 는 Cloud Run 서비스 이름이
 * 소문자(`ocrDocument` → `ocrdocument`)이므로 대소문자 무시로 맞춘다.
 */
function sourceName(
    entry: LogEntry,
    knownFunctions: readonly string[]
): { name: string; known: boolean; labelled: boolean } {
    // 실측(2026-11): 일부 cloud_function 항목은 function_name 이 빈 문자열이다 — `??` 가 아니라 `||`.
    const raw = entry.resource?.labels?.function_name || entry.resource?.labels?.service_name || '';
    if (raw === '') return { name: NO_SOURCE, known: false, labelled: false };
    const match = knownFunctions.find(fn => fn.toLowerCase() === raw.toLowerCase());
    return match ? { name: match, known: true, labelled: true } : { name: raw, known: false, labelled: true };
}

/** 출처 라벨이 없는 항목의 표시 이름(배포 감사 로그 등). 에러면 집계하되 "남은 함수" 후보로 보지 않는다. */
export const NO_SOURCE = '(출처 없음)';

export function summarizeLogs(entries: readonly LogEntry[], knownFunctions: readonly string[]): HealthSummary {
    let errors = 0;
    let warnings = 0;
    const byFunction = new Map<string, number>();
    const unknown = new Set<string>();

    for (const entry of entries) {
        const severity = (entry.severity ?? '').toUpperCase();
        const source = sourceName(entry, knownFunctions);
        if (!source.known && source.labelled) unknown.add(source.name);

        if (ERROR_SEVERITIES.has(severity)) {
            errors++;
            byFunction.set(source.name, (byFunction.get(source.name) ?? 0) + 1);
        } else if (severity === 'WARNING') {
            warnings++;
        }
    }

    return {
        total: entries.length,
        errors,
        warnings,
        errorsByFunction: [...byFunction.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])),
        unknownSources: [...unknown].sort(),
    };
}

/** 사람이 읽을 결론 한 줄. */
export function verdict(errors: number): string {
    if (errors === 0) return '✅ 최근 로그에 에러 없음';
    if (errors <= 5) return `⚠️  소수 에러 발견 (${errors}회). 모니터링을 계속하세요.`;
    return `🚨 에러 빈도 높음 (${errors}회)! 점검이 필요합니다.`;
}
