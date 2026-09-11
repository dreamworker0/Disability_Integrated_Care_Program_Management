/**
 * 일시적(재시도로 복구 가능한) 네트워크·Firebase 에러 판별과 재시도 러너.
 *
 * ## 왜 code 로만 판별하나
 *
 * Firestore 는 전송 계층이 끊기면 `code`만 채우고 `message`에는 코드가 드러나지 않는
 * 문자열을 넣는다 — WebChannel/XHR 이 상태 코드 없이 실패하면
 * `FirestoreError('unavailable', 'Connection failed.')` 이다.
 *
 * 게다가 `FirebaseError` 생성자는 `Error.captureStackTrace(this, ErrorFactory.prototype.create)`
 * 를 호출하는데, `create` 가 실제 호출 스택에 없기 때문에 V8 이 **모든 프레임을 제거**한다.
 * 결과적으로 stack 은 `"FirebaseError: Connection failed."` 한 줄뿐이다.
 *
 * 즉 이 에러는 **메시지 매칭으로도, 스택 프레임 기반 필터로도 잡히지 않는다.**
 * 판별은 반드시 `code` 로 해야 한다.
 */

/** 에러에서 Firebase `code` 와 `message` 를 안전하게 꺼낸다. */
function readError(err: unknown): { code: string; message: string } {
    if (!err || typeof err !== 'object') return { code: '', message: '' };
    const e = err as { code?: unknown; message?: unknown };
    return {
        code: typeof e.code === 'string' ? e.code : '',
        message: typeof e.message === 'string' ? e.message : '',
    };
}

/**
 * Firestore 가 **전송 계층 실패**에 붙이는 코드들.
 *
 * 앱 버그가 아니라 사용자 환경의 일시적 문제다 — 끊긴 와이파이, 절전에서 깨어난 탭,
 * `firestore.googleapis.com` 을 막는 사내 프록시·광고차단기 등. 재시도로 복구되고,
 * 복구되지 않더라도 앱이 고칠 수 있는 대상이 아니다.
 */
const TRANSPORT_ERROR_CODES = new Set([
    'unavailable',       // "Connection failed." — WebChannel/XHR 전송 실패
    'deadline-exceeded', // "Request time out"
    'cancelled',         // 화면 이탈 등으로 진행 중이던 요청이 취소됨
]);

/**
 * 전송 계층 실패인가 — Sentry 리포팅 억제 판정용(좁은 집합).
 *
 * `resource-exhausted`(할당량 초과)·`aborted`(트랜잭션 경합)는 **일부러 제외**했다.
 * 재시도 대상이긴 해도 진짜 신호이므로 Sentry 에서 보여야 한다.
 */
export function isFirebaseTransportError(err: unknown): boolean {
    return TRANSPORT_ERROR_CODES.has(readError(err).code);
}

/**
 * 네트워크/서버 에러인지 판별 (재시도 판정용 — 넓은 집합).
 *
 * 원래 `useRetry` 훅 안에 있던 함수다. Sentry 필터와 `fetchMonthlyOrgData` 재시도도
 * 같은 기준이 필요해 여기로 옮겼고, `useRetry` 는 이 구현을 그대로 쓴다.
 */
export function isNetworkError(err: unknown): boolean {
    if (!err) return false;
    const { code, message } = readError(err);
    const msg = message.toLowerCase();
    // 네트워크 오류 패턴
    if (msg.includes('network') || msg.includes('fetch') || msg.includes('timeout')) return true;
    if (msg.includes('failed to get document') || msg.includes('unavailable')) return true;
    // Firebase 에러 코드
    if (code === 'unavailable' || code === 'deadline-exceeded') return true;
    if (code === 'resource-exhausted' || code === 'aborted') return true;
    return false;
}

interface RetryOnTransientOptions {
    /** 최초 시도 이후 추가 시도 횟수. 기본 2회(총 3회 시도). */
    retries?: number;
    /** 첫 재시도까지의 대기(ms). 이후 2배씩 증가. 기본 400ms → 400·800ms. */
    baseDelayMs?: number;
    /** 콘솔 로그 식별자 */
    label?: string;
}

/**
 * 일시적 네트워크 에러에 한해 지수 백오프로 재시도한다.
 *
 * 권한 오류·검증 오류 등 재시도해도 같은 결과인 에러는 **즉시** 그대로 던진다.
 * 실패를 Sentry 로 보고하지 않는다(`console.warn` 만) — 여기서 `logger.warn` 을 쓰면
 * 재시도로 복구된 건까지 Sentry 에 warning 으로 쌓인다.
 */
export async function retryOnTransient<T>(
    fn: () => Promise<T>,
    { retries = 2, baseDelayMs = 400, label = 'retryOnTransient' }: RetryOnTransientOptions = {},
): Promise<T> {
    for (let attempt = 0; ; attempt++) {
        try {
            return await fn();
        } catch (err) {
            if (attempt >= retries || !isNetworkError(err)) throw err;
            const delayMs = baseDelayMs * 2 ** attempt;
            console.warn(
                `[${label}] 일시적 네트워크 오류 — ${delayMs}ms 후 재시도 (${attempt + 1}/${retries})`,
                err,
            );
            await new Promise(resolve => setTimeout(resolve, delayMs));
        }
    }
}
