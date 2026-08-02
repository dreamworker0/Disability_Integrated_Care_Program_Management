/**
 * createOrder — 결제 주문 사전 생성 Cloud Function
 *
 * 결제를 요청하기 전에 서버가 인증 사용자의 orgId로 이용자 수를 세어
 * 결제 금액을 확정하고, orders/{orderId} 문서에 PENDING 상태로 기록한다.
 * 클라이언트는 반환된 orderId·amount 로만 토스 결제를 요청하므로,
 * 결제 요청~승인 사이에 이용자 수가 바뀌어도 주문 시점 금액이 유지된다.
 *
 * 보안 사항:
 * - 금액은 서버에서만 산정 (클라이언트 입력 신뢰하지 않음)
 * - orderId 도 서버에서 생성 (클라이언트 위조 방지, 추적 가능)
 * - Firebase Auth 인증 필수
 */
import { onCall, HttpsError } from "firebase-functions/v2/https";
import { getFirestore, FieldValue } from "firebase-admin/firestore";
import { randomUUID } from "node:crypto";
import { log } from "../utils/helpers";
import { checkRateLimitByUid } from "../utils/rateLimit";
import { RATE_LIMITS } from "../utils/constants";
import {
    UNIT_PRICE_PER_BENEFICIARY,
    ORDER_EXPIRY_MS,
    type OrderDoc,
} from "../utils/payment";

const ORDER_NAME = "활동지원 서비스 이용료";

export const createOrder = onCall(
    {
        region: "asia-northeast3",
        timeoutSeconds: 30,
        memory: "256MiB",
        // 2026-08-02: false → true. "왜 껐는지"를 이력에서 확인한 결과 **사유가 없었다**:
        //   1) false 는 최초 구현 커밋(5f1384f, 2026-06-03)에 주석 없이 그대로 들어왔다 —
        //      실패해서 끈 것이 아니라 켜본 적이 없는 것이다.
        //   2) DEV 가 CustomProvider(디버그 토큰 전용)라는 제약은 이미 강제 중인 callable 11개에도
        //      똑같이 적용되므로 결제만 끈 이유가 될 수 없다.
        //   3) 운영 orders·payments 가 각각 0건이라 막힐 실사용이 없다(npm run db-count).
        // 결제는 남용 표면이 가장 큰 엔드포인트라 강제가 기본이어야 한다.
        // ⚠️ 결제 기능을 처음 실제로 시험할 때 App Check 토큰 획득까지 함께 확인할 것.
        enforceAppCheck: true,
        cors: true,
    },
    async (request) => {
        // 1. 인증 검증
        if (!request.auth) {
            throw new HttpsError("unauthenticated", "인증이 필요합니다.");
        }

        const uid = request.auth.uid;

        // 남용·비용 증폭 방어 (App Check off 대체 통제). 한도 초과 시 resource-exhausted throw.
        await checkRateLimitByUid("createOrder", uid, RATE_LIMITS.createOrder.max, RATE_LIMITS.createOrder.windowSec);

        const orgId = request.auth.token.orgId as string | undefined;
        if (!orgId) {
            throw new HttpsError("permission-denied", "소속 기관 정보가 없습니다.");
        }

        // 결제(요금 정산)는 기관 관리 책임 — admin/superAdmin 만 주문 생성 가능
        const role = request.auth.token.role as string | undefined;
        if (role !== "admin" && role !== "superAdmin") {
            throw new HttpsError("permission-denied", "결제는 기관 관리자만 진행할 수 있습니다.");
        }

        // 2. 서버에서 이용자 수를 세어 결제 금액 확정
        const db = getFirestore();
        const beneficiaryCountSnap = await db
            .collection("beneficiaries")
            .where("orgId", "==", orgId)
            .count()
            .get();
        const beneficiaryCount = beneficiaryCountSnap.data().count;
        const amount = beneficiaryCount * UNIT_PRICE_PER_BENEFICIARY;

        if (amount <= 0) {
            throw new HttpsError(
                "failed-precondition",
                "결제할 이용자가 없습니다. 이용자를 먼저 등록해 주세요."
            );
        }

        // 3. orders/{orderId} 문서 생성 (PENDING)
        const orderId = `order_${randomUUID().replace(/-/g, "")}`;
        const expiresAt = Date.now() + ORDER_EXPIRY_MS;

        const order: OrderDoc = {
            orderId,
            uid,
            orgId,
            amount,
            beneficiaryCount,
            unitPrice: UNIT_PRICE_PER_BENEFICIARY,
            orderName: ORDER_NAME,
            status: "PENDING",
            expiresAt,
        };

        await db.collection("orders").doc(orderId).set({
            ...order,
            createdAt: FieldValue.serverTimestamp(),
        });

        log("INFO", "createOrder", `주문 생성: ${orderId} (${amount}원, ${beneficiaryCount}명)`, {
            orgId,
            uid,
        });

        // 4. 클라이언트가 결제 요청에 사용할 값 반환
        return {
            orderId,
            amount,
            orderName: ORDER_NAME,
            beneficiaryCount,
        };
    }
);
