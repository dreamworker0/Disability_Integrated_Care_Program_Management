/**
 * googleHolidayCalendar — 구글 캘린더 공개 "대한민국의 휴일" iCal 피드 파서 (순수 함수, 외부 I/O 없음)
 *
 * ## 왜 필요한가 — data.go.kr 이 GCP 에서 안 열린다
 *
 * 2026-11-08 부터 Cloud Functions(asia-northeast3) → `apis.data.go.kr` 호출이 매번 10초
 * 타임아웃으로 끝났다. 같은 키로 국내 PC 에서 부르면 0.1초 만에 정상 응답한다 — 키·코드가
 * 아니라 data.go.kr 쪽이 GCP 발신 IP 를 받지 않는 것이다. 우리가 고칠 수 있는 문제가 아니고
 * 언제 풀릴지도 모른다. 그 사이 임시공휴일이 지정되면 캐시에 빠진다.
 *
 * 그래서 data.go.kr 을 계속 1순위로 부르되, 실패한 연도는 이 피드로 채운다.
 * 구글 피드는 키가 필요 없고 GCP 에서 막힐 일이 없다.
 *
 * ## 피드의 성격 — "공휴일"만 골라야 한다
 *
 * 피드에는 법정 공휴일과 기념일(식목일·어버이날 등 쉬지 않는 날)이 섞여 있다. 구분은
 * DESCRIPTION 첫 줄로 한다: 공휴일은 `공휴일`, 기념일은 `기념일\n기념일을 숨기려면 …`.
 * 2026·2027년을 data.go.kr 결과와 대조했을 때 날짜가 사실상 같았다(유일한 차이는
 * 2027-02-06 토요일 설 연휴 첫날을 구글이 빠뜨린 것 — 그래서 아래 호출 측은 기존 캐시를
 * 지우지 않고 **없는 날짜만 더한다**).
 */

export const GOOGLE_KR_HOLIDAY_ICS_URL =
    "https://calendar.google.com/calendar/ical/ko.south_korea%23holiday%40group.v.calendar.google.com/public/basic.ics";

const DAY_MS = 24 * 60 * 60 * 1000;

/** RFC 5545 줄 접기(다음 줄이 공백/탭으로 시작) 해제 */
function unfold(ics: string): string {
    return ics.replace(/\r\n/g, "\n").replace(/\n[ \t]/g, "");
}

/** RFC 5545 TEXT 이스케이프 해제 */
function unescapeText(value: string): string {
    return value.replace(/\\([\\;,nN])/g, (_, ch: string) => (ch === "n" || ch === "N" ? "\n" : ch));
}

/** 한 VEVENT 블록에서 속성 값을 꺼낸다(`NAME;PARAM=..:value` 형태 포함). */
function prop(block: string, name: string): string | undefined {
    const match = new RegExp(`^${name}(?:;[^:\\n]*)?:(.*)$`, "m").exec(block);
    return match ? match[1].trim() : undefined;
}

/** `YYYYMMDD…` → UTC 자정 ms. 형식이 아니면 null */
function parseDate(value: string | undefined): number | null {
    const m = value ? /^(\d{4})(\d{2})(\d{2})/.exec(value) : null;
    if (!m) return null;
    return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}

function toIsoDate(ms: number): string {
    return new Date(ms).toISOString().slice(0, 10);
}

/**
 * 구글 표기를 data.go.kr 표기에 맞춘다. 화면에 섞여 보일 때 같은 날이 다른 이름으로
 * 보이지 않게 하려는 것이며, 날짜 판정에는 영향이 없다.
 */
export function normalizeHolidayName(name: string): string {
    const substitute = /^쉬는 날\s+(.+)$/.exec(name);
    if (substitute) return `대체공휴일(${substitute[1]})`;
    return name;
}

/**
 * iCal 본문에서 `year` 해의 **공휴일**만 `{ 'YYYY-MM-DD': '공휴일명' }` 으로 돌려준다.
 * 기념일·다른 해는 버린다. 여러 날짜에 걸친 이벤트(DTEND 가 다음 날보다 뒤)는 날짜별로 편다.
 */
export function parseKoreanPublicHolidaysIcs(ics: string, year: number): Record<string, string> {
    const map: Record<string, string> = {};
    const blocks = unfold(ics).split("BEGIN:VEVENT").slice(1);

    for (const raw of blocks) {
        const block = raw.split("END:VEVENT")[0];
        const description = unescapeText(prop(block, "DESCRIPTION") ?? "");
        if (!description.startsWith("공휴일")) continue;

        const start = parseDate(prop(block, "DTSTART"));
        if (start === null) continue;
        const endExclusive = parseDate(prop(block, "DTEND"));
        const end = endExclusive !== null && endExclusive > start ? endExclusive : start + DAY_MS;

        const summary = normalizeHolidayName(unescapeText(prop(block, "SUMMARY") ?? "").trim()) || "공휴일";
        for (let day = start; day < end; day += DAY_MS) {
            const iso = toIsoDate(day);
            if (iso.startsWith(`${year}-`)) map[iso] = summary;
        }
    }
    return map;
}
