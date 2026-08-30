/**
 * 공휴일 동기화 실패의 승격 규칙 회귀 테스트.
 *
 * 2026-08-31 사고: data.go.kr 타임아웃 한 번에 Discord 알림이 8건 왔다.
 * 공휴일 캐시는 하루 못 갱신해도 서비스에 영향이 없고, 일주일 넘게 못 갱신할 때만 문제다.
 * 그래서 "며칠째 실패인가"만이 알림 여부를 정한다.
 */
import { decideStaleSeverity, HOLIDAY_STALE_ALERT_DAYS, type HolidaySyncState } from "../scheduler/syncHolidays";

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

    it("마지막 성공이 7일 이상 지나면 ERROR 로 승격한다", () => {
        const state: HolidaySyncState = { lastSuccessAt: daysAgo(HOLIDAY_STALE_ALERT_DAYS) };
        expect(decideStaleSeverity(state, NOW))
            .toEqual({ severity: "ERROR", staleDays: HOLIDAY_STALE_ALERT_DAYS });
    });

    it("한 번 알린 뒤에는 7일이 지나기 전까지 다시 알리지 않는다", () => {
        const state: HolidaySyncState = { lastSuccessAt: daysAgo(20), lastAlertAt: daysAgo(3) };
        expect(decideStaleSeverity(state, NOW).severity).toBe("WARNING");
    });

    it("알린 지 7일이 지나 여전히 고장이면 다시 알린다", () => {
        const state: HolidaySyncState = { lastSuccessAt: daysAgo(20), lastAlertAt: daysAgo(7) };
        expect(decideStaleSeverity(state, NOW).severity).toBe("ERROR");
    });

    it("성공 기록이 없으면 최초 실패 시각(failingSince)부터 센다", () => {
        expect(decideStaleSeverity({ failingSince: daysAgo(2) }, NOW).severity).toBe("WARNING");
        expect(decideStaleSeverity({ failingSince: daysAgo(9) }, NOW))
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
