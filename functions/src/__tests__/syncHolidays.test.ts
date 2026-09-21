/**
 * 공휴일 동기화 실패의 승격 규칙 회귀 테스트.
 *
 * 2026-08-31 사고: data.go.kr 타임아웃 한 번에 Discord 알림이 8건 왔다.
 * 공휴일 캐시는 하루 못 갱신해도 서비스에 영향이 없고, 일주일 넘게 못 갱신할 때만 문제다.
 *
 * 2026-09-21 사고: 위 수정 뒤에도 같은 타임아웃 한 번에 알림이 그대로 왔다.
 * 스케줄이 주 1회(`"0 6 * * 1"`)라 마지막 성공은 언제나 "직전 주 실행"이고,
 * 그래서 **첫 실패의 staleDays 가 항상 정확히 7** 이다 — 임계값과 같아 경계에서 바로 승격됐다.
 * 즉 "며칠째 실패인가"만으로는 한 번 거른 것과 몇 주째 고장난 것을 구분할 수 없다.
 * 이제 일수와 함께 **연속 실패 횟수**를 요구하므로, 아래 테스트는 둘 다 고정한다.
 */
import {
    decideStaleSeverity,
    HOLIDAY_STALE_ALERT_DAYS,
    HOLIDAY_MIN_CONSECUTIVE_FAILURES,
    type HolidaySyncState,
} from "../scheduler/syncHolidays";

const DAY_MS = 24 * 60 * 60 * 1000;
/** 사고가 난 스케줄 실행 시각 — KST 월요일 06:00 (`"0 6 * * 1"` + Asia/Seoul) */
const NOW = Date.parse("2026-08-31T06:00:00+09:00");
const daysAgo = (n: number) => new Date(NOW - n * DAY_MS).toISOString();

describe("decideStaleSeverity", () => {
    it("하루 실패는 알리지 않는다 (캐시가 그대로 유효하다)", () => {
        const state: HolidaySyncState = { lastSuccessAt: daysAgo(1) };
        expect(decideStaleSeverity(state, NOW)).toEqual({ severity: "WARNING", staleDays: 1 });
    });

    it("임계 직전(6일)까지는 WARNING 이다", () => {
        const state: HolidaySyncState = { lastSuccessAt: daysAgo(HOLIDAY_STALE_ALERT_DAYS - 1) };
        expect(decideStaleSeverity(state, NOW).severity).toBe("WARNING");
    });

    // --- 2026-09-21 회귀: 주 1회 스케줄의 "한 번 거른 실행" ---

    it("주 1회 스케줄의 첫 실패는 알리지 않는다 (staleDays 가 임계값과 같아도)", () => {
        // 직전 주 실행이 성공했으므로 staleDays 는 임계값과 정확히 같다. 그래도 아직 한 번 거른 것뿐이다.
        const state: HolidaySyncState = { lastSuccessAt: daysAgo(HOLIDAY_STALE_ALERT_DAYS), consecutiveFailures: 0 };
        expect(decideStaleSeverity(state, NOW))
            .toEqual({ severity: "WARNING", staleDays: HOLIDAY_STALE_ALERT_DAYS });
    });

    it("첫 실패는 consecutiveFailures 기록이 없어도 알리지 않는다", () => {
        // 이 필드가 없던 시절의 문서로도 첫 실패가 알림이 되면 안 된다.
        expect(decideStaleSeverity({ lastSuccessAt: daysAgo(HOLIDAY_STALE_ALERT_DAYS) }, NOW).severity)
            .toBe("WARNING");
    });

    it("실제 사고(2026-09-21) 값을 그대로 넣어도 WARNING 이다", () => {
        // Sentry DISABILITY-INTEGRATED-CARE-6 의 실제 값. 7.0004일 → floor 7 로 임계에 걸렸었다.
        const now = Date.parse("2026-09-20T21:00:38.888Z");
        const state: HolidaySyncState = { lastSuccessAt: "2026-09-13T21:00:03.503Z", consecutiveFailures: 0 };
        expect(decideStaleSeverity(state, now)).toEqual({ severity: "WARNING", staleDays: 7 });
    });

    it("다음 주 실행도 따라잡지 못하면(두 번째 연속 실패) ERROR 로 승격한다", () => {
        const state: HolidaySyncState = {
            lastSuccessAt: daysAgo(HOLIDAY_STALE_ALERT_DAYS * 2),
            consecutiveFailures: HOLIDAY_MIN_CONSECUTIVE_FAILURES - 1,
        };
        expect(decideStaleSeverity(state, NOW))
            .toEqual({ severity: "ERROR", staleDays: HOLIDAY_STALE_ALERT_DAYS * 2 });
    });

    it("연속 실패가 쌓여도 캐시가 아직 낡지 않았으면 알리지 않는다", () => {
        // 수동 실행 등으로 횟수만 빨리 쌓이는 경우 — 일수 조건이 남아서 막는다.
        const state: HolidaySyncState = { lastSuccessAt: daysAgo(2), consecutiveFailures: 5 };
        expect(decideStaleSeverity(state, NOW)).toEqual({ severity: "WARNING", staleDays: 2 });
    });

    // --- 알림 주기 ---

    it("한 번 알린 뒤에는 7일이 지나기 전까지 다시 알리지 않는다", () => {
        const state: HolidaySyncState = { lastSuccessAt: daysAgo(20), lastAlertAt: daysAgo(3), consecutiveFailures: 2 };
        expect(decideStaleSeverity(state, NOW).severity).toBe("WARNING");
    });

    it("알린 지 7일이 지나 여전히 고장이면 다시 알린다", () => {
        const state: HolidaySyncState = { lastSuccessAt: daysAgo(20), lastAlertAt: daysAgo(7), consecutiveFailures: 2 };
        expect(decideStaleSeverity(state, NOW).severity).toBe("ERROR");
    });

    // --- 기준 시점 폴백 ---

    it("성공 기록이 없으면 최초 실패 시각(failingSince)부터 센다", () => {
        expect(decideStaleSeverity({ failingSince: daysAgo(2), consecutiveFailures: 1 }, NOW).severity)
            .toBe("WARNING");
        expect(decideStaleSeverity({ failingSince: daysAgo(9), consecutiveFailures: 1 }, NOW))
            .toEqual({ severity: "ERROR", staleDays: 9 });
    });

    it("메타데이터가 없는 기존 문서/첫 실패는 WARNING 에서 시작한다", () => {
        expect(decideStaleSeverity(undefined, NOW)).toEqual({ severity: "WARNING", staleDays: 0 });
        expect(decideStaleSeverity({}, NOW).severity).toBe("WARNING");
    });

    it("깨진 타임스탬프는 무시하고 다음 기준으로 내려간다 (실패로 알림이 터지지 않게)", () => {
        const state: HolidaySyncState = { lastSuccessAt: "not-a-date", failingSince: daysAgo(1) };
        expect(decideStaleSeverity(state, NOW)).toEqual({ severity: "WARNING", staleDays: 1 });
        expect(decideStaleSeverity({ lastSuccessAt: "not-a-date" }, NOW).severity).toBe("WARNING");
    });

    it("미래 시각이 들어와도 음수 일수가 되지 않는다", () => {
        expect(decideStaleSeverity({ lastSuccessAt: daysAgo(-5) }, NOW))
            .toEqual({ severity: "WARNING", staleDays: 0 });
    });
});
