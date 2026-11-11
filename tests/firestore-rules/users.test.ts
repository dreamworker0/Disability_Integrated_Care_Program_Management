import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';
import {
  assertFails,
  assertSucceeds,
  RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import { doc, setDoc, updateDoc } from 'firebase/firestore';
import { ADMIN_A, EMP_A, ORG_A, ORG_B, SUPER, authed, createTestEnv } from './setup';

let env: RulesTestEnvironment;

beforeAll(async () => {
  env = await createTestEnv();
});

afterAll(async () => {
  await env?.cleanup();
});

beforeEach(async () => {
  await env.clearFirestore();
});

const seedUser = async (uid: string, data: Record<string, unknown>) => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), 'users', uid), data);
  });
};

describe('users — role/orgId immutability for self-edit', () => {
  it('user can update their own non-privileged fields', async () => {
    await seedUser(EMP_A.uid, { email: 'e@x.com', role: 'employee', organizationId: ORG_A });
    const ctx = authed(env, EMP_A.uid, EMP_A.claims);
    await assertSucceeds(
      updateDoc(doc(ctx.firestore(), 'users', EMP_A.uid), { displayName: 'new' }),
    );
  });

  it('user CANNOT escalate their own role', async () => {
    await seedUser(EMP_A.uid, { email: 'e@x.com', role: 'employee', organizationId: ORG_A });
    const ctx = authed(env, EMP_A.uid, EMP_A.claims);
    await assertFails(
      updateDoc(doc(ctx.firestore(), 'users', EMP_A.uid), { role: 'admin' }),
    );
  });

  it('user CANNOT switch their organizationId to another org', async () => {
    await seedUser(EMP_A.uid, { email: 'e@x.com', role: 'employee', organizationId: ORG_A });
    const ctx = authed(env, EMP_A.uid, EMP_A.claims);
    await assertFails(
      updateDoc(doc(ctx.firestore(), 'users', EMP_A.uid), { organizationId: 'org-foreign' }),
    );
  });

  it('user CAN leave their org (set organizationId to null and role to employee)', async () => {
    await seedUser(EMP_A.uid, { email: 'e@x.com', role: 'employee', organizationId: ORG_A });
    const ctx = authed(env, EMP_A.uid, EMP_A.claims);
    await assertSucceeds(
      updateDoc(doc(ctx.firestore(), 'users', EMP_A.uid), {
        organizationId: null,
        role: 'employee',
      }),
    );
  });

  // 차단 상태를 스스로 되돌리는 경로 차단. setCustomClaims 트리거가 status 로 claims 를 정하므로
  // 이 값이 곧 권한이다 — 퇴사·비활성 사용자가 'active' 로 되돌리면 claims 가 다시 부여된다.
  it.each(['disabled', 'resigned'])(
    'user CANNOT reactivate themselves (status %s → active while in org)',
    async (status) => {
      await seedUser(EMP_A.uid, {
        email: 'e@x.com', role: 'employee', organizationId: ORG_A, status,
      });
      const ctx = authed(env, EMP_A.uid, EMP_A.claims);
      await assertFails(
        updateDoc(doc(ctx.firestore(), 'users', EMP_A.uid), { status: 'active' }),
      );
    },
  );

  it('active user CANNOT change their own status (예: 휴직 자가 지정)', async () => {
    await seedUser(EMP_A.uid, {
      email: 'e@x.com', role: 'employee', organizationId: ORG_A, status: 'active',
    });
    const ctx = authed(env, EMP_A.uid, EMP_A.claims);
    await assertFails(
      updateDoc(doc(ctx.firestore(), 'users', EMP_A.uid), { status: 'on_leave' }),
    );
  });

  it.each([
    ['disabledAt', null],
    ['resignedAt', null],
    ['onLeaveAt', null],
    ['leaveReason', ''],
  ])('user CANNOT rewrite their own lifecycle field %s', async (field, value) => {
    await seedUser(EMP_A.uid, {
      email: 'e@x.com', role: 'employee', organizationId: ORG_A, status: 'resigned',
      disabledAt: new Date(), resignedAt: new Date(), onLeaveAt: new Date(), leaveReason: '병가',
    });
    const ctx = authed(env, EMP_A.uid, EMP_A.claims);
    await assertFails(
      updateDoc(doc(ctx.firestore(), 'users', EMP_A.uid), { [field]: value }),
    );
  });

  it('blocked user can still update non-status fields (예: 테마)', async () => {
    await seedUser(EMP_A.uid, {
      email: 'e@x.com', role: 'employee', organizationId: ORG_A, status: 'resigned',
    });
    const ctx = authed(env, EMP_A.uid, EMP_A.claims);
    await assertSucceeds(
      updateDoc(doc(ctx.firestore(), 'users', EMP_A.uid), { theme: 'dark' }),
    );
  });

  // 차단 화면의 '다른 기관으로 가입' — 소속을 끊으면서 상태를 초기화하는 정상 경로다.
  it('user CAN reset status while leaving the org (BlockedScreen transfer flow)', async () => {
    await seedUser(EMP_A.uid, {
      email: 'e@x.com', role: 'employee', organizationId: ORG_A, status: 'disabled',
    });
    const ctx = authed(env, EMP_A.uid, EMP_A.claims);
    await assertSucceeds(
      updateDoc(doc(ctx.firestore(), 'users', EMP_A.uid), {
        status: 'active',
        organizationId: null,
        role: 'employee',
        disabledAt: null,
      }),
    );
  });

  it('orgAdmin CAN still change a member status (관리자 화면 경로)', async () => {
    await seedUser(EMP_A.uid, {
      email: 'e@x.com', role: 'employee', organizationId: ORG_A, status: 'active',
    });
    const ctx = authed(env, ADMIN_A.uid, ADMIN_A.claims);
    await assertSucceeds(
      updateDoc(doc(ctx.firestore(), 'users', EMP_A.uid), {
        status: 'on_leave',
        leaveReason: '육아휴직',
      }),
    );
  });

  it('orgAdmin can update user within their org', async () => {
    await seedUser(EMP_A.uid, { email: 'e@x.com', role: 'employee', organizationId: ORG_A });
    const ctx = authed(env, ADMIN_A.uid, ADMIN_A.claims);
    await assertSucceeds(
      updateDoc(doc(ctx.firestore(), 'users', EMP_A.uid), { role: 'admin' }),
    );
  });

  it('orgAdmin CANNOT escalate a member to superAdmin', async () => {
    await seedUser(EMP_A.uid, { email: 'e@x.com', role: 'employee', organizationId: ORG_A });
    const ctx = authed(env, ADMIN_A.uid, ADMIN_A.claims);
    await assertFails(
      updateDoc(doc(ctx.firestore(), 'users', EMP_A.uid), { role: 'superAdmin' }),
    );
  });

  it('orgAdmin CANNOT move a member into another org', async () => {
    await seedUser(EMP_A.uid, { email: 'e@x.com', role: 'employee', organizationId: ORG_A });
    const ctx = authed(env, ADMIN_A.uid, ADMIN_A.claims);
    await assertFails(
      updateDoc(doc(ctx.firestore(), 'users', EMP_A.uid), { organizationId: ORG_B }),
    );
  });

  it('orgAdmin can toggle a member between admin and employee', async () => {
    await seedUser(EMP_A.uid, { email: 'e@x.com', role: 'employee', organizationId: ORG_A });
    const ctx = authed(env, ADMIN_A.uid, ADMIN_A.claims);
    await assertSucceeds(
      updateDoc(doc(ctx.firestore(), 'users', EMP_A.uid), { role: 'admin' }),
    );
  });

  // 기관 admin ↔ 같은 기관 superAdmin. addSuperAdmin(src/lib/firestore/superAdmin.ts)이 기존
  // 기관 멤버를 **제자리 승격**하므로 superAdmin 문서에도 organizationId 가 남아 있고, admin
  // 분기의 isOrgAdmin(resource.data.organizationId) 가 그대로 성립한다. role 화이트리스트는
  // 'employee'/'admin' 을 허용하므로 **강등**을 막지 못했고, 그 밖의 필드도 admin 이 고칠 수 있었다.
  describe('orgAdmin vs same-org superAdmin (privilege escalation)', () => {
    const seedSuperAdminInOrgA = () =>
      seedUser(SUPER.uid, {
        email: 's@x.com', role: 'superAdmin', organizationId: ORG_A, status: 'active',
      });

    it('orgAdmin CANNOT demote a same-org superAdmin to employee', async () => {
      await seedSuperAdminInOrgA();
      const ctx = authed(env, ADMIN_A.uid, ADMIN_A.claims);
      await assertFails(
        updateDoc(doc(ctx.firestore(), 'users', SUPER.uid), { role: 'employee' }),
      );
    });

    it('orgAdmin CANNOT demote a same-org superAdmin to admin', async () => {
      await seedSuperAdminInOrgA();
      const ctx = authed(env, ADMIN_A.uid, ADMIN_A.claims);
      await assertFails(
        updateDoc(doc(ctx.firestore(), 'users', SUPER.uid), { role: 'admin' }),
      );
    });

    it('orgAdmin CANNOT disable a same-org superAdmin', async () => {
      await seedSuperAdminInOrgA();
      const ctx = authed(env, ADMIN_A.uid, ADMIN_A.claims);
      await assertFails(
        updateDoc(doc(ctx.firestore(), 'users', SUPER.uid), { status: 'disabled' }),
      );
    });

    it('orgAdmin CANNOT edit any field of a same-org superAdmin', async () => {
      await seedSuperAdminInOrgA();
      const ctx = authed(env, ADMIN_A.uid, ADMIN_A.claims);
      await assertFails(
        updateDoc(doc(ctx.firestore(), 'users', SUPER.uid), { name: '바뀐이름' }),
      );
    });

    it('orgAdmin CAN still edit a same-org employee (normal path intact)', async () => {
      await seedUser(EMP_A.uid, { email: 'e@x.com', role: 'employee', organizationId: ORG_A });
      const ctx = authed(env, ADMIN_A.uid, ADMIN_A.claims);
      await assertSucceeds(
        updateDoc(doc(ctx.firestore(), 'users', EMP_A.uid), { status: 'on_leave' }),
      );
    });

    it('superAdmin CAN still edit their own document (platform path intact)', async () => {
      await seedSuperAdminInOrgA();
      const ctx = authed(env, SUPER.uid, SUPER.claims);
      await assertSucceeds(
        updateDoc(doc(ctx.firestore(), 'users', SUPER.uid), { name: '본인수정' }),
      );
    });
  });

  it('superAdmin can delete user', async () => {
    await seedUser(EMP_A.uid, { email: 'e@x.com', role: 'employee', organizationId: ORG_A });
    const ctx = authed(env, SUPER.uid, SUPER.claims);
    await assertSucceeds(
      updateDoc(doc(ctx.firestore(), 'users', EMP_A.uid), { role: 'admin' }),
    );
  });

  it('create with role/organizationId in payload is rejected (must be assigned by admin)', async () => {
    const ctx = authed(env, 'fresh-uid', {});
    await assertFails(
      setDoc(doc(ctx.firestore(), 'users', 'fresh-uid'), {
        email: 'new@x.com',
        role: 'admin',
        organizationId: ORG_A,
      }),
    );
  });
});

// 2026-11 감사 P0-1 — users.email 스쿼팅으로 superAdmin 승격·사전등록 매칭을 가로채는 경로 차단.
describe('users — email 은 로그인 이메일과 같고 본인·admin 이 바꿀 수 없다', () => {
  const withEmail = (uid: string, email: string) =>
    env.authenticatedContext(uid, { email, role: null, orgId: null } as Record<string, unknown>);

  it('본인이 자기 email 을 다른 사람 이메일로 바꿀 수 없다', async () => {
    await seedUser(EMP_A.uid, { email: 'e@x.com', role: 'employee', organizationId: ORG_A });
    const ctx = authed(env, EMP_A.uid, EMP_A.claims);
    await assertFails(
      updateDoc(doc(ctx.firestore(), 'users', EMP_A.uid), { email: 'victim@x.com' }),
    );
  });

  it('기관 나가기 경로에 email 변경을 끼워 넣을 수 없다', async () => {
    await seedUser(EMP_A.uid, { email: 'e@x.com', role: 'employee', organizationId: ORG_A });
    const ctx = authed(env, EMP_A.uid, EMP_A.claims);
    await assertFails(
      updateDoc(doc(ctx.firestore(), 'users', EMP_A.uid), {
        organizationId: null, role: 'employee', email: 'victim@x.com',
      }),
    );
  });

  it('기관 admin 도 멤버의 email 을 바꿀 수 없다', async () => {
    await seedUser(EMP_A.uid, { email: 'e@x.com', role: 'employee', organizationId: ORG_A });
    const ctx = authed(env, ADMIN_A.uid, ADMIN_A.claims);
    await assertFails(
      updateDoc(doc(ctx.firestore(), 'users', EMP_A.uid), { email: 'victim@x.com' }),
    );
  });

  it('superAdmin 은 email 을 고칠 수 있다(운영 정정 경로)', async () => {
    await seedUser(EMP_A.uid, { email: 'e@x.com', role: 'employee', organizationId: ORG_A });
    const ctx = authed(env, SUPER.uid, SUPER.claims);
    await assertSucceeds(
      updateDoc(doc(ctx.firestore(), 'users', EMP_A.uid), { email: 'fixed@x.com' }),
    );
  });

  it('문서 생성 시 email 이 로그인 이메일과 다르면 거부된다', async () => {
    const ctx = withEmail('fresh-uid', 'me@x.com');
    await assertFails(
      setDoc(doc(ctx.firestore(), 'users', 'fresh-uid'), { email: 'victim@x.com' }),
    );
  });

  it('문서 생성 시 email 이 로그인 이메일과 같으면 허용된다', async () => {
    const ctx = withEmail('fresh-uid', 'me@x.com');
    await assertSucceeds(
      setDoc(doc(ctx.firestore(), 'users', 'fresh-uid'), { email: 'me@x.com' }),
    );
  });
});
