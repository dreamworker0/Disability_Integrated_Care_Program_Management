/**
 * 테스트용 v2 onCall 요청(CallableRequest) 생성기.
 *
 * firebase-functions-test 의 `wrap(onCallFn)` 은 완전한 CallableRequest 를 받는다(rawRequest·acceptsStreaming,
 * auth 의 rawToken 까지 필수). 테스트마다 `{ data, auth: { uid, token: {} as any } }` 처럼 일부만 넘기면
 * ts-jest(diagnostics: false)에서는 돌지만 tsconfig.test.json 타입 검사에서 막힌다 — 그 빈칸을 여기서 채운다.
 *
 * __tests__ 밖에 두는 이유: Jest 기본 testMatch 가 __tests__ 아래 모든 .ts 를 테스트 파일로 집어 간다.
 */
import type { CallableRequest } from "firebase-functions/v2/https";

type AuthData = NonNullable<CallableRequest["auth"]>;

export interface TestCaller {
    uid: string;
    /** 커스텀 클레임 등 ID 토큰 내용 — 필요한 키만 넘긴다. */
    token?: Record<string, unknown>;
}

export function callableRequest<T>(data: T, caller?: TestCaller): CallableRequest<T> {
    return {
        data,
        auth: caller
            ? {
                uid: caller.uid,
                // 넘긴 클레임만 담는다(uid 등을 덧붙이지 않는다) — 기존 테스트가 넘기던 token 과 같은 내용.
                token: { ...caller.token } as unknown as AuthData["token"],
                rawToken: "test-raw-token",
            }
            : undefined,
        rawRequest: { headers: {} } as unknown as CallableRequest["rawRequest"],
        acceptsStreaming: false,
    };
}
