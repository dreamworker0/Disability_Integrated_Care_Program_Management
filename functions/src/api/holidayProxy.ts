/**
 * holidayProxy — 공공데이터 포털 공휴일 API 프록시
 */
import { defineString } from "firebase-functions/params";
import { createAuthenticatedProxy } from "../utils/createAuthenticatedProxy";
import { fetchWithRetry } from "../utils/fetchWithRetry";
import { buildHolidayApiUrl, redactServiceKey } from "../utils/holidayApi";
import { log } from "../utils/helpers";

const HOLIDAY_API_KEY = defineString("HOLIDAY_API_KEY");

export const holidayProxy = createAuthenticatedProxy("holidayProxy", async (req, res) => {
    const { solYear, numOfRows = 50 } = req.query;

    if (!solYear) {
        res.status(400).json({ error: "solYear is required" });
        return;
    }

    const apiKey = HOLIDAY_API_KEY.value();
    const url = buildHolidayApiUrl(apiKey, String(solYear), String(numOfRows));

    const response = await fetchWithRetry(url, {
        timeoutMs: 5000,
        retries: 2, // 2번 추가 재시도 (총 3번)
    });

    // 상태를 보지 않고 바로 json() 을 부르면, 게이트웨이의 XML 오류 응답이 파싱 실패로
    // 둔갑해 원인이 "공휴일 API 오류"가 아니라 "프록시 내부 오류"로 보인다.
    // 여기서 상태와 사유를 먼저 남긴다 (syncHolidays 와 같은 이유).
    if (!response.ok) {
        const body = await response.text().catch(() => "");
        log("ERROR", "holidayProxy", `공휴일 API 응답 오류 (${solYear}년): ${response.status}`, {
            responseBody: redactServiceKey(body).slice(0, 500),
        });
        res.status(502).json({ error: "공휴일 정보를 가져오지 못했습니다." });
        return;
    }

    const data = await response.json();

    log("INFO", "holidayProxy", `공휴일 조회 완료: ${solYear}년`);
    res.status(200).json(data);
});
