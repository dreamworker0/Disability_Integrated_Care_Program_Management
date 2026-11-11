/**
 * fetchWithRetry — 지수 백오프 및 타임아웃을 지원하는 fetch 래퍼
 * 
 * 외부 API 연동 시 네트워크 지연이나 일시적 장애를 극복하고
 * Cloud Functions의 무한 대기를 방지합니다.
 */
export interface FetchWithRetryOptions extends RequestInit {
    retries?: number;
    baseDelayMs?: number;
    timeoutMs?: number;
}

/** 쿼리스트링에서 값을 가릴 키 — 공휴일 API 의 serviceKey(HOLIDAY_API_KEY) 등. 소문자 비교. */
const SECRET_QUERY_KEYS = /^(servicekey|key|api_?key|token|access_?token|secret|password|signature|sig)$/i;

/**
 * 로그용 URL — 비밀일 수 있는 쿼리 값을 *** 로 가린다.
 * 재시도 경고가 URL 을 그대로 찍어 HOLIDAY_API_KEY(serviceKey=)가 Cloud Logging 에 평문으로 남았다.
 */
export function redactUrlForLog(url: string): string {
    const q = url.indexOf("?");
    if (q < 0) return url;
    const hashIdx = url.indexOf("#", q);
    const base = url.slice(0, q);
    const query = url.slice(q + 1, hashIdx < 0 ? undefined : hashIdx);
    const redacted = query
        .split("&")
        .map((pair) => {
            const eq = pair.indexOf("=");
            if (eq < 0) return pair;
            let key = pair.slice(0, eq);
            try {
                key = decodeURIComponent(key);
            } catch {
                // 잘못된 인코딩이면 원문 키로 판단
            }
            return SECRET_QUERY_KEYS.test(key) ? `${pair.slice(0, eq)}=***` : pair;
        })
        .join("&");
    return `${base}?${redacted}`;
}

export async function fetchWithRetry(url: string, options: FetchWithRetryOptions = {}): Promise<Response> {
    const {
        retries = 3,
        baseDelayMs = 1000,
        timeoutMs = 5000,
        ...fetchOptions
    } = options;

    let attempt = 0;

    while (attempt <= retries) {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

        try {
            const response = await fetch(url, {
                ...fetchOptions,
                signal: controller.signal,
            });

            clearTimeout(timeoutId);

            // 5xx 서버 에러이거나 429 Too Many Requests일 경우 재시도 유도
            if (!response.ok && (response.status >= 500 || response.status === 429)) {
                throw new Error(`HTTP Error: ${response.status} ${response.statusText}`);
            }

            return response;
        } catch (error: unknown) {
            clearTimeout(timeoutId);
            const isAbortError = error instanceof Error && error.name === 'AbortError';
            
            if (attempt >= retries) {
                if (isAbortError) {
                    throw new Error(`Fetch timeout after ${timeoutMs}ms (${retries} retries failed)`, { cause: error });
                }
                throw error;
            }

            const delay = baseDelayMs * Math.pow(2, attempt);
            console.warn(`[fetchWithRetry] Attempt ${attempt + 1} failed, retrying in ${delay}ms... URL: ${redactUrlForLog(url)}`);
            await new Promise(resolve => setTimeout(resolve, delay));
            attempt++;
        }
    }
    
    throw new Error("Unreachable fetchWithRetry block");
}
