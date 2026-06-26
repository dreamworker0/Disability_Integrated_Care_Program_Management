/**
 * setCustomClaims — 사용자 문서 변경 시 Custom Claims 자동 설정
 *
 * users/{uid} 문서가 생성/수정/삭제될 때 Firebase Auth Custom Claims를 동기화.
 * Claims에 role과 orgId를 저장하여 Firestore 보안 규칙에서 get() 호출 없이
 * 역할/기관 검증이 가능하도록 함.
 *
 * 권한 회수(보안): 비활성(disabled)·퇴사(resigned) 상태이거나 문서가 삭제되면
 * Claims를 비워 Firestore 접근 권한을 회수하고, Refresh Token을 폐기해 기존
 * 세션이 토큰 만료 후 갱신되지 못하게 한다. status 만 바뀌어도(disableUser 가
 * role/orgId 는 두고 status 만 변경) Claims가 동기화되도록 status 전이를 추적한다.
 */
import { onDocumentWritten } from "firebase-functions/firestore";
import { getAuth } from "firebase-admin/auth";

// 권한을 회수해야 하는 상태 — 이 상태의 사용자는 Claims를 비운다.
const DEACTIVATED_STATUSES = new Set(["disabled", "resigned"]);

/** 기존 세션 즉시 무효화 — Refresh Token 폐기 (Auth 계정이 없으면 조용히 무시) */
async function revokeTokens(uid: string): Promise<void> {
    try {
        await getAuth().revokeRefreshTokens(uid);
        console.log(`[CustomClaims] Refresh Token 폐기: ${uid}`);
    } catch (err: unknown) {
        const authErr = err as { code?: string };
        if (authErr.code !== "auth/user-not-found") {
            console.warn(`[CustomClaims] 토큰 폐기 실패(무시): ${uid}`, authErr.code);
        }
    }
}

export const setCustomClaims = onDocumentWritten(
    {
        document: "users/{uid}",
        region: "asia-northeast3",
    },
    async (event) => {
        const uid = event.params.uid;
        const after = event.data?.after?.data();
        const before = event.data?.before?.data();

        try {
            if (!after) {
                // 문서 삭제(기관 탈퇴/삭제 등) → Claims 초기화 + 세션 폐기
                await getAuth().setCustomUserClaims(uid, {});
                await revokeTokens(uid);
                console.log(`[CustomClaims] Claims 초기화(문서 삭제): ${uid}`);
                return;
            }

            const deactivated = DEACTIVATED_STATUSES.has(after.status);
            const wasDeactivated = before
                ? DEACTIVATED_STATUSES.has(before.status)
                : false;

            // 비활성/퇴사 직원은 Claims를 비워 권한을 회수한다.
            const newClaims: { role?: string; orgId?: string | null } = deactivated
                ? {}
                : {
                    role: after.role || "employee",
                    orgId: after.organizationId || null,
                };

            // 변경 전 Claims와 동일하면 스킵 (불필요한 API 호출 방지, status 전이까지 반영)
            if (before) {
                const sameClaims = deactivated
                    ? wasDeactivated
                    : !wasDeactivated
                        && (before.role || "employee") === newClaims.role
                        && (before.organizationId || null) === (newClaims.orgId ?? null);
                if (sameClaims) return;
            }

            await getAuth().setCustomUserClaims(uid, newClaims);

            // 활성 → 비활성으로 '전이'한 순간에만 기존 세션을 폐기한다.
            if (deactivated && !wasDeactivated) {
                await revokeTokens(uid);
            }

            console.log(
                deactivated
                    ? `[CustomClaims] Claims 회수(비활성/퇴사): ${uid}`
                    : `[CustomClaims] Claims 설정 완료: ${uid} → role=${newClaims.role}, orgId=${newClaims.orgId}`
            );
        } catch (err: unknown) {
            // Auth에 존재하지 않는 UID인 경우 (문서만 있고 Auth 계정이 없는 경우)
            const authErr = err as { code?: string };
            if (authErr.code === "auth/user-not-found") {
                console.warn(
                    `[CustomClaims] Auth 계정 없음, Claims 설정 스킵: ${uid}`
                );
                return;
            }
            console.error(`[CustomClaims] Claims 설정 실패: ${uid}`, err);
        }
    }
);
