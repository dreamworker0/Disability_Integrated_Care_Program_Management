/**
 * confirmPayment — 토스페이먼츠 결제 승인 Cloud Function
 *
 * 클라이언트에서 결제 인증이 완료된 후, paymentKey·orderId·amount를
 * 전달받아 토스페이먼츠 결제 승인 API를 호출한다.
 *
 * 보안 사항:
 * - 시크릿 키는 서버에서만 사용 (절대 클라이언트 노출 금지)
 * - 금액 위변조 방지: 클라이언트가 보낸 amount를 신뢰하지 않고,
 *   서버가 인증 사용자의 orgId로 이용자 수를 직접 세어 기대 금액을 재계산해 대조한다.
 *   (한계: 결제 요청 시점과 승인 시점 사이에 이용자 수가 바뀌면 불일치할 수 있다.
 *    완전한 방어를 위해서는 결제 전 주문(order) 레코드를 서버에서 사전 생성하고
 *    그 확정 금액과 대조하는 패턴이 필요하다 — 별도 과제.)
 * - Firebase Auth 인증 필수
 */
import { onCall, HttpsError } from "firebase-functions/v2/https";
import { defineString } from "firebase-functions/params";
import { getFirestore, FieldValue } from "firebase-admin/firestore";
import { log } from "../utils/helpers";

const TOSS_SECRET_KEY = defineString("TOSS_SECRET_KEY");

/** 이용자 1인당 월 이용료 (원). 클라이언트 PaymentPage 와 동일해야 한다. */
const UNIT_PRICE_PER_BENEFICIARY = 5000;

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

export const confirmPayment = onCall(
    {
        region: "asia-northeast3",
        timeoutSeconds: 30,
        memory: "256MiB",
        enforceAppCheck: false,
        cors: true,
    },
    async (request) => {
        // 1. 인증 검증
        if (!request.auth) {
            throw new HttpsError("unauthenticated", "인증이 필요합니다.");
        }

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

        // 3. 금액 위변조 검증 — 서버가 직접 기대 금액을 재계산해 대조한다.
        const db = getFirestore();
        const orgId = request.auth.token.orgId as string | undefined;
        if (!orgId) {
            throw new HttpsError("permission-denied", "소속 기관 정보가 없습니다.");
        }

        const beneficiaryCountSnap = await db
            .collection("beneficiaries")
            .where("orgId", "==", orgId)
            .count()
            .get();
        const expectedAmount =
            beneficiaryCountSnap.data().count * UNIT_PRICE_PER_BENEFICIARY;

        if (amount !== expectedAmount) {
            log("WARNING", "confirmPayment", "결제 금액 불일치 — 승인 거부", {
                orgId,
                clientAmount: amount,
                expectedAmount,
                orderId,
            });
            throw new HttpsError(
                "failed-precondition",
                "결제 금액이 올바르지 않습니다. 페이지를 새로고침한 뒤 다시 시도해 주세요."
            );
        }

        // 4. 토스페이먼츠 결제 승인 API 호출
        const secretKey = TOSS_SECRET_KEY.value();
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
            });
        } catch (fetchErr) {
            log("ERROR", "confirmPayment", "토스페이먼츠 API 호출 실패", {
                error: (fetchErr as Error).message,
            });
            throw new HttpsError("unavailable", "결제 서버에 연결할 수 없습니다.");
        }

        const responseData = (await tossResponse.json()) as TossPaymentResponse & {
            code?: string;
            message?: string;
        };

        // 5. 결제 승인 실패 처리
        if (!tossResponse.ok) {
            log("WARNING", "confirmPayment", "결제 승인 실패", {
                status: tossResponse.status,
                code: responseData.code,
                message: responseData.message,
                orderId,
            });
            throw new HttpsError(
                "aborted",
                responseData.message || "결제 승인에 실패했습니다."
            );
        }

        // 6. Firestore에 결제 내역 저장
        const uid = request.auth.uid;

        try {
            await db.collection("payments").doc(orderId).set({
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
        } catch (dbErr) {
            // 결제는 이미 승인됐으므로 DB 저장 실패는 로그만 남김
            log("ERROR", "confirmPayment", "결제 내역 Firestore 저장 실패", {
                error: (dbErr as Error).message,
                orderId,
            });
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
