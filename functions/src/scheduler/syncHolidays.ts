/**
 * syncHolidays — 매주 월요일 오전 6시에 공공데이터 포털 공휴일 정보를 가져와 Firestore에 캐싱
 *
 * 임시공휴일(대통령 선거일 등)이 수시로 지정될 수 있으므로 매주 갱신한다.
 * 클라이언트는 Firestore 캐시만 읽고, 공공 API를 직접 호출하지 않는다.
 *
 * ## 실패는 하루 단위로 무시하고, 일주일 단위로만 알린다
 *
 * 공휴일 캐시는 하루 늦게 갱신돼도 서비스에 영향이 없다(이미 저장된 캐시를 계속 읽는다).
 * 반대로 몇 주째 갱신이 안 되면 임시공휴일이 누락돼 실제 문제가 된다.
 * 그래서 개별 호출 실패는 WARNING 으로만 남기고(= Discord/Sentry 알림 없음),
 * **마지막 성공이 HOLIDAY_STALE_ALERT_DAYS(7일) 이상 지났고, 그게 첫 실패도 아닐 때만**
 * ERROR 로 승격한다 — 두 조건이 모두 필요하다(HOLIDAY_MIN_CONSECUTIVE_FAILURES 주석 참고).
 * 승격 후에도 같은 주기(7일)마다 한 번씩만 알린다 — `_sync.lastAlertAt` 참고.
 *
 * 2026-08-31 사고: data.go.kr 타임아웃 한 번에 Discord 알림이 8건 쏟아졌다.
 *   - 실패한 연도마다 ERROR 로그 → 연 2건
 *   - 연도를 순차로 돌아 10s×3회 + 백오프 = 연당 약 33초, 2개 연도면 60초 timeoutSeconds 초과
 *   - 타임아웃으로 함수가 실패 처리되어 retryCount: 3 만큼 재시도 → 총 4회 실행 → 2×4 = 8건
 * 그래서 (1) 연도별 호출을 병렬로 돌려 예산을 연 1회분으로 줄이고,
 * (2) timeoutSeconds 에 여유를 두고, (3) 스케줄 재시도를 끈다(프로젝트 관례: retryCount 0).
 * 주 1회 스케줄이므로 한 번 걸러도 다음 주에 따라잡고, 그 사이 캐시는 그대로 유효하다.
 *
 * ## data.go.kr 이 막히면 구글 공휴일 피드로 채운다
 *
 * 2026-11-08 부터 GCP → data.go.kr 이 매번 타임아웃이었다(국내 PC 에서는 정상 — GCP 발신 IP 를
 * 받지 않는다). 두 번째 실패(11-15)에 Sentry DISABILITY-INTEGRATED-CARE-6 이 재발했다.
 * 우리 쪽에서 풀 수 없는 차단이라, 실패한 연도는 구글 캘린더 공개 피드로 보충한다
 * (`utils/googleHolidayCalendar.ts`). 보충은 **기존 캐시에 없는 날짜만 더한다** — data.go.kr 이
 * 준 이름·날짜를 덮어쓰거나 지우지 않는다. 보충까지 실패한 연도만 아래 실패 규칙을 탄다.
 */
import { onSchedule } from "firebase-functions/v2/scheduler";
import { defineString } from "firebase-functions/params";
import { getFirestore, FieldValue, type DocumentData } from "firebase-admin/firestore";
import { fetchWithRetry } from "../utils/fetchWithRetry";
import { buildHolidayApiUrl, redactServiceKey } from "../utils/holidayApi";
import { GOOGLE_KR_HOLIDAY_ICS_URL, parseKoreanPublicHolidaysIcs } from "../utils/googleHolidayCalendar";
import { log } from "../utils/helpers";

const HOLIDAY_API_KEY = defineString("HOLIDAY_API_KEY");

const DAY_MS = 24 * 60 * 60 * 1000;

/** 이 기간 이상 "한 번도 성공하지 못한" 상태가 이어지면 ERROR(=알림) 후보가 된다. */
export const HOLIDAY_STALE_ALERT_DAYS = 7;

/**
 * ERROR 로 올리기 전에 필요한 최소 연속 실패 횟수(이번 실패 포함).
 *
 * 2026-09-21 사고: 주 1회 스케줄에서 **첫 실패가 곧바로 알림**이 됐다.
 * 마지막 성공이 언제나 "직전 주 실행"이므로 staleDays 는 항상 정확히 7 로 떨어지고,
 * 임계값도 7이라 `staleDays >= HOLIDAY_STALE_ALERT_DAYS` 가 그 경계에서 바로 참이 된다.
 * 실제 이벤트: `consecutiveFailures=1, staleDays=7`, 원인은 data.go.kr 타임아웃 한 번.
 * 임계값(7일)과 스케줄 주기(7일)가 같은 탓에 "며칠째 실패인가"만으로는
 * **한 번 거른 것**과 **몇 주째 고장난 것**을 구분할 수 없었다 — 위 헤더가 무시하겠다고
 * 적어 둔 바로 그 경우가 매번 알림이 된 셈이다.
 *
 * 그래서 일수와 **별개로** "이번이 첫 실패는 아닐 것"을 함께 요구한다.
 * 일수만 올리면(예: 14일) 두 번째 실패가 다시 같은 경계에 정확히 걸쳐서, 스케줄이 조금만
 * 일찍 돌아도 알림이 통째로 한 주기 밀린다. 그래서 주기와 무관한 조건을 쓴다.
 */
export const HOLIDAY_MIN_CONSECUTIVE_FAILURES = 2;

/**
 * 동기화 상태 메타데이터. `system/holidays` 문서에 `_sync` 필드로 함께 저장한다.
 *
 * 이 문서는 연도 문자열을 키로 쓰지만(`{ "2026": { ... } }`), 읽는 쪽(클라이언트
 * `fetchPublicHolidays`, `sendInactiveOrgAlimtalkScheduled`)은 모두 연도 키로 직접
 * 인덱싱하므로 키를 순회하지 않는다. 따라서 밑줄로 시작하는 메타 필드를 같은 문서에
 * 두어도 안전하다(별도 문서로 나누면 읽기가 한 번 더 늘어난다).
 */
export interface HolidaySyncState {
    /** 요청한 연도를 모두 받아온 마지막 시각(ISO) */
    lastSuccessAt?: string;
    /** 마지막 성공 이후 처음 실패한 시각(ISO). 성공하면 지운다. */
    failingSince?: string;
    /** 마지막 실패 시각(ISO) */
    lastFailureAt?: string;
    /** 마지막 실패 사유(서비스 키는 가린 상태) */
    lastFailureReason?: string;
    /** 연속 실패 횟수 */
    consecutiveFailures?: number;
    /** 마지막으로 ERROR(=알림)까지 올린 시각(ISO) */
    lastAlertAt?: string;
    /** data.go.kr 실패를 구글 피드로 메운 마지막 시각(ISO). data.go.kr 이 다 성공하면 지운다. */
    lastFallbackAt?: string;
    /** 그때의 data.go.kr 실패 사유 — 차단이 계속되는지 문서만 보고 알 수 있게 남긴다 */
    lastFallbackReason?: string;
}

type HolidayMap = Record<string, string>;

/**
 * 보충 데이터에서 기존 캐시에 **없는 날짜만** 고른다.
 *
 * 문서는 `set(..., { merge: true })` 로 쓰므로 고른 날짜만 넘기면 기존 날짜는 그대로 남는다.
 * 전체를 넘기면 data.go.kr 이 준 이름("기독탄신일")이 구글 이름("크리스마스")으로 바뀌고,
 * 구글이 빠뜨린 날(2027-02-06)은 원래 캐시에 남아 있으니 지울 이유도 없다.
 */
export function pickMissingDates(existing: HolidayMap | undefined, incoming: HolidayMap): HolidayMap {
    const added: HolidayMap = {};
    for (const [date, name] of Object.entries(incoming)) {
        if (!existing || !(date in existing)) added[date] = name;
    }
    return added;
}

export interface StaleDecision {
    /** 이번 실패를 남길 심각도. ERROR 만 Discord/Sentry 알림으로 이어진다. */
    severity: "WARNING" | "ERROR";
    /** 마지막 성공(없으면 최초 실패) 이후 경과 일수 */
    staleDays: number;
}

function parseMs(iso: string | undefined): number | null {
    if (!iso) return null;
    const ms = Date.parse(iso);
    return Number.isNaN(ms) ? null : ms;
}

/**
 * 실패를 그냥 넘길지(WARNING) 알림까지 올릴지(ERROR) 판단한다.
 *
 * `state` 는 **이번 실패를 반영하기 전** 값이다(호출 측 `prevState`). 따라서 이번 실패까지
 * 포함한 연속 실패 횟수는 `(state.consecutiveFailures ?? 0) + 1` 이다.
 *
 * - 기준 시점은 `lastSuccessAt`, 없으면 `failingSince`(=이번 연속 실패의 시작), 둘 다 없으면 지금.
 *   → 메타데이터가 없는 기존 문서/신규 배포 직후에는 항상 WARNING 에서 시작한다.
 * - ERROR 는 아래 셋이 모두 맞을 때만:
 *   1. `staleDays >= staleAlertDays` — 캐시가 실제로 낡았고,
 *   2. 연속 실패가 `HOLIDAY_MIN_CONSECUTIVE_FAILURES` 회 이상 — 한 번 거른 게 아니라 못 따라잡았고,
 *   3. 마지막 알림으로부터 `staleAlertDays` 가 지났다 — 고장이 이어져도 알림은 7일에 한 번이다.
 */
export function decideStaleSeverity(
    state: HolidaySyncState | undefined,
    nowMs: number,
    staleAlertDays: number = HOLIDAY_STALE_ALERT_DAYS,
): StaleDecision {
    const since = parseMs(state?.lastSuccessAt) ?? parseMs(state?.failingSince) ?? nowMs;
    const staleDays = Math.max(0, Math.floor((nowMs - since) / DAY_MS));

    if (staleDays < staleAlertDays) return { severity: "WARNING", staleDays };

    // 스케줄 주기와 임계값이 같으면 첫 실패가 곧바로 임계에 걸린다(2026-09-21). 일수와 별개로,
    // "다음 실행도 따라잡지 못했다"는 증거인 연속 실패 횟수를 함께 요구한다.
    const failureCount = (state?.consecutiveFailures ?? 0) + 1;
    if (failureCount < HOLIDAY_MIN_CONSECUTIVE_FAILURES) return { severity: "WARNING", staleDays };

    const lastAlertMs = parseMs(state?.lastAlertAt);
    if (lastAlertMs !== null && nowMs - lastAlertMs < staleAlertDays * DAY_MS) {
        return { severity: "WARNING", staleDays };
    }
    return { severity: "ERROR", staleDays };
}

type HolidayApiItem = { isHoliday: string; locdate: number; dateName: string };

/** 한 해 공휴일을 조회해 `{ 'YYYY-MM-DD': '공휴일명' }` 으로 돌려준다. 실패하면 throw. */
async function fetchHolidaysForYear(apiKey: string, year: number): Promise<Record<string, string>> {
    const response = await fetchWithRetry(buildHolidayApiUrl(apiKey, year, 100), {
        timeoutMs: 10000,
        retries: 2,
    });

    if (!response.ok) {
        // 상태 코드만으로는 원인을 가릴 수 없다 — 400(키 형태 깨짐)과
        // 401(키 없음·미등록)이 겉보기에 같은 실패로 보인다. data.go.kr 은
        // 사유를 본문에 담아 주므로(SERVICE_KEY_IS_NOT_REGISTERED_ERROR 등)
        // 함께 남긴다. 이게 없어서 2026-08-17 원인 추적이 길어졌다.
        const body = await response.text().catch(() => "");
        throw new Error(`HTTP ${response.status} ${redactServiceKey(body).slice(0, 300)}`.trim());
    }

    const data = await response.json() as {
        response?: { body?: { items?: { item?: HolidayApiItem[] | HolidayApiItem } } };
    };
    const items = data?.response?.body?.items?.item;

    const map: Record<string, string> = {};
    if (items) {
        const list = Array.isArray(items) ? items : [items];
        list.forEach((item) => {
            if (item.isHoliday === "Y") {
                const locdate = String(item.locdate);
                const dateStr = `${locdate.slice(0, 4)}-${locdate.slice(4, 6)}-${locdate.slice(6, 8)}`;
                map[dateStr] = item.dateName;
            }
        });
    }
    return map;
}

/** 구글 공휴일 피드 원문. 실패하면 throw. 한 파일에 여러 해가 들어 있어 한 번만 받는다. */
async function fetchGoogleHolidayIcs(): Promise<string> {
    const response = await fetchWithRetry(GOOGLE_KR_HOLIDAY_ICS_URL, { timeoutMs: 10000, retries: 1 });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return response.text();
}

export const syncHolidaysScheduled = onSchedule(
    {
        schedule: "0 6 * * 1",   // 매주 월요일 오전 6시
        timeZone: "Asia/Seoul",
        // 실패해도 다음 주에 따라잡으면 되는 작업이다. 재시도를 켜 두면 같은 장애에
        // 알림만 4배로 늘어난다(2026-08-31). 프로젝트 관례도 스케줄은 retryCount: 0.
        retryCount: 0,
        // 연도별 호출은 병렬이라 최악이 약 33초, 구글 피드 보충이 최악 약 21초 —
        // 합쳐 1분 안팎이고, 백오프·콜드스타트 여유를 둔다.
        timeoutSeconds: 120,
    },
    async () => {
        const db = getFirestore();
        const docRef = db.collection("system").doc("holidays");
        const nowMs = Date.now();
        const nowIso = new Date(nowMs).toISOString();

        try {
            const apiKey = HOLIDAY_API_KEY.value();
            const currentYear = new Date().getFullYear();
            const yearsToFetch = [currentYear, currentYear + 1];

            // 이전 캐시와 동기화 상태를 먼저 읽는다(신선도 판단 + 보충 시 기존 날짜 보존).
            let prevData: DocumentData | undefined;
            let prevState: HolidaySyncState | undefined;
            try {
                const snap = await docRef.get();
                prevData = snap.data() as DocumentData | undefined;
                prevState = prevData?._sync as HolidaySyncState | undefined;
            } catch (readErr: unknown) {
                // 상태를 못 읽어도 동기화 자체는 계속한다. 판단만 보수적으로(=WARNING) 간다.
                log("WARNING", "syncHolidays", "이전 동기화 상태 조회 실패", { error: (readErr as Error).message });
            }

            const settled = await Promise.all(
                yearsToFetch.map(async (year) => {
                    try {
                        const map = await fetchHolidaysForYear(apiKey, year);
                        return { year, map };
                    } catch (fetchErr: unknown) {
                        return { year, error: redactServiceKey((fetchErr as Error).message) };
                    }
                }),
            );

            const holidaysData: Record<string, HolidayMap> = {};
            const apiFailures: { year: number; error: string }[] = [];
            for (const result of settled) {
                if (result.map) {
                    holidaysData[result.year] = result.map;
                    log("INFO", "syncHolidays", `${result.year}년 공휴일 ${Object.keys(result.map).length}개 조회 완료`);
                } else {
                    // 개별 연도 실패는 여기서 알리지 않는다. 보충을 해 보고, 그래도 안 되면 신선도로 한 번만 판단한다.
                    apiFailures.push({ year: result.year, error: result.error ?? "알 수 없는 오류" });
                    log("WARNING", "syncHolidays", `${result.year}년 공휴일 API 호출 실패`, { error: result.error });
                }
            }

            // data.go.kr 이 실패한 연도는 구글 공휴일 피드로 보충한다(헤더 참고).
            const failures: string[] = [];
            const fallbackYears: number[] = [];
            if (apiFailures.length > 0) {
                let ics: string | null = null;
                let icsError = "";
                try {
                    ics = await fetchGoogleHolidayIcs();
                } catch (icsErr: unknown) {
                    icsError = (icsErr as Error).message;
                }
                for (const { year, error } of apiFailures) {
                    const fromIcs = ics ? parseKoreanPublicHolidaysIcs(ics, year) : {};
                    if (Object.keys(fromIcs).length === 0) {
                        // 피드를 못 받았거나 그 해가 아직 피드에 없다 — 보충 실패로 본다.
                        failures.push(`${year}년: ${error} (구글 피드: ${icsError || "해당 연도 없음"})`);
                        continue;
                    }
                    const prevYear = prevData?.[String(year)] as HolidayMap | undefined;
                    const added = pickMissingDates(prevYear, fromIcs);
                    if (Object.keys(added).length > 0) holidaysData[year] = added;
                    fallbackYears.push(year);
                    log("INFO", "syncHolidays",
                        `${year}년 공휴일을 구글 피드로 보충 (${Object.keys(fromIcs).length}개 중 새 날짜 ${Object.keys(added).length}개)`);
                }
            }

            if (failures.length === 0) {
                // merge: true 는 중첩 맵도 병합하므로, 회복했을 때 실패 흔적을 명시적으로 지운다.
                // 남겨 두면 다음 장애의 신선도·알림 주기 계산이 지난 장애 값에 끌려간다.
                // 보충으로 메운 경우도 성공이다 — "임시공휴일 누락"이라는 알림의 이유가 사라졌다.
                // 대신 data.go.kr 실패 흔적(lastFallback*)을 남기고 WARNING 으로 기록한다.
                const cleared = FieldValue.delete();
                const apiReason = apiFailures.map((f) => `${f.year}년: ${f.error}`).join(" / ").slice(0, 500);
                await docRef.set({
                    ...holidaysData,
                    _sync: {
                        lastSuccessAt: nowIso,
                        consecutiveFailures: 0,
                        failingSince: cleared,
                        lastFailureAt: cleared,
                        lastFailureReason: cleared,
                        lastAlertAt: cleared,
                        lastFallbackAt: fallbackYears.length > 0 ? nowIso : cleared,
                        lastFallbackReason: fallbackYears.length > 0 ? apiReason : cleared,
                    },
                }, { merge: true });
                if (fallbackYears.length > 0) {
                    log("WARNING", "syncHolidays",
                        `data.go.kr 호출 실패 — ${fallbackYears.join(", ")}년은 구글 공휴일 피드로 보충해 캐시를 갱신했습니다`,
                        { reason: apiReason });
                } else {
                    log("INFO", "syncHolidays", "Firestore 공휴일 캐시 갱신 완료");
                }
                return;
            }

            // 일부라도 받아왔으면 캐시는 갱신한다(있는 데이터를 버릴 이유가 없다).
            const decision = decideStaleSeverity(prevState, nowMs);
            const reason = failures.join(" / ");
            const syncState: HolidaySyncState = {
                ...(prevState?.lastSuccessAt ? { lastSuccessAt: prevState.lastSuccessAt } : {}),
                failingSince: prevState?.failingSince ?? nowIso,
                lastFailureAt: nowIso,
                lastFailureReason: reason.slice(0, 500),
                consecutiveFailures: (prevState?.consecutiveFailures ?? 0) + 1,
                ...(decision.severity === "ERROR"
                    ? { lastAlertAt: nowIso }
                    : (prevState?.lastAlertAt ? { lastAlertAt: prevState.lastAlertAt } : {})),
                ...(prevState?.lastFallbackAt ? { lastFallbackAt: prevState.lastFallbackAt } : {}),
                ...(prevState?.lastFallbackReason ? { lastFallbackReason: prevState.lastFallbackReason } : {}),
            };
            await docRef.set({ ...holidaysData, _sync: syncState }, { merge: true });

            const detail = {
                staleDays: decision.staleDays,
                consecutiveFailures: syncState.consecutiveFailures,
                reason: syncState.lastFailureReason,
                lastSuccessAt: syncState.lastSuccessAt ?? "기록 없음",
            };
            if (decision.severity === "ERROR") {
                log("ERROR", "syncHolidays",
                    `공휴일 동기화가 ${decision.staleDays}일째 실패 중 — 임시공휴일이 누락될 수 있습니다`, detail);
            } else {
                // 하루 이틀 실패는 캐시가 그대로 유효하므로 알리지 않는다.
                log("WARNING", "syncHolidays",
                    `공휴일 동기화 실패(캐시 유지, ${HOLIDAY_STALE_ALERT_DAYS}일 이상 이어지면 알림)`, detail);
            }
        } catch (error: unknown) {
            // 예기치 못한 실패(권한·쓰기 오류 등)는 API 장애와 성격이 다르므로 그대로 알린다.
            log("ERROR", "syncHolidays", "공휴일 동기화 실패", { error: (error as Error).message });
        }
    }
);
