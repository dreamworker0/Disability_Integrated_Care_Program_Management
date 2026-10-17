import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';
import {
  assertFails,
  assertSucceeds,
  RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import { doc, setDoc, updateDoc, deleteDoc, writeBatch, serverTimestamp } from 'firebase/firestore';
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
  extra: Record<string, unknown> = {},
) => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), 'activityRecords', id), {
      orgId,
      createdBy,
      // 작성자 수정 창(14일)의 기준값 — 없으면 창이 닫힌다(fail-closed)
      createdAt: new Date(),
      content: 'seed',
      date: '2026-05-21',
      ...extra,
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
        createdAt: serverTimestamp(),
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
        createdAt: serverTimestamp(),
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
        createdAt: serverTimestamp(),
        beneficiaryId: 'ghost',
      }),
    );
    await assertFails(
      setDoc(doc(ctx.firestore(), 'activityRecords', 'rec-y'), {
        orgId: ORG_A,
        createdBy: EMP_A.uid,
        createdAt: serverTimestamp(),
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

// 직원(메뉴 쓰기 권한 없음)이 관리자 검토를 건너뛰고 확정 실적을 만들거나, 14일 수정 창을
// 위조하지 못하는지. 월간 활동 기록지는 status === 'completed' 만 실적으로 센다.
describe('activityRecords — 작성자 경로의 상태값·작성시각 제한', () => {
  const create = (actor: typeof EMP_A | typeof ADMIN_A, data: Record<string, unknown>) =>
    setDoc(doc(authed(env, actor.uid, actor.claims).firestore(), 'activityRecords', 'rec-new'), {
      orgId: ORG_A,
      createdBy: actor.uid,
      createdAt: serverTimestamp(),
      beneficiaryId: 'ben-a',
      content: 'new',
      ...data,
    });

  beforeEach(async () => {
    await seedBeneficiary('ben-a', ORG_A);
  });

  it.each(['pending_review', 'absent'])('직원은 status=%s 로 만들 수 있다', async (status) => {
    await seedOrg(ORG_A);
    await assertSucceeds(create(EMP_A, { status }));
  });

  it('직원은 status 없이 만들 수 있다', async () => {
    await seedOrg(ORG_A);
    await assertSucceeds(create(EMP_A, {}));
  });

  it('직원이 completed 로 바로 만들 수 없다 (관리자 검토 우회)', async () => {
    await seedOrg(ORG_A);
    await assertFails(create(EMP_A, { status: 'completed' }));
  });

  it('직원이 hidden 으로 만들 수 없다', async () => {
    await seedOrg(ORG_A);
    await assertFails(create(EMP_A, { status: 'hidden' }));
  });

  it('직원이 createdAt 을 미래 시각으로 넣을 수 없다 (수정 창 영구화)', async () => {
    await seedOrg(ORG_A);
    await assertFails(create(EMP_A, { status: 'pending_review', createdAt: new Date('2099-01-01') }));
  });

  it('직원이 createdAt 을 빼고 만들 수 없다', async () => {
    await seedOrg(ORG_A);
    const ctx = authed(env, EMP_A.uid, EMP_A.claims);
    await assertFails(
      setDoc(doc(ctx.firestore(), 'activityRecords', 'rec-new'), {
        orgId: ORG_A,
        createdBy: EMP_A.uid,
        beneficiaryId: 'ben-a',
        status: 'pending_review',
      }),
    );
  });

  it('activityRecords 읽기만 위임받은 직원도 completed 로 만들 수 없다', async () => {
    await seedOrg(ORG_A, { activityRecords: 'read' });
    await assertFails(create(EMP_A, { status: 'completed' }));
  });

  it('관리자는 completed 로 만들 수 있다', async () => {
    await seedOrg(ORG_A);
    await assertSucceeds(create(ADMIN_A, { status: 'completed' }));
  });

  it.each(['activityRecords', 'monthlyActivityReport'])(
    '%s 쓰기를 위임받은 직원은 completed 로 만들 수 있다',
    async (menuKey) => {
      await seedOrg(ORG_A, { [menuKey]: 'write' });
      await assertSucceeds(create(EMP_A, { status: 'completed' }));
    },
  );

  it('작성자가 자기 기록을 completed 로 올릴 수 없다', async () => {
    await seedOrg(ORG_A);
    await seedRecord('rec-1', ORG_A, EMP_A.uid, { status: 'pending_review' });
    const ctx = authed(env, EMP_A.uid, EMP_A.claims);
    await assertFails(
      updateDoc(doc(ctx.firestore(), 'activityRecords', 'rec-1'), { status: 'completed' }),
    );
  });

  it('작성자가 자기 기록을 hidden 으로 바꿀 수 없다', async () => {
    await seedOrg(ORG_A);
    await seedRecord('rec-1', ORG_A, EMP_A.uid, { status: 'pending_review' });
    const ctx = authed(env, EMP_A.uid, EMP_A.claims);
    await assertFails(
      updateDoc(doc(ctx.firestore(), 'activityRecords', 'rec-1'), { status: 'hidden' }),
    );
  });

  it('관리자가 확인한(completed) 기록을 작성자가 completed 그대로 고칠 수 없다', async () => {
    await seedOrg(ORG_A);
    await seedRecord('rec-1', ORG_A, EMP_A.uid, { status: 'completed' });
    const ctx = authed(env, EMP_A.uid, EMP_A.claims);
    await assertFails(
      updateDoc(doc(ctx.firestore(), 'activityRecords', 'rec-1'), { content: 'tamper' }),
    );
  });

  // 직원 홈(TodayDashboard)이 편집 때 보내는 형태 그대로.
  it.each(['pending_review', 'absent'])(
    '확인된 기록을 작성자가 고치며 %s 로 되돌리는 것은 허용 (재검토)',
    async (status) => {
      await seedOrg(ORG_A);
      await seedRecord('rec-1', ORG_A, EMP_A.uid, { status: 'completed' });
      const ctx = authed(env, EMP_A.uid, EMP_A.claims);
      await assertSucceeds(
        updateDoc(doc(ctx.firestore(), 'activityRecords', 'rec-1'), { content: 'fix', status }),
      );
    },
  );

  it('작성자는 createdAt 을 바꿔 수정 창을 늘릴 수 없다', async () => {
    await seedOrg(ORG_A);
    await seedRecord('rec-1', ORG_A, EMP_A.uid, { status: 'pending_review' });
    const ctx = authed(env, EMP_A.uid, EMP_A.claims);
    await assertFails(
      updateDoc(doc(ctx.firestore(), 'activityRecords', 'rec-1'), { createdAt: serverTimestamp() }),
    );
  });

  it('createdAt 이 없는 기록은 작성자 수정 창이 열리지 않는다 (fail-closed)', async () => {
    await seedOrg(ORG_A);
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), 'activityRecords', 'rec-legacy'), {
        orgId: ORG_A,
        createdBy: EMP_A.uid,
        content: 'legacy',
      });
    });
    const ctx = authed(env, EMP_A.uid, EMP_A.claims);
    await assertFails(
      updateDoc(doc(ctx.firestore(), 'activityRecords', 'rec-legacy'), { content: 'edit' }),
    );
  });

  it('createdAt 이 타임스탬프가 아닌 기록도 작성자 수정 창이 열리지 않는다', async () => {
    await seedOrg(ORG_A);
    await seedRecord('rec-1', ORG_A, EMP_A.uid, { createdAt: '2099-01-01' });
    const ctx = authed(env, EMP_A.uid, EMP_A.claims);
    await assertFails(
      updateDoc(doc(ctx.firestore(), 'activityRecords', 'rec-1'), { content: 'edit' }),
    );
  });

  it('14일이 지난 기록은 작성자가 고칠 수 없다', async () => {
    await seedOrg(ORG_A);
    await seedRecord('rec-1', ORG_A, EMP_A.uid, {
      createdAt: new Date(Date.now() - 15 * 24 * 60 * 60 * 1000),
    });
    const ctx = authed(env, EMP_A.uid, EMP_A.claims);
    await assertFails(
      updateDoc(doc(ctx.firestore(), 'activityRecords', 'rec-1'), { content: 'late' }),
    );
  });

  it('관리자는 createdAt 이 없는 기록도 고칠 수 있다', async () => {
    await seedOrg(ORG_A);
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), 'activityRecords', 'rec-legacy'), {
        orgId: ORG_A,
        createdBy: EMP_A.uid,
        content: 'legacy',
      });
    });
    const ctx = authed(env, ADMIN_A.uid, ADMIN_A.claims);
    await assertSucceeds(
      updateDoc(doc(ctx.firestore(), 'activityRecords', 'rec-legacy'), { content: 'admin-edit' }),
    );
  });

  it('관리자는 확인(confirm) — pending_review → completed 가 가능하다', async () => {
    await seedOrg(ORG_A);
    await seedRecord('rec-1', ORG_A, EMP_A.uid, { status: 'pending_review' });
    const ctx = authed(env, ADMIN_A.uid, ADMIN_A.claims);
    await assertSucceeds(
      updateDoc(doc(ctx.firestore(), 'activityRecords', 'rec-1'), { status: 'completed' }),
    );
  });
});
