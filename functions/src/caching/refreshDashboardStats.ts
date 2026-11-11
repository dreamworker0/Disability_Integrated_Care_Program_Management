import { onCall, HttpsError } from "firebase-functions/v2/https";
import { assertCallerActive } from "../utils/callerGuard";
import { getFirestore } from "firebase-admin/firestore";
import { computeAllDashboardStats } from "./computeDashboardStats";
import { checkRateLimitByUid } from "../utils/rateLimit";

/**
 * SuperAdmin이 수동으로 대시보드 통계를 즉시 갱신할 수 있는 onCall 함수.
 * 배포 직후 초기 시딩 또는 대량 작업 후 즉시 반영에 사용.
 *
 * 비용 주의: 이 함수 한 번이 스케줄러 한 번과 같은 전 기간 풀스캔(수만 read)이다.
 * 버튼 연타나 시딩 재시도 루프가 그대로 청구서가 되므로 두 겹으로 막는다(ADR-0008).
 *   1) 신선도 가드 — 60초 안에 이미 계산된 통계가 있으면 재계산하지 않고 skipped 반환.
 *      캐시 문서가 없는 최초 시딩 경로(useServiceDashboard)는 lastUpdatedAt 이 없어
 *      가드를 그냥 통과한다.
 *   2) 레이트 리밋 — 계정당 10분에 5회.
 */
const FRESH_WINDOW_MS = 60 * 1000;

export const refreshDashboardStats = onCall(
    // enforceAppCheck 는 생략하면 기본값이 false 다 — 반드시 명시한다(2026-08-02 추가).
    // superAdmin 이 브라우저에서 httpsCallable 로만 호출한다(useServiceDashboard). 서버 간 호출은 없다 —
    // 스케줄러(computeDashboardStatsScheduler)는 별도로 직접 계산하고 이 함수를 부르지 않는다.
    { region: "asia-northeast3", timeoutSeconds: 300, memory: "512MiB", enforceAppCheck: true },
    async (request) => {
        if (!request.auth) {
            throw new HttpsError("unauthenticated", "인증이 필요합니다.");
        }

        const db = getFirestore();
        const userDoc = await db.collection("users").doc(request.auth.uid).get();
        const userData = userDoc.data();
        if (!userData || userData.role !== "superAdmin") {
            throw new HttpsError("permission-denied", "superAdmin 권한이 필요합니다.");
        }
        assertCallerActive(userData);

        await checkRateLimitByUid("refreshDashboardStats", request.auth.uid, 5, 600);

        const statsDoc = await db.doc("system/dashboardStats").get();
        const lastUpdatedAt = statsDoc.data()?.lastUpdatedAt;
        if (typeof lastUpdatedAt === "string") {
            const age = Date.now() - new Date(lastUpdatedAt).getTime();
            if (Number.isFinite(age) && age >= 0 && age < FRESH_WINDOW_MS) {
                console.log(`[refreshDashboardStats] ${Math.round(age / 1000)}초 전 계산된 통계가 있어 재계산을 건너뛴다.`);
                return { success: true, skipped: true, lastUpdatedAt };
            }
        }

        await computeAllDashboardStats();

        return { success: true, skipped: false };
    }
);
