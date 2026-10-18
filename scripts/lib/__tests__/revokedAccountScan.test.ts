import { describe, it, expect } from 'vitest';
import {
    findRevocationGaps,
    toDateOrNull,
    TOKEN_REVOCATION_TOLERANCE_MS,
    type AuthAccountSnapshot,
} from '../revokedAccountScan';

/**
 * 진단 스크립트는 운영 Firestore·Auth 를 읽으므로 직접 돌려 검증할 수 없다.
 * "무엇을 결함으로 볼지" 를 여기서 고정한다.
 */

const BLOCKED_AT = new Date('2026-09-01T00:00:00Z');

/** disableUser 가 성공한 계정의 Auth 상태 — 잠김, claims 없음, 차단 몇 초 전에 토큰 폐기 */
const revokedAuth: AuthAccountSnapshot = {
    disabled: true,
    customClaims: {},
    tokensValidAfterTime: new Date(BLOCKED_AT.getTime() - 3_000).toUTCString(),
};

describe('findRevocationGaps', () => {
    it('disableUser 가 성공한 계정은 결함이 없다', () => {
        expect(findRevocationGaps({ status: 'disabled', disabledAt: BLOCKED_AT }, revokedAuth)).toEqual([]);
    });

    it('disableUser 실패로 status 만 바뀐 퇴사자는 세 항목 모두 결함이다', () => {
        const neverRevoked: AuthAccountSnapshot = {
            disabled: false,
            customClaims: { role: 'employee', orgId: 'org-1' },
            tokensValidAfterTime: new Date('2026-01-10T00:00:00Z').toUTCString(),
        };
        expect(findRevocationGaps({ status: 'resigned', resignedAt: BLOCKED_AT }, neverRevoked))
            .toEqual(['auth-enabled', 'claims-remain', 'tokens-not-revoked']);
    });

    it('claims 는 트리거가 지웠어도 Auth 계정이 열려 있으면 결함이다', () => {
        expect(findRevocationGaps(
            { status: 'resigned', resignedAt: BLOCKED_AT },
            { ...revokedAuth, disabled: false },
        )).toEqual(['auth-enabled']);
    });

    it('orgId 만 남아 있어도 claims 잔존으로 본다', () => {
        expect(findRevocationGaps(
            { status: 'disabled', disabledAt: BLOCKED_AT },
            { ...revokedAuth, customClaims: { orgId: 'org-1' } },
        )).toEqual(['claims-remain']);
    });

    it('휴직·재직 중은 차단 상태가 아니므로 판정하지 않는다', () => {
        const openAuth: AuthAccountSnapshot = { disabled: false, customClaims: { role: 'employee', orgId: 'org-1' } };
        expect(findRevocationGaps({ status: 'on_leave' }, openAuth)).toEqual([]);
        expect(findRevocationGaps({ status: 'active' }, openAuth)).toEqual([]);
    });

    it('Auth 계정이 없는 문서-only 사용자는 회수할 대상이 없다', () => {
        expect(findRevocationGaps({ status: 'resigned', resignedAt: BLOCKED_AT }, null)).toEqual([]);
    });

    describe('토큰 폐기 판정', () => {
        const authWithValidAfter = (d: Date): AuthAccountSnapshot => ({ ...revokedAuth, tokensValidAfterTime: d.toUTCString() });

        it('disabledAt 보다 여유 시간 안쪽으로 이르면 폐기된 것으로 본다', () => {
            const within = new Date(BLOCKED_AT.getTime() - TOKEN_REVOCATION_TOLERANCE_MS + 60_000);
            expect(findRevocationGaps({ status: 'disabled', disabledAt: BLOCKED_AT }, authWithValidAfter(within))).toEqual([]);
        });

        it('여유 시간보다 이르면 폐기 흔적이 없는 것으로 본다', () => {
            const before = new Date(BLOCKED_AT.getTime() - TOKEN_REVOCATION_TOLERANCE_MS - 60_000);
            expect(findRevocationGaps({ status: 'disabled', disabledAt: BLOCKED_AT }, authWithValidAfter(before)))
                .toEqual(['tokens-not-revoked']);
        });

        it('편집 폼 재저장으로 resignedAt 이 늦어져도 disabledAt 을 기준으로 삼는다', () => {
            const resavedLater = new Date('2026-10-01T00:00:00Z');
            expect(findRevocationGaps(
                { status: 'resigned', disabledAt: BLOCKED_AT, resignedAt: resavedLater },
                revokedAuth,
            )).toEqual([]);
        });

        it('기준 시점(disabledAt·resignedAt)이 없으면 판정하지 않는다', () => {
            const ancient = new Date('2020-01-01T00:00:00Z');
            expect(findRevocationGaps({ status: 'disabled' }, authWithValidAfter(ancient))).toEqual([]);
        });
    });
});

describe('toDateOrNull', () => {
    it('Firestore Timestamp 처럼 toDate 를 가진 값을 Date 로 바꾼다', () => {
        expect(toDateOrNull({ toDate: () => BLOCKED_AT })).toEqual(BLOCKED_AT);
    });

    it('Date 는 그대로, 해석할 수 없는 값은 null', () => {
        expect(toDateOrNull(BLOCKED_AT)).toBe(BLOCKED_AT);
        expect(toDateOrNull(null)).toBeNull();
        expect(toDateOrNull('2026-09-01')).toBeNull();
        expect(toDateOrNull(new Date('invalid'))).toBeNull();
        expect(toDateOrNull({ toDate: 'nope' })).toBeNull();
    });
});
