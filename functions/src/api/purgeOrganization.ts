/**
 * purgeOrganization — superAdmin 이 삭제·탈퇴 상태의 기관을 즉시 영구 삭제한다 (onCall).
 *
 * 예전에는 브라우저(src/lib/firestore/organizations.ts permanentDeleteOrganization)가 기관 문서와
 * users 문서만 지워, 이용자 개인정보·활동기록·Storage 파일·로그인 계정이 남았다. 브라우저로는
 * Storage 일괄 삭제·Auth 계정 삭제를 할 수 없으므로 서버로 옮기고, 30일 자동 영구 삭제
 * (scheduler/autoPurgeOrgs)와 같은 purgeOrganizationData 를 쓴다. 결제 기록은 남긴다.
 *
 * 안전장치: 호출자가 superAdmin(users 문서 기준)이어야 하고, 대상 기관은 status 가
 * deleted 또는 withdrawn 이어야 한다(화면도 그 두 목록에서만 버튼을 보여 준다).
 */
import { onCall, HttpsError } from "firebase-functions/v2/https";
import { assertCallerActive } from "../utils/callerGuard";
import { getFirestore } from "firebase-admin/firestore";
import { defaultPurgeDeps, purgeOrganizationData } from "../utils/purgeOrganization";
import { log } from "../utils/helpers";

const PURGEABLE_STATUSES = new Set(["deleted", "withdrawn"]);

export const purgeOrganization = onCall(
    {
        region: "asia-northeast3",
        enforceAppCheck: true,
        // 기관 데이터가 많으면 삭제에 시간이 걸린다(하위 컬렉션·Storage·Auth 포함).
        timeoutSeconds: 540,
        memory: "512MiB",
    },
    async (request) => {
        if (!request.auth) {
            throw new HttpsError("unauthenticated", "로그인이 필요합니다.");
        }
        const orgId = request.data?.orgId;
        if (typeof orgId !== "string" || !orgId || orgId.includes("/")) {
            throw new HttpsError("invalid-argument", "영구 삭제할 기관 ID가 필요합니다.");
        }

        const db = getFirestore();
        const caller = await db.collection("users").doc(request.auth.uid).get();
        if (caller.data()?.role !== "superAdmin") {
            throw new HttpsError("permission-denied", "플랫폼 관리자만 기관을 영구 삭제할 수 있습니다.");
        }
        assertCallerActive(caller.data());

        const orgSnap = await db.collection("organizations").doc(orgId).get();
        if (!orgSnap.exists) {
            throw new HttpsError("not-found", "기관을 찾을 수 없습니다. 이미 영구 삭제되었을 수 있습니다.");
        }
        const status = orgSnap.data()?.status;
        if (!PURGEABLE_STATUSES.has(status)) {
            throw new HttpsError(
                "failed-precondition",
                "삭제 또는 탈퇴 처리된 기관만 영구 삭제할 수 있습니다.",
            );
        }

        try {
            const report = await purgeOrganizationData(orgId, defaultPurgeDeps());
            log("INFO", "purgeOrganization", "기관 즉시 영구 삭제 완료", {
                orgId,
                by: request.auth.uid,
                deletedDocs: report.deletedDocs,
                deletedAuthUsers: report.deletedAuthUsers,
            });
            return { success: true, ...report };
        } catch (err: unknown) {
            // 기관 문서는 마지막에 지우므로, 실패하면 기관이 목록에 남아 다시 시도할 수 있다.
            log("ERROR", "purgeOrganization", "기관 즉시 영구 삭제 실패", {
                orgId,
                by: request.auth.uid,
                error: err instanceof Error ? err.message : String(err),
            });
            throw new HttpsError("internal", "영구 삭제 중 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.");
        }
    }
);
