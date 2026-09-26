import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';
import {
  assertFails,
  assertSucceeds,
  RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import { doc, setDoc, updateDoc, deleteDoc, writeBatch } from 'firebase/firestore';
import { ADMIN_A, EMP_A, ORG_A, ORG_B, authed, createTestEnv } from './setup';

let env: RulesTestEnvironment;

const OTHER_EMP = { uid: 'other-emp', claims: { role: 'employee' as const, orgId: ORG_A } };

const seedOrg = async (orgId: string, perms: Record<string, 'read' | 'write'> = {}) => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), 'organizations', orgId), {
      name: `org ${orgId}`,
      employeeMenuPermissions: perms,
    });
  });
};

const seedRecord = async (
  id: string,
  orgId: string,
  createdBy: string,
) => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), 'activityRecords', id), {
      orgId,
      createdBy,
      content: 'seed',
      date: '2026-05-21',
    });
  });
};

const seedBeneficiary = async (id: string, orgId: string) => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), 'beneficiaries', id), { orgId, name: `ben ${id}` });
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

describe('activityRecords — ownership-based update', () => {
  it('any org member can create record for an own-org beneficiary', async () => {
    await seedOrg(ORG_A);
    await seedBeneficiary('ben-a', ORG_A);
    const ctx = authed(env, EMP_A.uid, EMP_A.claims);
    await assertSucceeds(
      setDoc(doc(ctx.firestore(), 'activityRecords', 'rec-1'), {
        orgId: ORG_A,
        createdBy: EMP_A.uid,
        beneficiaryId: 'ben-a',
        content: 'first',
      }),
    );
  });

  it('employee CANNOT create record in foreign org', async () => {
    await seedOrg(ORG_B);
    const ctx = authed(env, EMP_A.uid, EMP_A.claims);
    await assertFails(
      setDoc(doc(ctx.firestore(), 'activityRecords', 'rec-x'), {
        orgId: ORG_B,
        createdBy: EMP_A.uid,
      }),
    );
  });

  it('employee CANNOT create record with a forged createdBy (another user)', async () => {
    await seedOrg(ORG_A);
    const ctx = authed(env, EMP_A.uid, EMP_A.claims);
    await assertFails(
      setDoc(doc(ctx.firestore(), 'activityRecords', 'rec-forge'), {
        orgId: ORG_A,
        createdBy: OTHER_EMP.uid, // 타인 명의로 작성권/자가수정 창 위조 시도
        content: 'forged',
      }),
    );
  });

  // 기록 대상 이용자가 같은 기관인지 — 메뉴 위임 없는 일반 직원에게 적용된다.
  it('employee CANNOT create record for a foreign-org beneficiary', async () => {
    await seedOrg(ORG_A);
    await seedBeneficiary('ben-b', ORG_B);
    const ctx = authed(env, EMP_A.uid, EMP_A.claims);
    await assertFails(
      setDoc(doc(ctx.firestore(), 'activityRecords', 'rec-x'), {
        orgId: ORG_A,
        createdBy: EMP_A.uid,
        beneficiaryId: 'ben-b',
      }),
    );
  });

  it('employee CANNOT create record for a nonexistent beneficiary or without one', async () => {
    await seedOrg(ORG_A);
    const ctx = authed(env, EMP_A.uid, EMP_A.claims);
    await assertFails(
      setDoc(doc(ctx.firestore(), 'activityRecords', 'rec-x'), {
        orgId: ORG_A,
        createdBy: EMP_A.uid,
        beneficiaryId: 'ghost',
      }),
    );
    await assertFails(
      setDoc(doc(ctx.firestore(), 'activityRecords', 'rec-y'), {
        orgId: ORG_A,
        createdBy: EMP_A.uid,
      }),
    );
  });

  it('record owner CANNOT retarget own record to a foreign-org beneficiary', async () => {
    await seedOrg(ORG_A);
    await seedBeneficiary('ben-b', ORG_B);
    await seedRecord('rec-1', ORG_A, EMP_A.uid);
    const ctx = authed(env, EMP_A.uid, EMP_A.claims);
    await assertFails(
      updateDoc(doc(ctx.firestore(), 'activityRecords', 'rec-1'), { beneficiaryId: 'ben-b' }),
    );
  });

  // 엑셀 일괄 업로드는 배치 하나에 서로 다른 이용자 기록을 수백 건 쓴다. 규칙의 문서 조회는
  // 배치당 20회로 제한되므로, 관리자·메뉴 위임 직원 경로가 이용자 확인(get)을 건너뛰지 않으면
  // 이 배치가 거부된다. 이용자 문서를 일부러 만들지 않아 get 을 했다면 실패하도록 한다.
  it('delegated employee can batch-create records for 25 distinct beneficiaries (bulk upload path)', async () => {
    await seedOrg(ORG_A, { activityRecords: 'write' });
    const db = authed(env, EMP_A.uid, EMP_A.claims).firestore();
    const batch = writeBatch(db);
    for (let i = 0; i < 25; i++) {
      batch.set(doc(db, 'activityRecords', `bulk-${i}`), {
        orgId: ORG_A,
        createdBy: EMP_A.uid,
        beneficiaryId: `ben-${i}`,
        date: '2026-05-21',
      });
    }
    await assertSucceeds(batch.commit());
  });

  it('admin can batch-create records for 25 distinct beneficiaries (bulk upload path)', async () => {
    await seedOrg(ORG_A);
    const db = authed(env, ADMIN_A.uid, ADMIN_A.claims).firestore();
    const batch = writeBatch(db);
    for (let i = 0; i < 25; i++) {
      batch.set(doc(db, 'activityRecords', `bulk-${i}`), {
        orgId: ORG_A,
        createdBy: ADMIN_A.uid,
        beneficiaryId: `ben-${i}`,
        date: '2026-05-21',
      });
    }
    await assertSucceeds(batch.commit());
  });

  it('record owner can update own record without explicit permission', async () => {
    await seedOrg(ORG_A);
    await seedRecord('rec-1', ORG_A, EMP_A.uid);
    const ctx = authed(env, EMP_A.uid, EMP_A.claims);
    await assertSucceeds(
      updateDoc(doc(ctx.firestore(), 'activityRecords', 'rec-1'), { content: 'edited' }),
    );
  });

  it('OTHER employee in same org cannot update someone else record without permission', async () => {
    await seedOrg(ORG_A, { activityRecords: 'read' });
    await seedRecord('rec-1', ORG_A, EMP_A.uid);
    const ctx = authed(env, OTHER_EMP.uid, OTHER_EMP.claims);
    await assertFails(
      updateDoc(doc(ctx.firestore(), 'activityRecords', 'rec-1'), { content: 'tamper' }),
    );
  });

  it('OTHER employee with write permission CAN update other record', async () => {
    await seedOrg(ORG_A, { activityRecords: 'write' });
    await seedRecord('rec-1', ORG_A, EMP_A.uid);
    const ctx = authed(env, OTHER_EMP.uid, OTHER_EMP.claims);
    await assertSucceeds(
      updateDoc(doc(ctx.firestore(), 'activityRecords', 'rec-1'), { content: 'edit' }),
    );
  });

  it('admin can always update any record in own org', async () => {
    await seedOrg(ORG_A);
    await seedRecord('rec-1', ORG_A, EMP_A.uid);
    const ctx = authed(env, ADMIN_A.uid, ADMIN_A.claims);
    await assertSucceeds(
      updateDoc(doc(ctx.firestore(), 'activityRecords', 'rec-1'), { content: 'admin-edit' }),
    );
  });

  it('only users with delete permission can delete records (not record owner alone)', async () => {
    await seedOrg(ORG_A, { activityRecords: 'read' });
    await seedRecord('rec-1', ORG_A, EMP_A.uid);
    const ctx = authed(env, EMP_A.uid, EMP_A.claims);
    await assertFails(deleteDoc(doc(ctx.firestore(), 'activityRecords', 'rec-1')));
  });
});
