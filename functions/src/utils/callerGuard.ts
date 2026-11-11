/**
 * callerGuard — 관리 콜러블의 호출자 재직 상태 확인
 *
 * 관리 함수들(disableUser·reactivateUser·regenerateInviteCode·withdrawOrganization·restoreUser·
 * purgeOrganization·refreshDashboardStats·sendAdminNotice)은 호출자 권한을 claims 가 아니라
 * **users 문서의 role** 로 판정한다. 비활성·퇴사 처리는 claims 를 비우지만(setCustomClaims →
 * desiredClaims) 문서의 role/organizationId 는 그대로 남기므로, 문서만 보는 함수에서는 퇴사한
 * admin 이 여전히 admin 이었다 — Auth 계정이 잠기지 않은 퇴사 처리라면 새 ID 토큰으로 계속 호출할
 * 수 있고, 잠겼더라도 이미 발급된 ID 토큰(최대 ~1시간)은 콜러블이 폐기 여부를 확인하지 않는다.
 *
 * 그래서 role 확인과 함께 재직 상태(isRevokedStatus)도 본다. 기준은 claims 회수와 같은
 * customClaims.isRevokedStatus 하나다 — 'on_leave'(휴직)는 회수 대상이 아니다.
 */
import { HttpsError } from "firebase-functions/v2/https";
import { isRevokedStatus } from "./customClaims";

/**
 * 호출자 users 문서가 비활성·퇴사 상태면 permission-denied 를 던진다.
 * 문서가 없을 때의 처리는 각 함수의 role 확인에 맡긴다(role 이 없으면 이미 거부된다).
 */
export function assertCallerActive(caller: { status?: unknown } | null | undefined): void {
    if (caller && isRevokedStatus(caller.status)) {
        throw new HttpsError(
            "permission-denied",
            "비활성화되었거나 퇴사 처리된 계정으로는 이 작업을 할 수 없습니다.",
        );
    }
}
