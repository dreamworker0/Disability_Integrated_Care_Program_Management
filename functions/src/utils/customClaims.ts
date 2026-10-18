/**
 * customClaims — users/{uid} 문서에서 Auth Custom Claims 의 목표값을 도출한다.
 *
 * Claims(`role`/`orgId`)는 firestore.rules 가 get() 없이 권한을 판정하는 근거다
 * (`isOrgMember`/`isOrgAdmin`/`isSuperAdmin`). setCustomClaims 트리거가 이 값으로 동기화한다.
 */

/** 동기화 대상이 되는 users 문서의 최소 형상 */
export interface UserDocClaimsSource {
    role?: unknown;
    organizationId?: unknown;
    status?: unknown;
}

/**
 * 접근이 회수된 재직 상태 — claims 를 갖지 않는다.
 * 'on_leave'(휴직)는 로그인·조회가 열려 있는 상태라 포함하지 않는다(포크 원본 주간활동 앱과 같은 정책).
 */
const REVOKED_STATUSES = new Set(["disabled", "resigned"]);

export function isRevokedStatus(status: unknown): boolean {
    return typeof status === "string" && REVOKED_STATUSES.has(status);
}

export type ManagedClaims = {
    role: string;
    orgId: string | null;
};

/**
 * users 문서에서 목표 claims 를 도출한다. 문서가 없으면 빈 claims(초기화).
 *
 * **비활성·퇴사 상태도 빈 claims 다.** 이게 없으면 재직 상태가 권한에 반영되지 않는다:
 * 예전 관리자 편집 폼은 퇴사 처리 때 disableUser 콜러블(claims 초기화 + Auth 계정 잠금)이 실패해도
 * 오류를 삼키고 status:'resigned' 만 기록했고(2026-10-18 수정), 예전 트리거는 role/orgId 만
 * 비교해 이 쓰기를 건너뛰었다. 그래서 화면에는 '퇴사'로 보이는데 claims 는 그대로 남아 기관
 * 데이터를 계속 읽을 수 있었다. 이제 상태 쓰기 자체가 claims 회수가 된다(어떤 쓰기 경로든).
 */
export function desiredClaims(
    doc: UserDocClaimsSource | null | undefined,
): ManagedClaims | Record<string, never> {
    if (!doc) return {};
    if (isRevokedStatus(doc.status)) return {};
    return {
        role: typeof doc.role === "string" && doc.role ? doc.role : "employee",
        orgId: typeof doc.organizationId === "string" && doc.organizationId ? doc.organizationId : null,
    };
}

/** 두 claims 목표값이 같은지 (트리거의 불필요한 setCustomUserClaims 호출 방지용) */
export function sameClaims(
    a: ManagedClaims | Record<string, never>,
    b: ManagedClaims | Record<string, never>,
): boolean {
    const ar = a as Partial<ManagedClaims>;
    const br = b as Partial<ManagedClaims>;
    return ("role" in a) === ("role" in b) && ar.role === br.role && ar.orgId === br.orgId;
}
