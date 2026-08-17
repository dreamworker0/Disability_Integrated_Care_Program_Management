import {
    buildHolidayApiUrl,
    encodeServiceKey,
    redactServiceKey,
    HOLIDAY_API_ENDPOINT,
} from "../utils/holidayApi";

// data.go.kr 이 같은 키를 내려주는 두 형태. 포털 화면에 나란히 표시돼 어느 쪽을
// 복사했는지 알기 어렵고, 실제로 그것 때문에 운영이 주 1회 조용히 실패했다(2026-08-17).
const DECODED_KEY = "abc+def/ghi=";
const ENCODED_KEY = "abc%2Bdef%2Fghi%3D";

describe("encodeServiceKey — 키 형태에 무관한 정규화", () => {
    it("Decoding 형태를 인코딩한다 (그대로 넣으면 + 가 공백이 되어 400)", () => {
        expect(encodeServiceKey(DECODED_KEY)).toBe(ENCODED_KEY);
    });

    it("Encoding 형태는 이중 인코딩하지 않는다", () => {
        expect(encodeServiceKey(ENCODED_KEY)).toBe(ENCODED_KEY);
    });

    it("두 형태가 같은 결과로 수렴한다 — 어느 쪽이 저장돼 있든 동작해야 한다", () => {
        expect(encodeServiceKey(DECODED_KEY)).toBe(encodeServiceKey(ENCODED_KEY));
    });

    it("영숫자만 있는 키는 그대로 둔다", () => {
        expect(encodeServiceKey("plainkey123")).toBe("plainkey123");
    });

    it("'%' 가 유효한 인코딩 시퀀스가 아니면 원본을 그대로 쓴다(던지지 않는다)", () => {
        // 여기서 고칠 수 없는 손상된 키다. 호출 측이 API 사유를 로그로 남기게 둔다.
        expect(() => encodeServiceKey("broken%zz")).not.toThrow();
        expect(encodeServiceKey("broken%zz")).toBe("broken%zz");
    });
});

describe("buildHolidayApiUrl", () => {
    it("정규화된 키와 파라미터로 URL 을 만든다", () => {
        const url = buildHolidayApiUrl(DECODED_KEY, 2026, 100);
        expect(url).toBe(
            `${HOLIDAY_API_ENDPOINT}?serviceKey=${ENCODED_KEY}&solYear=2026&numOfRows=100&_type=json`,
        );
    });

    it("두 키 형태가 완전히 같은 URL 을 만든다", () => {
        expect(buildHolidayApiUrl(DECODED_KEY, 2027, 50))
            .toBe(buildHolidayApiUrl(ENCODED_KEY, 2027, 50));
    });

    it("원시 '+' 가 쿼리에 그대로 남지 않는다", () => {
        expect(buildHolidayApiUrl(DECODED_KEY, 2026, 100)).not.toContain("+");
    });
});

describe("redactServiceKey — 로그에 키를 남기지 않는다", () => {
    it("응답 본문에 되비친 serviceKey 를 가린다", () => {
        const body = `<error>요청 URL: ...?serviceKey=${ENCODED_KEY}&solYear=2026</error>`;
        const safe = redactServiceKey(body);
        expect(safe).not.toContain(ENCODED_KEY);
        expect(safe).toContain("serviceKey=***");
        expect(safe).toContain("solYear=2026");
    });

    it("키가 없는 본문은 그대로 둔다", () => {
        const body = "<returnAuthMsg>SERVICE_KEY_IS_NOT_REGISTERED_ERROR</returnAuthMsg>";
        expect(redactServiceKey(body)).toBe(body);
    });
});
