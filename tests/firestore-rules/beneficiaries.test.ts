import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';
import {
  assertFails,
  assertSucceeds,
  RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import {
  collection, doc, getDoc, getDocs, query, setDoc, updateDoc, deleteDoc, where, writeBatch,
} from 'firebase/firestore';
import {
  ADMIN_A,
  ADMIN_B,
  EMP_A,
  ORG_A,
  ORG_B,
  SUPER,
  authed,
  createTestEnv,
} from './setup';

let env: RulesTestEnvironment;

const seedBeneficiary = async (orgId: string, id: string) => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), 'beneficiaries', id), {
      orgId,
      name: 'seed',
      createdAt: new Date(),
    });
    // organizations doc with employeeMenuPermissions (canWriteMenu 의존)
    await setDoc(doc(ctx.firestore(), 'organizations', orgId), {
      name: `org ${orgId}`,
      status: 'active',
      employeeMenuPermissions: {
        beneficiaries: 'write',
      },
    });
  });
};

beforeAll(async () => {
  env = await createTestEnv();
});

afterAll(async () => {
  await env?.cleanup();
});

beforeEach(async () => {
  await env.clearFirestore();
});

describe('beneficiaries — cross-org isolation', () => {
  it('admin of org A can read own org beneficiary', async () => {
    await seedBeneficiary(ORG_A, 'ben-1');
    const ctx = authed(env, ADMIN_A.uid, ADMIN_A.claims);
    await assertSucceeds(getDoc(doc(ctx.firestore(), 'beneficiaries', 'ben-1')));
  });

  it('admin of org B cannot read org A beneficiary', async () => {
    await seedBeneficiary(ORG_A, 'ben-1');
    const ctx = authed(env, ADMIN_B.uid, ADMIN_B.claims);
    await assertFails(getDoc(doc(ctx.firestore(), 'beneficiaries', 'ben-1')));
  });

  it('superAdmin can read any org beneficiary', async () => {
    await seedBeneficiary(ORG_A, 'ben-1');
    const ctx = authed(env, SUPER.uid, SUPER.claims);
    await assertSucceeds(getDoc(doc(ctx.firestore(), 'beneficiaries', 'ben-1')));
  });

  it('anonymous user cannot read beneficiaries', async () => {
    await seedBeneficiary(ORG_A, 'ben-1');
    const ctx = env.unauthenticatedContext();
    await assertFails(getDoc(doc(ctx.firestore(), 'beneficiaries', 'ben-1')));
  });
});

describe('beneficiaries — write authorization', () => {
  it('admin can create beneficiary in own org', async () => {
    await seedBeneficiary(ORG_A, 'preexisting');
    const ctx = authed(env, ADMIN_A.uid, ADMIN_A.claims);
    await assertSucceeds(
      setDoc(doc(ctx.firestore(), 'beneficiaries', 'new-ben'), {
        orgId: ORG_A,
        name: 'new',
      }),
    );
  });

  it('admin cannot create beneficiary in foreign org', async () => {
    await seedBeneficiary(ORG_B, 'preexisting');
    const ctx = authed(env, ADMIN_A.uid, ADMIN_A.claims);
    await assertFails(
      setDoc(doc(ctx.firestore(), 'beneficiaries', 'cross-ben'), {
        orgId: ORG_B,
        name: 'attack',
      }),
    );
  });

  it('employee with write permission can update beneficiary', async () => {
    await seedBeneficiary(ORG_A, 'ben-1');
    const ctx = authed(env, EMP_A.uid, EMP_A.claims);
    await assertSucceeds(
      updateDoc(doc(ctx.firestore(), 'beneficiaries', 'ben-1'), { name: 'changed' }),
    );
  });

  it('employee without permission cannot update beneficiary', async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), 'beneficiaries', 'ben-1'), {
        orgId: ORG_A,
        name: 'seed',
      });
      await setDoc(doc(ctx.firestore(), 'organizations', ORG_A), {
        name: 'org A',
        employeeMenuPermissions: { beneficiaries: 'read' },
      });
    });
    const ctx = authed(env, EMP_A.uid, EMP_A.claims);
    await assertFails(
      updateDoc(doc(ctx.firestore(), 'beneficiaries', 'ben-1'), { name: 'changed' }),
    );
  });

  it('admin cannot delete beneficiary of foreign org', async () => {
    await seedBeneficiary(ORG_A, 'ben-1');
    const ctx = authed(env, ADMIN_B.uid, ADMIN_B.claims);
    await assertFails(deleteDoc(doc(ctx.firestore(), 'beneficiaries', 'ben-1')));
  });
});

describe('beneficiaries/hourHistories — 서브컬렉션 목록 조회(list)', () => {
  const seedHistories = async (orgId: string, benId: string) => {
    await seedBeneficiary(orgId, benId);
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), 'beneficiaries', benId, 'hourHistories', '2026-01'), {
        orgId,
        appliedYearMonth: '2026-01',
        hours: 10,
      });
      await setDoc(doc(ctx.firestore(), 'beneficiaries', benId, 'hourHistories', '2026-02'), {
        orgId,
        appliedYearMonth: '2026-02',
        hours: 12,
      });
    });
  };

  // deleteBeneficiary() 가 실제로 쓰는 쿼리. list 평가에서 resource 는 빈 객체라
  // where('orgId','==',...) 없이는 `isOrgMember(resource.data.orgId)` 규칙이 통째로
  // 거부된다 — 필터가 빠지면 기관 관리자의 이용자 삭제가 전부 실패한다.
  it('admin can list own-org hourHistories when the query filters by orgId', async () => {
    await seedHistories(ORG_A, 'ben-1');
    const ctx = authed(env, ADMIN_A.uid, ADMIN_A.claims);
    await assertSucceeds(
      getDocs(query(
        collection(ctx.firestore(), 'beneficiaries', 'ben-1', 'hourHistories'),
        where('orgId', '==', ORG_A),
      )),
    );
  });

  it('unfiltered hourHistories list is rejected (regression: deleteBeneficiary)', async () => {
    await seedHistories(ORG_A, 'ben-1');
    const ctx = authed(env, ADMIN_A.uid, ADMIN_A.claims);
    await assertFails(
      getDocs(collection(ctx.firestore(), 'beneficiaries', 'ben-1', 'hourHistories')),
    );
  });

  it('admin of another org cannot list hourHistories even with a filter', async () => {
    await seedHistories(ORG_A, 'ben-1');
    const ctx = authed(env, ADMIN_B.uid, ADMIN_B.claims);
    await assertFails(
      getDocs(query(
        collection(ctx.firestore(), 'beneficiaries', 'ben-1', 'hourHistories'),
        where('orgId', '==', ORG_A),
      )),
    );
  });

  it('admin can delete hourHistories together with the parent (deleteBeneficiary path)', async () => {
    await seedHistories(ORG_A, 'ben-1');
    const db = authed(env, ADMIN_A.uid, ADMIN_A.claims).firestore();
    await assertSucceeds((async () => {
      const snap = await getDocs(query(
        collection(db, 'beneficiaries', 'ben-1', 'hourHistories'),
        where('orgId', '==', ORG_A),
      ));
      const batch = writeBatch(db);
      snap.docs.forEach(d => batch.delete(d.ref));
      batch.delete(doc(db, 'beneficiaries', 'ben-1'));
      await batch.commit();
    })());
  });
});
