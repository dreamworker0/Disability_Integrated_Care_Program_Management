/**
 * holidayApi — 공공데이터포털 공휴일 API 호출 URL 구성 (순수 함수, 외부 I/O 없음)
 *
 * 같은 API 를 두 곳이 부른다:
 *   - syncHolidays   : 주 1회 스케줄로 Firestore 캐시 갱신
 *   - holidayProxy   : 클라이언트용 프록시
 * URL 구성이 양쪽에 복제돼 있으면 한쪽만 고쳐 놓고 다른 쪽에서 같은 사고가 반복된다.
 * 그래서 구성 규칙을 여기 하나로 모은다.
 */

export const HOLIDAY_API_ENDPOINT =
    "https://apis.data.go.kr/B090041/openapi/service/SpcdeInfoService/getRestDeInfo";

/**
 * 서비스 키를 쿼리에 안전하게 싣는다.
 *
 * data.go.kr 은 같은 키를 **Encoding 형태**(`%2B`…)와 **Decoding 형태**(`+`, `/`, `=`)
 * 두 가지로 발급하고 포털 화면에 나란히 보여 준다. Decoding 형태를 그대로 쿼리에 넣으면
 * `+` 가 공백으로 해석돼 키가 깨지고 **400** 이 돌아온다.
 *
 * 2026-08-17 실제 사고: GitHub 시크릿에 Decoding 형태가 들어가 주 1회 스케줄이 조용히
 * 실패했다. 로컬 `.env` 는 Encoding 형태였기 때문에 로컬 배포로는 재현되지 않았고,
 * "키는 있는데 400" 이라는 상태를 추적하는 데 오래 걸렸다.
 *
 * 어느 형태가 저장돼 있든 같은 결과가 되도록 **한 번 디코딩한 뒤 인코딩**한다:
 *   - Encoding 형태: 디코딩으로 원본 복원 → 다시 인코딩 → 동일한 값
 *   - Decoding 형태: `%` 가 없어 디코딩이 무연산 → 인코딩되어 정상화
 */
export function encodeServiceKey(rawKey: string): string {
    try {
        return encodeURIComponent(decodeURIComponent(rawKey));
    } catch {
        // '%' 가 유효한 인코딩 시퀀스가 아닌 손상된 키. 여기서 고칠 방법이 없으므로 원본을
        // 그대로 보내고, API 가 내려주는 사유를 호출 측이 로그로 남기게 한다.
        return rawKey;
    }
}

/** 공휴일 조회 URL. `numOfRows` 는 한 해 공휴일 수보다 넉넉해야 한다. */
export function buildHolidayApiUrl(
    rawKey: string,
    solYear: string | number,
    numOfRows: string | number,
): string {
    return `${HOLIDAY_API_ENDPOINT}`
        + `?serviceKey=${encodeServiceKey(rawKey)}`
        + `&solYear=${encodeURIComponent(String(solYear))}`
        + `&numOfRows=${encodeURIComponent(String(numOfRows))}`
        + `&_type=json`;
}

/**
 * 오류 응답 본문을 로그에 남기기 전에 서비스 키를 지운다.
 * 일부 게이트웨이는 오류 응답에 요청 URL 을 그대로 되비추므로, 그대로 남기면 키가 로그에 남는다.
 */
export function redactServiceKey(body: string): string {
    return body.replace(/serviceKey=[^&\s"'<]*/gi, "serviceKey=***");
}
