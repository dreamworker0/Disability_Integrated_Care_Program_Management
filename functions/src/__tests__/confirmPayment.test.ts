/**
 * confirmPayment — 결제 승인 핵심 로직 단위 테스트.
 *
 * 무엇을 고정하는가:
 *   - 주문 대조: 없는 주문·남의 주문·금액 위변조·만료 주문은 토스 호출 전에 거부하고 주문 상태를 건드리지 않는다.
 *   - 멱등성: 이미 PAID 인 주문은 토스를 다시 부르지 않고 저장된 결제 내역으로 성공 응답한다.
 *   - 중복 승인 차단: PROCESSING 주문은 거부하고, 같은 주문의 동시 요청은 하나만 토스에 도달한다.
 *   - 실패 복구: 토스 거절·네트워크 실패·타임아웃(AbortError) 시 주문을 PENDING 으로 되돌려 재시도를 허용한다.
 *   - 성공 경로: 시크릿 키를 trim 해 Basic 인증을 만들고, payments 기록과 주문 PAID 확정을 함께 커밋한다.
 *
 * Firestore 는 메모리 맵으로 흉내 낸다. 트랜잭션은 직렬로 실행하고 콜백이 성공했을 때만 쓰기를 반영해
 * 실제 Firestore 의 "충돌 시 재시도 → 나중 요청은 바뀐 상태를 본다" 결과와 같게 만든다.
 * 레이트리밋 배선은 paymentRateLimit.test.ts 가 맡는다.
 */
import { HttpsError, type CallableRequest } from "firebase-functions/v2/https";

type DocData = Record<string, unknown>;

// ── 가짜 Firestore ──────────────────────────────────────────────────────
const mockStore = new Map<string, DocData>(); // key: "collection/id"
/** value 가 true 면 batch.commit 이 times 번 실패한다(기본 무한). */
const mockBatchFail = { value: false, times: Infinity };

function mockRef(collection: string, id: string) {
    const path = `${collection}/${id}`;
    return {
        id,
        path,
        get: async () => {
            const data = mockStore.get(path);
            return { id, exists: data !== undefined, data: () => data };
        },
        update: async (patch: DocData) => {
            const cur = mockStore.get(path);
            if (!cur) throw new Error(`NOT_FOUND: ${path}`);
            mockStore.set(path, { ...cur, ...patch });
        },
    };
}
type MockRef = ReturnType<typeof mockRef>;

let mockTxQueue: Promise<unknown> = Promise.resolve();

jest.mock("firebase-admin/firestore", () => ({
    getFirestore: () => ({
        collection: (name: string) => ({ doc: (id: string) => mockRef(name, id) }),
        // 트랜잭션은 한 번에 하나씩 — 콜백이 끝난 뒤에만 쓰기를 반영한다(throw 하면 버린다).
        runTransaction: <T>(fn: (tx: unknown) => Promise<T>): Promise<T> => {
            const run = async () => {
                const writes: { ref: MockRef; patch: DocData }[] = [];
                const tx = {
                    get: (ref: MockRef) => ref.get(),
                    update: (ref: MockRef, patch: DocData) => writes.push({ ref, patch }),
                };
                const result = await fn(tx);
                for (const w of writes) await w.ref.update(w.patch);
                return result;
            };
            const p = mockTxQueue.then(run, run);
            mockTxQueue = p.catch(() => undefined);
            return p;
        },
        batch: () => {
            const ops: (() => Promise<void>)[] = [];
            return {
                set: (ref: MockRef, data: DocData) =>
                    ops.push(async () => {
                        mockStore.set(ref.path, data);
                    }),
                update: (ref: MockRef, patch: DocData) => ops.push(() => ref.update(patch)),
                commit: async () => {
                    if (mockBatchFail.value && mockBatchFail.times-- > 0) throw new Error("DEADLINE_EXCEEDED");
                    for (const op of ops) await op();
                },
            };
        },
    }),
    FieldValue: { serverTimestamp: () => "SERVER_TS" },
}));

// 시크릿 값 앞뒤 오염(BOM·CRLF)은 함수가 trim 으로 떼어내야 한다 — 실측된 오염 형태를 그대로 넣는다.
jest.mock("firebase-functions/params", () => ({
    defineSecret: () => ({ value: () => "﻿test_sk_123\r\n" }),
}));

const mockCheckRateLimitByUid = jest.fn();
jest.mock("../utils/rateLimit", () => ({
    checkRateLimitByUid: (...a: unknown[]) => mockCheckRateLimitByUid(...a),
}));

const mockLog = jest.fn();
jest.mock("../utils/helpers", () => ({ log: (...a: unknown[]) => mockLog(...a) }));
const mockFlushSentry = jest.fn(async () => undefined);
jest.mock("../utils/sentry", () => ({ flushSentry: () => mockFlushSentry() }));

import { confirmPayment } from "../api/confirmPayment";

type Runnable = { run: (req: CallableRequest) => Promise<unknown> };
const call = (data: DocData, uid: string | null = "admin-1") =>
    (confirmPayment as unknown as Runnable).run({
        data,
        auth: uid ? { uid, token: {} } : undefined,
        rawRequest: { headers: {} },
    } as unknown as CallableRequest);

async function errorOf(p: Promise<unknown>): Promise<HttpsError> {
    const err = await p.then(
        () => {
            throw new Error("에러를 기대했지만 성공했다");
        },
        (e: unknown) => e,
    );
    expect(err).toBeInstanceOf(HttpsError);
    return err as HttpsError;
}

const ORDER_ID = "order_abc";
const AMOUNT = 15000;

function seedOrder(overrides: DocData = {}) {
    mockStore.set(`orders/${ORDER_ID}`, {
        orderId: ORDER_ID,
        uid: "admin-1",
        orgId: "org-1",
        amount: AMOUNT,
        beneficiaryCount: 3,
        unitPrice: 5000,
        orderName: "이용료",
        status: "PENDING",
        expiresAt: Date.now() + 10 * 60 * 1000,
        ...overrides,
    });
}

const orderStatus = () => mockStore.get(`orders/${ORDER_ID}`)?.status;
const validRequest = (overrides: DocData = {}) => ({
    paymentKey: "pk_1",
    orderId: ORDER_ID,
    amount: AMOUNT,
    ...overrides,
});

const tossOk = {
    paymentKey: "pk_1",
    orderId: ORDER_ID,
    totalAmount: AMOUNT,
    method: "카드",
    status: "DONE",
    requestedAt: "2026-11-11T10:00:00+09:00",
    approvedAt: "2026-11-11T10:00:05+09:00",
};

const jsonResponse = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

const originalFetch = global.fetch;
let mockFetch: jest.Mock;

beforeEach(() => {
    mockStore.clear();
    mockBatchFail.value = false;
    mockBatchFail.times = Infinity;
    mockTxQueue = Promise.resolve();
    jest.clearAllMocks();
    mockCheckRateLimitByUid.mockResolvedValue(undefined);
    mockFetch = jest.fn().mockImplementation(async () => jsonResponse(tossOk));
    global.fetch = mockFetch as unknown as typeof fetch;
});

afterEach(() => {
    global.fetch = originalFetch;
});

describe("confirmPayment — 입력 검증", () => {
    it("비로그인 호출은 레이트리밋·주문 조회 전에 unauthenticated", async () => {
        seedOrder();
        expect((await errorOf(call(validRequest(), null))).code).toBe("unauthenticated");
        expect(mockCheckRateLimitByUid).not.toHaveBeenCalled();
        expect(orderStatus()).toBe("PENDING");
    });

    it.each([
        ["paymentKey 누락", { paymentKey: "" }],
        ["orderId 누락", { orderId: "" }],
        ["amount 0", { amount: 0 }],
        ["amount 음수", { amount: -100 }],
        ["amount 문자열", { amount: String(AMOUNT) }],
    ])("%s 이면 invalid-argument 이고 토스를 부르지 않는다", async (_label, overrides) => {
        seedOrder();
        expect((await errorOf(call(validRequest(overrides)))).code).toBe("invalid-argument");
        expect(mockFetch).not.toHaveBeenCalled();
        expect(orderStatus()).toBe("PENDING");
    });
});

describe("confirmPayment — 주문 대조", () => {
    it("주문이 없으면 not-found", async () => {
        expect((await errorOf(call(validRequest()))).code).toBe("not-found");
        expect(mockFetch).not.toHaveBeenCalled();
    });

    it("다른 사용자의 주문은 permission-denied 이고 상태를 선점하지 않는다", async () => {
        seedOrder({ uid: "someone-else" });
        expect((await errorOf(call(validRequest()))).code).toBe("permission-denied");
        expect(mockFetch).not.toHaveBeenCalled();
        expect(orderStatus()).toBe("PENDING");
    });

    it("클라이언트 금액이 주문 확정 금액과 다르면(위변조) failed-precondition 이고 토스를 부르지 않는다", async () => {
        seedOrder();
        const err = await errorOf(call(validRequest({ amount: 100 })));
        expect(err.code).toBe("failed-precondition");
        expect(mockFetch).not.toHaveBeenCalled();
        expect(orderStatus()).toBe("PENDING");
        expect(mockLog).toHaveBeenCalledWith(
            "WARNING",
            "confirmPayment",
            expect.stringContaining("금액 불일치"),
            expect.objectContaining({ clientAmount: 100, orderAmount: AMOUNT }),
        );
    });

    it("금액이 더 커도(과다 청구 시도) 거부한다", async () => {
        seedOrder();
        expect((await errorOf(call(validRequest({ amount: AMOUNT + 1 })))).code).toBe("failed-precondition");
        expect(mockFetch).not.toHaveBeenCalled();
    });

    it("만료된 PENDING 주문은 deadline-exceeded 이고 상태를 그대로 둔다", async () => {
        seedOrder({ expiresAt: Date.now() - 1 });
        expect((await errorOf(call(validRequest()))).code).toBe("deadline-exceeded");
        expect(mockFetch).not.toHaveBeenCalled();
        expect(orderStatus()).toBe("PENDING");
    });

    it("남의 주문이면 금액이 맞아도, 이미 PAID 여도 결제 내역을 돌려주지 않는다", async () => {
        seedOrder({ uid: "someone-else", status: "PAID" });
        mockStore.set(`payments/${ORDER_ID}`, { ...tossOk, uid: "someone-else" });
        expect((await errorOf(call(validRequest()))).code).toBe("permission-denied");
    });
});

describe("confirmPayment — 멱등성·중복 승인 차단", () => {
    it("이미 PAID 인 주문은 토스를 다시 부르지 않고 저장된 결제 내역으로 성공한다", async () => {
        seedOrder({ status: "PAID" });
        mockStore.set(`payments/${ORDER_ID}`, { ...tossOk, paymentKey: "pk_saved", method: "계좌이체" });

        const res = await call(validRequest());

        expect(mockFetch).not.toHaveBeenCalled();
        expect(res).toEqual({
            success: true,
            payment: {
                paymentKey: "pk_saved",
                orderId: ORDER_ID,
                totalAmount: AMOUNT,
                method: "계좌이체",
                status: "DONE",
            },
        });
        expect(orderStatus()).toBe("PAID");
    });

    it("PAID 인데 결제 내역 문서가 없으면 요청 값으로 채워 성공한다", async () => {
        seedOrder({ status: "PAID" });

        const res = await call(validRequest());

        expect(mockFetch).not.toHaveBeenCalled();
        expect(res).toEqual({
            success: true,
            payment: { paymentKey: "pk_1", orderId: ORDER_ID, totalAmount: AMOUNT, method: "", status: "DONE" },
        });
    });

    it("PAID 주문은 만료 시각이 지났어도 멱등 성공한다(승인 완료 후 새로고침)", async () => {
        seedOrder({ status: "PAID", expiresAt: Date.now() - 60 * 60 * 1000 });
        await expect(call(validRequest())).resolves.toMatchObject({ success: true });
        expect(mockFetch).not.toHaveBeenCalled();
    });

    it("PAID 주문이라도 금액이 다르면 거부한다", async () => {
        seedOrder({ status: "PAID" });
        expect((await errorOf(call(validRequest({ amount: 1 })))).code).toBe("failed-precondition");
    });

    it("PROCESSING 주문은 aborted 로 거부하고 토스를 부르지 않는다", async () => {
        seedOrder({ status: "PROCESSING" });
        expect((await errorOf(call(validRequest()))).code).toBe("aborted");
        expect(mockFetch).not.toHaveBeenCalled();
        expect(orderStatus()).toBe("PROCESSING");
    });

    it("같은 주문의 동시 승인 요청은 하나만 토스에 도달하고 나머지는 aborted", async () => {
        seedOrder();
        // 토스 응답을 붙잡아 두어 첫 요청이 PROCESSING 인 동안 두 번째 요청이 들어오게 한다.
        let release!: () => void;
        const gate = new Promise<void>((r) => (release = r));
        mockFetch.mockImplementation(async () => {
            await gate;
            return jsonResponse(tossOk);
        });

        const first = call(validRequest());
        const second = call(validRequest());
        const secondErr = await errorOf(second);
        release();

        expect(secondErr.code).toBe("aborted");
        await expect(first).resolves.toMatchObject({ success: true });
        expect(mockFetch).toHaveBeenCalledTimes(1);
        expect(orderStatus()).toBe("PAID");
    });
});

describe("confirmPayment — 승인 성공", () => {
    it("trim 한 시크릿으로 Basic 인증을 만들어 토스 승인 API 를 한 번 부른다", async () => {
        seedOrder();
        await call(validRequest());

        expect(mockFetch).toHaveBeenCalledTimes(1);
        const [url, init] = mockFetch.mock.calls[0] as [string, RequestInit];
        expect(url).toBe("https://api.tosspayments.com/v1/payments/confirm");
        expect(init.method).toBe("POST");
        const headers = init.headers as Record<string, string>;
        expect(headers.Authorization).toBe(`Basic ${Buffer.from("test_sk_123:").toString("base64")}`);
        expect(JSON.parse(init.body as string)).toEqual({ paymentKey: "pk_1", orderId: ORDER_ID, amount: AMOUNT });
    });

    it("payments 기록과 주문 PAID 확정을 남기고 결제 요약을 돌려준다", async () => {
        seedOrder();
        const res = await call(validRequest());

        expect(res).toEqual({
            success: true,
            payment: { paymentKey: "pk_1", orderId: ORDER_ID, totalAmount: AMOUNT, method: "카드", status: "DONE" },
        });
        expect(mockStore.get(`payments/${ORDER_ID}`)).toEqual({
            ...tossOk,
            uid: "admin-1",
            createdAt: "SERVER_TS",
        });
        expect(mockStore.get(`orders/${ORDER_ID}`)).toMatchObject({ status: "PAID", paidAt: "SERVER_TS" });
    });

    it("승인 후 저장이 일시적으로 실패하면 다시 시도해 PAID 로 확정한다", async () => {
        seedOrder();
        mockBatchFail.value = true;
        mockBatchFail.times = 2; // 두 번 실패, 세 번째 성공

        await expect(call(validRequest())).resolves.toMatchObject({ success: true });

        expect(orderStatus()).toBe("PAID");
        expect(mockStore.get(`payments/${ORDER_ID}`)).toMatchObject({ paymentKey: "pk_1" });
        expect(mockLog).not.toHaveBeenCalledWith("ERROR", "confirmPayment", expect.anything(), expect.anything());
    });

    it("저장이 끝내 실패해도 결제는 이미 승인됐으므로 성공 응답하고, 대조용 정보를 ERROR 로 남긴 뒤 알림 전송을 기다린다", async () => {
        seedOrder();
        mockBatchFail.value = true;

        await expect(call(validRequest())).resolves.toMatchObject({ success: true });
        expect(mockLog).toHaveBeenCalledWith(
            "ERROR",
            "confirmPayment",
            expect.stringContaining("저장 실패"),
            expect.objectContaining({ orderId: ORDER_ID, paymentKey: "pk_1", totalAmount: AMOUNT, uid: "admin-1", attempts: 3 }),
        );
        expect(mockFlushSentry).toHaveBeenCalled();
        expect(mockStore.has(`payments/${ORDER_ID}`)).toBe(false);
    });
});

describe("confirmPayment — 토스 실패 시 롤백", () => {
    it("토스가 승인을 거절하면 토스 메시지로 aborted 를 던지고 주문을 PENDING 으로 되돌린다", async () => {
        seedOrder();
        mockFetch.mockResolvedValue(jsonResponse({ code: "REJECT_CARD_COMPANY", message: "카드사에서 거절했습니다." }, 400));

        const err = await errorOf(call(validRequest()));

        expect(err.code).toBe("aborted");
        expect(err.message).toBe("카드사에서 거절했습니다.");
        expect(orderStatus()).toBe("PENDING");
        expect(mockStore.has(`payments/${ORDER_ID}`)).toBe(false);
    });

    it("거절 응답에 메시지가 없으면 기본 문구를 쓴다", async () => {
        seedOrder();
        mockFetch.mockResolvedValue(jsonResponse({}, 500));

        const err = await errorOf(call(validRequest()));

        expect(err.code).toBe("aborted");
        expect(err.message).toBe("결제 승인에 실패했습니다.");
        expect(orderStatus()).toBe("PENDING");
    });

    it("롤백 후에는 같은 주문으로 다시 승인할 수 있다", async () => {
        seedOrder();
        mockFetch.mockResolvedValueOnce(jsonResponse({ message: "일시 오류" }, 500));
        await errorOf(call(validRequest()));

        await expect(call(validRequest())).resolves.toMatchObject({ success: true });
        expect(mockFetch).toHaveBeenCalledTimes(2);
        expect(orderStatus()).toBe("PAID");
    });

    it("네트워크 오류면 unavailable 을 던지고 주문을 PENDING 으로 되돌린다", async () => {
        seedOrder();
        mockFetch.mockRejectedValue(new TypeError("fetch failed"));

        expect((await errorOf(call(validRequest()))).code).toBe("unavailable");
        expect(orderStatus()).toBe("PENDING");
    });

    it("타임아웃(AbortError)도 unavailable 로 다루고 주문을 PENDING 으로 되돌린다", async () => {
        seedOrder();
        mockFetch.mockRejectedValue(new DOMException("The operation was aborted due to timeout", "TimeoutError"));

        expect((await errorOf(call(validRequest()))).code).toBe("unavailable");
        expect(orderStatus()).toBe("PENDING");
        expect(mockLog).toHaveBeenCalledWith("ERROR", "confirmPayment", expect.any(String), expect.any(Object));
    });

    it("롤백 쓰기가 실패해도 원래 오류(unavailable)를 그대로 전한다", async () => {
        seedOrder();
        mockFetch.mockImplementation(async () => {
            mockStore.delete(`orders/${ORDER_ID}`); // 롤백 update 가 NOT_FOUND 로 실패하게 만든다
            throw new TypeError("fetch failed");
        });

        expect((await errorOf(call(validRequest()))).code).toBe("unavailable");
    });

    it("토스가 JSON 이 아닌 본문(게이트웨이 502 HTML)을 줘도 aborted 로 끝내고 주문을 PENDING 으로 되돌린다", async () => {
        seedOrder();
        mockFetch.mockResolvedValueOnce(new Response("<html>502 Bad Gateway</html>", { status: 502 }));

        const err = await errorOf(call(validRequest()));

        expect(err.code).toBe("aborted");
        expect(orderStatus()).toBe("PENDING");
        // 묶이지 않았으므로 같은 주문으로 다시 승인할 수 있다
        await expect(call(validRequest())).resolves.toMatchObject({ success: true });
        expect(orderStatus()).toBe("PAID");
    });

    it("토스 승인 호출에 함수 제한 시간보다 짧은 타임아웃 신호를 건다", async () => {
        seedOrder();

        await call(validRequest());

        const init = mockFetch.mock.calls[0][1] as RequestInit;
        expect(init.signal).toBeInstanceOf(AbortSignal);
    });
});

describe("confirmPayment — 이미 승인된 결제 복구(ALREADY_PROCESSED_PAYMENT)", () => {
    const alreadyProcessed = () =>
        jsonResponse({ code: "ALREADY_PROCESSED_PAYMENT", message: "이미 처리된 결제 입니다." }, 400);

    it("앞선 시도가 끊긴 사이 토스에서 승인됐으면 결제를 조회해 같은 주문·금액이면 PAID 로 확정한다", async () => {
        seedOrder();
        mockFetch
            .mockResolvedValueOnce(alreadyProcessed())
            .mockResolvedValueOnce(jsonResponse(tossOk));

        await expect(call(validRequest())).resolves.toMatchObject({ success: true, payment: { status: "DONE" } });

        expect(mockFetch).toHaveBeenCalledTimes(2);
        expect(String(mockFetch.mock.calls[1][0])).toBe("https://api.tosspayments.com/v1/payments/pk_1");
        expect(orderStatus()).toBe("PAID");
        expect(mockStore.get(`payments/${ORDER_ID}`)).toMatchObject({ paymentKey: "pk_1", totalAmount: AMOUNT });
    });

    it("조회한 결제의 주문·금액이 다르면 확정하지 않고 aborted + PENDING", async () => {
        seedOrder();
        mockFetch
            .mockResolvedValueOnce(alreadyProcessed())
            .mockResolvedValueOnce(jsonResponse({ ...tossOk, totalAmount: AMOUNT + 1 }));

        const err = await errorOf(call(validRequest()));

        expect(err.code).toBe("aborted");
        expect(orderStatus()).toBe("PENDING");
        expect(mockStore.has(`payments/${ORDER_ID}`)).toBe(false);
    });

    it("조회 자체가 실패해도 aborted + PENDING 으로 끝난다", async () => {
        seedOrder();
        mockFetch
            .mockResolvedValueOnce(alreadyProcessed())
            .mockRejectedValueOnce(new TypeError("fetch failed"));

        expect((await errorOf(call(validRequest()))).code).toBe("aborted");
        expect(orderStatus()).toBe("PENDING");
    });
});
