/**
 * confirmPayment — 토스페이먼츠 결제 승인 Cloud Function
 *
 * 클라이언트에서 결제 인증이 완료된 후, paymentKey·orderId·amount를
 * 전달받아 토스페이먼츠 결제 승인 API를 호출한다.
 *
 * 보안 사항:
 * - 시크릿 키는 서버에서만 사용 (절대 클라이언트 노출 금지)
 * - 금액 위변조 방지: createOrder 가 사전 생성한 orders/{orderId} 문서의
 *   확정 금액과 대조한다. 클라이언트가 보낸 amount 도 이 값과 일치해야 한다.
 *   (이로써 결제 요청~승인 사이 이용자 수 변동과 금액 위조를 모두 방어한다.)
 * - 중복 승인 방지: 트랜잭션으로 주문 상태를 PENDING → PROCESSING 으로 선점하고,
 *   승인 성공 시 PAID 로 확정한다. 이미 PAID 인 주문은 멱등 성공으로 응답한다.
 * - Firebase Auth 인증 필수
 */
import { onCall, HttpsError } from "firebase-functions/v2/https";
import { defineSecret } from "firebase-functions/params";
import { getFirestore, FieldValue } from "firebase-admin/firestore";
import { log } from "../utils/helpers";
import { flushSentry } from "../utils/sentry";
import { checkRateLimitByUid } from "../utils/rateLimit";
import { RATE_LIMITS } from "../utils/constants";
import type { OrderDoc } from "../utils/payment";

// 결제 비밀키 — Secret Manager 로 관리. 배포 전 `firebase functions:secrets:set TOSS_SECRET_KEY` 필요.
const TOSS_SECRET_KEY = defineSecret("TOSS_SECRET_KEY");

interface ConfirmPaymentRequest {
    paymentKey: string;
    orderId: string;
    amount: number;
}

interface TossPaymentResponse {
    paymentKey: string;
    orderId: string;
    totalAmount: number;
    method: string;
    status: string;
    requestedAt: string;
    approvedAt: string;
    [key: string]: unknown;
}

/** 토스 승인 뒤 결제 내역 저장 시도 횟수와 재시도 간격(ms, 시도마다 배수로 늘어난다). */
const PAYMENT_SAVE_ATTEMPTS = 3;
const PAYMENT_SAVE_BACKOFF_MS = 400;

/** 토스 승인 API 대기 상한 — 함수 timeoutSeconds(30)보다 짧아야 PENDING 복구가 실행된다. */
const TOSS_TIMEOUT_MS = 20_000;

/**
 * paymentKey 로 토스 결제를 조회한다. 실패하면 null(호출부가 승인 실패로 처리한다).
 * ALREADY_PROCESSED_PAYMENT 복구 전용 — 승인 경로에서만 쓴다.
 */
async function lookupTossPayment(paymentKey: string, authHeader: string): Promise<TossPaymentResponse | null> {
    try {
        const res = await fetch(`https://api.tosspayments.com/v1/payments/${encodeURIComponent(paymentKey)}`, {
            headers: { Authorization: authHeader },
            signal: AbortSignal.timeout(5_000),
        });
        if (!res.ok) return null;
        return (await res.json()) as TossPaymentResponse;
    } catch {
        return null;
    }
}

export const confirmPayment = onCall(
    {
        region: "asia-northeast3",
        timeoutSeconds: 30,
        memory: "256MiB",
        // 2026-08-02: false → true — 근거는 createOrder.ts 의 같은 설정 주석 참고.
        // 이 함수는 PG 리다이렉트 복귀 페이지(PaymentSuccess)에서 새 페이지 로드 직후 호출된다 —
        // App Check 초기화가 앱 부팅에 있고 callable 이 토큰을 await 하므로 동작하지만,
        // 결제 기능 첫 실사용 시 이 경로를 특히 확인할 것.
        enforceAppCheck: true,
        cors: true,
        secrets: [TOSS_SECRET_KEY],
    },
    async (request) => {
        // 1. 인증 검증
        if (!request.auth) {
            throw new HttpsError("unauthenticated", "인증이 필요합니다.");
        }
        const uid = request.auth.uid;

        // 외부 토스 API 호출·트랜잭션 선점 전에 남용·비용 증폭을 차단 (App Check off 대체 통제).
        await checkRateLimitByUid("confirmPayment", uid, RATE_LIMITS.confirmPayment.max, RATE_LIMITS.confirmPayment.windowSec);

        const { paymentKey, orderId, amount } = request.data as ConfirmPaymentRequest;

        // 2. 필수 파라미터 검증
        if (!paymentKey || !orderId || !amount) {
            throw new HttpsError(
                "invalid-argument",
                "paymentKey, orderId, amount는 필수입니다."
            );
        }
        if (typeof amount !== "number" || amount <= 0) {
            throw new HttpsError("invalid-argument", "amount는 0보다 큰 숫자여야 합니다.");
        }

        const db = getFirestore();
        const orderRef = db.collection("orders").doc(orderId);

        // 3. 주문 대조 + 상태 선점 (트랜잭션)
        //    - 주문이 본인 것인지, 만료되지 않았는지, 금액이 확정 금액과 일치하는지 검증
        //    - 이미 PAID 면 멱등 성공으로 응답, PROCESSING 이면 동시 승인 차단
        const alreadyPaid = await db.runTransaction(async (tx) => {
            const snap = await tx.get(orderRef);
            if (!snap.exists) {
                throw new HttpsError("not-found", "주문 정보를 찾을 수 없습니다. 다시 시도해 주세요.");
            }
            const order = snap.data() as OrderDoc;

            if (order.uid !== uid) {
                throw new HttpsError("permission-denied", "본인의 주문이 아닙니다.");
            }
            if (order.amount !== amount) {
                log("WARNING", "confirmPayment", "결제 금액 불일치 — 승인 거부", {
                    orderId,
                    clientAmount: amount,
                    orderAmount: order.amount,
                });
                throw new HttpsError(
                    "failed-precondition",
                    "결제 금액이 올바르지 않습니다. 페이지를 새로고침한 뒤 다시 시도해 주세요."
                );
            }

            // 이미 승인 완료된 주문 → 멱등 성공
            if (order.status === "PAID") {
                return true;
            }
            // 다른 요청이 승인 처리 중
            if (order.status === "PROCESSING") {
                throw new HttpsError("aborted", "이미 결제가 처리 중입니다. 잠시 후 다시 확인해 주세요.");
            }
            // PENDING 상태에서만 만료 검증 후 선점
            if (order.expiresAt < Date.now()) {
                throw new HttpsError(
                    "deadline-exceeded",
                    "주문 유효 시간이 만료되었습니다. 다시 결제를 시작해 주세요."
                );
            }

            tx.update(orderRef, { status: "PROCESSING" });
            return false;
        });

        // 이미 결제된 주문이면 토스 재호출 없이 즉시 성공 응답
        if (alreadyPaid) {
            const paid = (await db.collection("payments").doc(orderId).get()).data();
            return {
                success: true,
                payment: {
                    paymentKey: paid?.paymentKey ?? paymentKey,
                    orderId,
                    totalAmount: paid?.totalAmount ?? amount,
                    method: paid?.method ?? "",
                    status: paid?.status ?? "DONE",
                },
            };
        }

        // 4. 토스페이먼츠 결제 승인 API 호출
        // trim() 필수 — 지우지 말 것. Secret Manager 에 값을 넣을 때 오염이 섞여 들어가기 쉽고
        // (CLI 파이프·에디터 저장 등), 그대로 Basic 인증에 넣으면 토스가 401 로 거부한다.
        // 원인이 인증 헤더라는 게 로그에 드러나지 않아 진단이 오래 걸리는 부류의 버그다.
        //
        // 실측(2026-07-29): 선행 서비스 두 곳의 TOSS_SECRET_KEY 가 **둘 다 UTF-8 BOM
        // (ef bb bf)으로 시작**하고, 주간활동 쪽은 후행 CRLF 까지 있다. 그런데도 결제가
        // 동작해 온 것은 이 trim() 덕이다 — JS trim() 은 U+FEFF 를 WhiteSpace 로 취급해
        // (ECMAScript WhiteSpace 의 <ZWNBSP>) BOM 과 CR/LF 를 함께 떼어낸다.
        // 상세: docs/통합돌봄-분기-체크리스트.md 2-3-1
        const secretKey = TOSS_SECRET_KEY.value().trim();
        const authHeader = `Basic ${Buffer.from(`${secretKey}:`).toString("base64")}`;

        let tossResponse: Response;
        try {
            tossResponse = await fetch("https://api.tosspayments.com/v1/payments/confirm", {
                method: "POST",
                headers: {
                    Authorization: authHeader,
                    "Content-Type": "application/json",
                },
                body: JSON.stringify({ paymentKey, orderId, amount }),
                // 함수 제한 시간(30초)보다 먼저 끊는다. 끊지 않으면 토스가 응답하지 않을 때 함수가
                // 강제 종료돼 아래 PENDING 복구가 실행되지 않고, 주문이 PROCESSING 에 영구히 묶였다
                // (재시도는 "이미 처리 중"으로 거부). 끊긴 사이 토스에서 실제로 승인됐다면 재시도가
                // ALREADY_PROCESSED_PAYMENT 를 받으므로 아래에서 결제를 조회해 이어서 확정한다.
                signal: AbortSignal.timeout(TOSS_TIMEOUT_MS),
            });
        } catch (fetchErr) {
            // 외부 호출 실패 → 주문 상태를 PENDING 으로 되돌려 재시도 허용
            await orderRef.update({ status: "PENDING" }).catch(() => undefined);
            log("ERROR", "confirmPayment", "토스페이먼츠 API 호출 실패", {
                error: (fetchErr as Error).message,
            });
            throw new HttpsError("unavailable", "결제 서버에 연결할 수 없습니다.");
        }

        // 본문이 JSON 이 아닐 수 있다(게이트웨이 502 HTML 등). 예전에는 여기서 던져 아래 PENDING 복구를
        // 건너뛰었고, 주문이 PROCESSING 에 묶여 같은 주문으로 다시 결제할 수 없었다.
        let responseData = (await tossResponse.json().catch(() => null)) as (TossPaymentResponse & {
            code?: string;
            message?: string;
        }) | null;

        // 4-1. 이미 승인된 결제 — 앞선 시도가 타임아웃·네트워크 오류로 응답을 못 받은 사이 토스에서는
        // 승인됐던 경우다. 결제를 조회해 같은 주문·금액의 완료 건이면 그대로 확정한다(돈은 나갔는데 기록이
        // 없는 상태를 남기지 않는다). 조회가 맞지 않으면 아래 실패 처리로 간다.
        if (!tossResponse.ok && responseData?.code === "ALREADY_PROCESSED_PAYMENT") {
            const existing = await lookupTossPayment(paymentKey, authHeader);
            if (existing && existing.orderId === orderId && existing.totalAmount === amount && existing.status === "DONE") {
                log("WARNING", "confirmPayment", "이미 승인된 결제를 조회해 확정한다", { orderId });
                tossResponse = new Response(null, { status: 200 });
                responseData = existing;
            }
        }

        // 5. 결제 승인 실패 처리 → 주문 상태 복구
        if (!tossResponse.ok || !responseData) {
            await orderRef.update({ status: "PENDING" }).catch(() => undefined);
            log("WARNING", "confirmPayment", "결제 승인 실패", {
                status: tossResponse.status,
                code: responseData?.code,
                message: responseData?.message,
                unparsableBody: responseData === null,
                orderId,
            });
            throw new HttpsError(
                "aborted",
                responseData?.message || "결제 승인에 실패했습니다."
            );
        }

        // 6. 결제 내역 저장 + 주문 PAID 확정 (배치로 함께 커밋)
        //
        // 여기까지 왔으면 토스에서는 **이미 결제가 승인됐다**(돈이 나갔다). 저장이 실패하면 결제 기록이 없고
        // 주문이 PROCESSING 에 남아 같은 주문으로 다시 결제할 수도 없다. 예전에는 한 번 실패하면 로그만 남겼다.
        // 일시적 오류(DEADLINE_EXCEEDED 등)는 짧게 다시 시도하고, 그래도 실패하면 운영자가 토스 내역과 대조해
        // 바로잡을 수 있게 결제 키·금액·사용자를 남기고, 알림(Discord)이 실제로 나간 뒤에 응답한다
        // (onCall 은 응답 뒤 CPU 가 묶여 기다리지 않은 알림이 사라질 수 있다).
        const writePaymentRecord = async () => {
            const batch = db.batch();
            batch.set(db.collection("payments").doc(orderId), {
                paymentKey: responseData.paymentKey,
                orderId: responseData.orderId,
                totalAmount: responseData.totalAmount,
                method: responseData.method,
                status: responseData.status,
                requestedAt: responseData.requestedAt,
                approvedAt: responseData.approvedAt,
                uid,
                createdAt: FieldValue.serverTimestamp(),
            });
            batch.update(orderRef, { status: "PAID", paidAt: FieldValue.serverTimestamp() });
            await batch.commit();
        };
        let saved = false;
        let lastDbErr: unknown;
        for (let attempt = 0; attempt < PAYMENT_SAVE_ATTEMPTS && !saved; attempt++) {
            if (attempt > 0) await new Promise((r) => setTimeout(r, PAYMENT_SAVE_BACKOFF_MS * attempt));
            try {
                await writePaymentRecord();
                saved = true;
            } catch (dbErr) {
                lastDbErr = dbErr;
            }
        }
        if (!saved) {
            log("ERROR", "confirmPayment", "결제 승인 후 결제 내역 Firestore 저장 실패 — 수동 대조 필요", {
                error: (lastDbErr as Error)?.message,
                orderId,
                paymentKey: responseData.paymentKey,
                totalAmount: responseData.totalAmount,
                uid,
                attempts: PAYMENT_SAVE_ATTEMPTS,
            });
            await flushSentry();
        }

        log("INFO", "confirmPayment", `결제 승인 완료: ${orderId} (${responseData.totalAmount}원)`);

        return {
            success: true,
            payment: {
                paymentKey: responseData.paymentKey,
                orderId: responseData.orderId,
                totalAmount: responseData.totalAmount,
                method: responseData.method,
                status: responseData.status,
            },
        };
    }
);
