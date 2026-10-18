/**
 * 재직 상태는 차단(disabled·resigned)인데 Auth 쪽 회수가 빠진 계정을 판정한다.
 *
 * 2026-10-18 이전 관리자 편집 폼은 disableUser 실패를 삼키고 status 만 기록했다. 그때 남은 계정은
 * 문서상 '퇴사'인데 Auth 계정이 열려 있거나, claims·refresh token 이 살아 있을 수 있다.
 * 진단 스크립트(diagnose-revoked-accounts.ts)는 Firestore·Auth 를 읽어 여기로 넘기기만 한다 —
 * 운영 데이터로 판정을 검증할 수 없으니 판정만 따로 테스트한다.
 */
import { isRevokedStatus } from '../../functions/src/utils/customClaims';

/**
 * disableUser 는 refresh token 을 폐기한 **뒤에** disabledAt 을 기록하므로, 성공한 계정도
 * tokensValidAfterTime 이 disabledAt 보다 몇 초 이르다. 그 차이를 실패로 보지 않기 위한 여유.
 */
export const TOKEN_REVOCATION_TOLERANCE_MS = 10 * 60 * 1000;

export type RevocationGap =
    /** Auth 계정이 disable 되지 않아 로그인할 수 있다 */
    | 'auth-enabled'
    /** role/orgId claims 가 남아 rules 를 통과한다 (#80 이전에 퇴사 처리된 문서는 다음 쓰기 전까지 남는다) */
    | 'claims-remain'
    /** 차단 시점 이후로 refresh token 이 폐기된 흔적이 없다 (추정) */
    | 'tokens-not-revoked';

/** 조치가 필요한 결함. 나머지는 참고 수준이다. */
export const ACTIONABLE_GAPS: ReadonlySet<RevocationGap> = new Set(['auth-enabled', 'claims-remain']);

export interface RevokedUserDoc {
    status?: unknown;
    disabledAt?: Date | null;
    resignedAt?: Date | null;
}

export interface AuthAccountSnapshot {
    disabled: boolean;
    customClaims?: Record<string, unknown> | null;
    /** UserRecord.tokensValidAfterTime (UTC 문자열) */
    tokensValidAfterTime?: string | null;
}

/** Firestore Timestamp·Date·그 외 값을 Date 로 바꾼다. 해석할 수 없으면 null. */
export function toDateOrNull(value: unknown): Date | null {
    if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
    if (typeof value === 'object' && value !== null && 'toDate' in value) {
        const toDate = (value as { toDate: unknown }).toDate;
        if (typeof toDate === 'function') {
            const d: unknown = toDate.call(value);
            return d instanceof Date && !Number.isNaN(d.getTime()) ? d : null;
        }
    }
    return null;
}

/**
 * 차단 상태 문서와 그 Auth 계정을 비교해 빠진 회수 항목을 돌려준다.
 * 차단 상태가 아니거나 Auth 계정이 없으면(문서만 있는 사용자) 빈 배열이다.
 */
export function findRevocationGaps(
    doc: RevokedUserDoc,
    auth: AuthAccountSnapshot | null,
): RevocationGap[] {
    if (!isRevokedStatus(doc.status) || !auth) return [];

    const gaps: RevocationGap[] = [];
    if (!auth.disabled) gaps.push('auth-enabled');

    const claims = auth.customClaims ?? {};
    if (claims.role !== undefined || claims.orgId !== undefined) gaps.push('claims-remain');

    // disabledAt 은 disableUser 가 토큰 폐기에 성공한 뒤에만 쓴다(reactivateUser 가 null 로 지운다).
    // resignedAt 은 편집 폼이 저장할 때마다 다시 쓰므로 실제 폐기 시점보다 늦을 수 있다 —
    // 그래서 disabledAt 을 우선한다. 둘 다 없으면 기준 시점이 없어 판정하지 않는다.
    const blockedAt = doc.disabledAt ?? doc.resignedAt ?? null;
    const validAfter = auth.tokensValidAfterTime ? new Date(auth.tokensValidAfterTime) : null;
    if (blockedAt && validAfter && !Number.isNaN(validAfter.getTime())
        && validAfter.getTime() < blockedAt.getTime() - TOKEN_REVOCATION_TOLERANCE_MS) {
        gaps.push('tokens-not-revoked');
    }

    return gaps;
}
