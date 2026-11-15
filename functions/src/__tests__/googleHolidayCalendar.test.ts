/**
 * 구글 "대한민국의 휴일" iCal 피드 파서 회귀 테스트.
 *
 * 2026-11-08 부터 GCP → data.go.kr 이 막혀(국내 PC 에서는 정상) 공휴일 동기화가 연속 실패했고,
 * 11-15 에 Sentry DISABILITY-INTEGRATED-CARE-6 이 재발했다. 실패한 연도는 이 피드로 보충한다.
 * 픽스처는 2026-11-16 에 받은 실제 피드에서 형식 그대로 옮겼다.
 */
import { normalizeHolidayName, parseKoreanPublicHolidaysIcs } from "../utils/googleHolidayCalendar";
import { pickMissingDates } from "../scheduler/syncHolidays";

const event = (date: string, summary: string, description: string, extra = "") => [
    "BEGIN:VEVENT",
    `DTSTART;VALUE=DATE:${date}`,
    extra,
    `SUMMARY:${summary}`,
    `DESCRIPTION:${description}`,
    "TRANSP:TRANSPARENT",
    "END:VEVENT",
].filter(Boolean).join("\r\n");

const OBSERVANCE = "기념일\\n기념일을 숨기려면 Google Calendar 설정 > 대한민국의 휴일 캘린더로 이동하세요.";

const ICS = [
    "BEGIN:VCALENDAR",
    "PRODID:-//Google Inc//Google Calendar 70.9054//EN",
    "X-WR-CALNAME:대한민국의 휴일",
    event("20251225", "크리스마스", "공휴일"),
    event("20260101", "새해첫날", "공휴일"),
    event("20260302", "쉬는 날 삼일절", "공휴일"),
    event("20260405", "식목일", OBSERVANCE),
    event("20260508", "어버이날", OBSERVANCE),
    event("20260603", "지방선거일", "공휴일"),
    event("20271225", "크리스마스", "공휴일"),
    "END:VCALENDAR",
].join("\r\n");

describe("parseKoreanPublicHolidaysIcs", () => {
    it("해당 연도의 공휴일만 골라 YYYY-MM-DD 로 돌려준다", () => {
        expect(parseKoreanPublicHolidaysIcs(ICS, 2026)).toEqual({
            "2026-01-01": "새해첫날",
            "2026-03-02": "대체공휴일(삼일절)",
            "2026-06-03": "지방선거일",
        });
    });

    it("기념일(쉬지 않는 날)은 넣지 않는다", () => {
        const map = parseKoreanPublicHolidaysIcs(ICS, 2026);
        expect(map["2026-04-05"]).toBeUndefined();
        expect(map["2026-05-08"]).toBeUndefined();
    });

    it("다른 해의 이벤트는 버린다", () => {
        expect(Object.keys(parseKoreanPublicHolidaysIcs(ICS, 2027))).toEqual(["2027-12-25"]);
        expect(parseKoreanPublicHolidaysIcs(ICS, 2030)).toEqual({});
    });

    it("접힌 줄(RFC 5545 line folding)을 펴서 읽는다", () => {
        const folded = [
            "BEGIN:VEVENT",
            "DTSTART;VALUE=DATE:20270209",
            "SUMMARY:쉬는 날 ",
            " 설날",
            "DESCRIPTION:공휴",
            "\t일",
            "END:VEVENT",
        ].join("\r\n");
        expect(parseKoreanPublicHolidaysIcs(folded, 2027)).toEqual({ "2027-02-09": "대체공휴일(설날)" });
    });

    it("여러 날에 걸친 이벤트는 DTEND 전날까지 날짜별로 편다", () => {
        const multi = event("20260924", "추석 연휴", "공휴일", "DTEND;VALUE=DATE:20260927");
        expect(Object.keys(parseKoreanPublicHolidaysIcs(multi, 2026)))
            .toEqual(["2026-09-24", "2026-09-25", "2026-09-26"]);
    });

    it("빈 본문이나 깨진 이벤트에도 throw 하지 않는다", () => {
        expect(parseKoreanPublicHolidaysIcs("", 2026)).toEqual({});
        expect(parseKoreanPublicHolidaysIcs("BEGIN:VEVENT\r\nSUMMARY:x\r\nDESCRIPTION:공휴일\r\nEND:VEVENT", 2026))
            .toEqual({});
    });
});

describe("normalizeHolidayName", () => {
    it("구글의 '쉬는 날 X' 를 data.go.kr 표기 '대체공휴일(X)' 로 맞춘다", () => {
        expect(normalizeHolidayName("쉬는 날 광복절")).toBe("대체공휴일(광복절)");
        expect(normalizeHolidayName("현충일")).toBe("현충일");
    });
});

describe("pickMissingDates", () => {
    it("기존 캐시에 없는 날짜만 고른다 — data.go.kr 이 준 이름을 덮어쓰지 않는다", () => {
        const existing = { "2026-12-25": "기독탄신일", "2026-01-01": "1월1일" };
        const incoming = { "2026-12-25": "크리스마스", "2026-01-01": "새해첫날", "2026-06-10": "임시공휴일" };
        expect(pickMissingDates(existing, incoming)).toEqual({ "2026-06-10": "임시공휴일" });
    });

    it("그 해 캐시가 아예 없으면 전부 넣는다", () => {
        const incoming = { "2028-01-01": "새해첫날" };
        expect(pickMissingDates(undefined, incoming)).toEqual(incoming);
    });
});
