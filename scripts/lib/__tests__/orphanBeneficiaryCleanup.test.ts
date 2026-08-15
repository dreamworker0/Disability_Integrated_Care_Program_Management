import { describe, it, expect } from 'vitest';
import {
    countPlannedOperations,
    planOrphanCleanup,
    type OrphanHit,
    type OrphanScan,
    type OrphanSubDoc,
} from '../orphanBeneficiaryScan';
import { executionRefusalReason } from '../orphanCleanupGate';
import { BENEFICIARY_REFERENCES } from '../../../src/lib/firestore/beneficiaryReferences';

/**
 * 정리 계획은 "무엇을 지울지" 를 정하는 유일한 지점이다. Firestore 없이 여기서 못 박아 둔다 —
 * 운영 데이터를 실제로 지워 보면서 검증할 수는 없기 때문이다.
 */

const refFor = (collection: string, field: string) => {
    const found = BENEFICIARY_REFERENCES.find(r => r.collection === collection && r.field === field);
    if (!found) throw new Error(`참조 목록에 ${collection}.${field} 가 없다`);
    return found;
};

const hit = (
    collection: string,
    field: string,
    docId: string,
    beneficiaryId: string,
    data: Record<string, unknown> = {},
): OrphanHit => ({
    reference: refFor(collection, field),
    docId,
    path: `${collection}/${docId}`,
    orgId: 'org-1',
    beneficiaryId,
    data,
});

const subDoc = (parentId: string, id: string): OrphanSubDoc => ({
    subcollection: 'hourHistories',
    path: `beneficiaries/${parentId}/hourHistories/${id}`,
    parentId,
    data: { allottedHours: 40 },
});

const scanOf = (hits: OrphanHit[], leftovers: OrphanSubDoc[] = []): OrphanScan => ({
    aliveCount: 10,
    stats: [],
    hits,
    subcollectionLeftovers: leftovers,
    recoveredNames: new Map(),
    invisibleToApp: [],
});

describe('planOrphanCleanup — 보존 대상 불가침', () => {
    it('활동기록은 어떤 경우에도 삭제 목록에 오르지 않는다', () => {
        const scan = scanOf([
            hit('activityRecords', 'beneficiaryId', 'ar-1', 'ben-gone', { beneficiaryName: '김철수' }),
            hit('classMatchings', 'beneficiaryId', 'cm-1', 'ben-gone'),
        ]);

        const plan = planOrphanCleanup(scan);

        expect(plan.deletes.map(d => d.path)).toEqual(['classMatchings/cm-1']);
        expect(plan.deletes.some(d => d.collection === 'activityRecords')).toBe(false);
    });

    it('활동계획도 두 경로(beneficiaryId·clientId) 모두 보존한다', () => {
        const scan = scanOf([
            hit('activityPlans', 'beneficiaryId', 'ap-1', 'ben-gone'),
            hit('activityPlans', 'clientId', 'ap-2', 'ben-gone', { clientName: '이영희' }),
        ]);

        const plan = planOrphanCleanup(scan);
        expect(plan.deletes).toHaveLength(0);
        expect(plan.unlinks).toHaveLength(0);
    });

    it('보존 대상 참조를 가진 이용자를 blockedBeneficiaryIds 로 보고한다', () => {
        const scan = scanOf([
            hit('activityRecords', 'beneficiaryId', 'ar-1', 'ben-a'),
            hit('classMatchings', 'beneficiaryId', 'cm-1', 'ben-b'),
        ]);

        const plan = planOrphanCleanup(scan);
        expect(plan.blockedBeneficiaryIds).toEqual(['ben-a']);
    });

    it('정책이 block 인 참조는 목록 전체에서 하나도 삭제 대상이 아니다', () => {
        // 참조 목록이 커져도 이 성질이 유지되는지 — 새 block 참조를 추가했을 때 잊지 않도록.
        const everyBlockHit = BENEFICIARY_REFERENCES.filter(r => r.policy === 'block').map((r, i) =>
            hit(r.collection, r.field, `doc-${i}`, 'ben-gone'),
        );
        const plan = planOrphanCleanup(scanOf(everyBlockHit));
        expect(countPlannedOperations(plan)).toBe(0);
    });
});

describe('planOrphanCleanup — 정책별 처리', () => {
    it('cascade 는 삭제, unlink 는 참조 해제로 나뉜다', () => {
        const scan = scanOf([
            hit('classMatchings', 'beneficiaryId', 'cm-1', 'ben-gone'),
            hit('beneficiaryMonthlyActivities', 'beneficiaryId', 'bma-1', 'ben-gone'),
            hit('groups', 'beneficiaryIds', 'g-1', 'ben-gone', { beneficiaryIds: ['ben-gone', 'ben-alive'] }),
        ]);

        const plan = planOrphanCleanup(scan);

        expect(plan.deletes.map(d => d.path).sort()).toEqual([
            'beneficiaryMonthlyActivities/bma-1',
            'classMatchings/cm-1',
        ]);
        expect(plan.unlinks).toHaveLength(1);
        expect(plan.unlinks[0]).toMatchObject({ path: 'groups/g-1', field: 'beneficiaryIds' });
    });

    it('unlink 는 되돌릴 수 있도록 변경 전 배열 전체를 남긴다', () => {
        const scan = scanOf([
            hit('groups', 'beneficiaryIds', 'g-1', 'ben-gone', { beneficiaryIds: ['ben-gone', 'ben-alive'] }),
        ]);
        const plan = planOrphanCleanup(scan);
        expect(plan.unlinks[0].before).toEqual(['ben-gone', 'ben-alive']);
    });

    it('부모 없는 서브컬렉션 문서도 정리 대상이다', () => {
        const plan = planOrphanCleanup(scanOf([], [subDoc('ben-gone', 'h-1')]));
        expect(plan.subcollectionDeletes).toHaveLength(1);
        expect(plan.targetBeneficiaryIds).toEqual(['ben-gone']);
    });
});

describe('planOrphanCleanup — 대상 좁히기', () => {
    it('--skip-blocked 는 보존 대상을 가진 이용자를 통째로 제외한다', () => {
        const scan = scanOf([
            hit('activityRecords', 'beneficiaryId', 'ar-1', 'ben-a'),
            hit('classMatchings', 'beneficiaryId', 'cm-1', 'ben-a'),
            hit('classMatchings', 'beneficiaryId', 'cm-2', 'ben-b'),
        ]);

        const plan = planOrphanCleanup(scan, { skipBlocked: true });

        // ben-a 의 반별 매칭까지 손대지 않는다
        expect(plan.deletes.map(d => d.path)).toEqual(['classMatchings/cm-2']);
        expect(plan.skippedBeneficiaryIds).toEqual(['ben-a']);
        expect(plan.targetBeneficiaryIds).toEqual(['ben-b']);
    });

    it('기본값에서는 보존 대상을 가진 이용자의 배정 정보도 정리한다 (기록은 그대로)', () => {
        const scan = scanOf([
            hit('activityRecords', 'beneficiaryId', 'ar-1', 'ben-a'),
            hit('classMatchings', 'beneficiaryId', 'cm-1', 'ben-a'),
        ]);

        const plan = planOrphanCleanup(scan);
        expect(plan.deletes.map(d => d.path)).toEqual(['classMatchings/cm-1']);
        expect(plan.skippedBeneficiaryIds).toEqual([]);
    });

    it('--only 로 지정한 이용자만 정리한다', () => {
        const scan = scanOf([
            hit('classMatchings', 'beneficiaryId', 'cm-1', 'ben-a'),
            hit('classMatchings', 'beneficiaryId', 'cm-2', 'ben-b'),
        ]);

        const plan = planOrphanCleanup(scan, { onlyBeneficiaryIds: ['ben-b'] });
        expect(plan.deletes.map(d => d.path)).toEqual(['classMatchings/cm-2']);
        expect(plan.targetBeneficiaryIds).toEqual(['ben-b']);
    });

    it('--only 에 없는 ID 를 넣어도 아무것도 지우지 않는다', () => {
        const scan = scanOf([hit('classMatchings', 'beneficiaryId', 'cm-1', 'ben-a')]);
        const plan = planOrphanCleanup(scan, { onlyBeneficiaryIds: ['ben-없음'] });
        expect(countPlannedOperations(plan)).toBe(0);
    });

    it('고아가 없으면 계획도 비어 있다 (재실행 시 멱등)', () => {
        const plan = planOrphanCleanup(scanOf([]));
        expect(countPlannedOperations(plan)).toBe(0);
        expect(plan.targetBeneficiaryIds).toEqual([]);
    });
});

describe('executionRefusalReason — --execute 오타 방지', () => {
    const target = 'disability-integrated-care';

    it('드라이런은 확인값 없이 통과한다', () => {
        expect(executionRefusalReason({ execute: false, targetProjectId: target })).toBeNull();
    });

    it('--execute 만 있고 --confirm 이 없으면 거부한다', () => {
        const reason = executionRefusalReason({ execute: true, targetProjectId: target });
        expect(reason).toContain('--confirm=disability-integrated-care');
    });

    it('확인값이 다르면 거부한다', () => {
        const reason = executionRefusalReason({ execute: true, confirm: 'other-project', targetProjectId: target });
        expect(reason).toContain('입력=other-project');
    });

    it('확인값이 정확히 일치할 때만 통과한다', () => {
        expect(executionRefusalReason({ execute: true, confirm: target, targetProjectId: target })).toBeNull();
    });

    it('빈 문자열 확인값은 통과하지 않는다', () => {
        expect(executionRefusalReason({ execute: true, confirm: '', targetProjectId: target })).not.toBeNull();
    });
});
