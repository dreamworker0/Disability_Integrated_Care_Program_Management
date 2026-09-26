import { afterAll, beforeAll, beforeEach, describe } from 'vitest';
import {
  assertFails,
  assertSucceeds,
  RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import { doc, setDoc, updateDoc } from 'firebase/firestore';
import {
  ADMIN_A,
  ADMIN_B,
  EMP_A,
  ORG_A,
  SUPER,
  authed,
  createTestEnv,
} from './setup';

let env: RulesTestEnvironment;

// 승인된 기관 문서를 시드한다.
const seedOrg = async (orgId: string, applicantUid: string) => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), 'organizations', orgId), {
      name: '기존기관',
      status: 'approved',
      applicantUid,
      inviteCode: 'OLDCDE',
      aiVerified: true,
      createdAt: new Date(),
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

// 기관 문서는 submitOrgApplication(Admin SDK)만 만든다. 클라이언트 생성이 열려 있으면
// status:'approved'+inviteCode 로 자가 승인 → joinOrganization 이 첫 가입자를 admin 으로 지정하거나,
// 위조 aiVerifyDetail 로 autoApproveOrgApplication 을 통과할 수 있다.
describe('organizations — client create is closed', () => {
  const NEW_ORG = 'org-new';
  const USER = { uid: 'user-x', claims: {} };

  it('signed-in user CANNOT create a self-approved org with an invite code', async () => {
    const ctx = authed(env, USER.uid, USER.claims);
    await assertFails(
      setDoc(doc(ctx.firestore(), 'organizations', NEW_ORG), {
        name: '가짜기관',
        applicantUid: USER.uid,
        status: 'approved',
        inviteCode: 'EVIL01',
      }),
    );
  });

  it('signed-in user CANNOT create a pending org with a forged OCR result', async () => {
    const ctx = authed(env, USER.uid, USER.claims);
    await assertFails(
      setDoc(doc(ctx.firestore(), 'organizations', NEW_ORG), {
        name: '가짜기관',
        applicantUid: USER.uid,
        status: 'pending',
        aiVerified: true,
        aiVerifyDetail: { nameMatch: true, isNonProfit: true, uniqueNumber: '000-00-00000' },
      }),
    );
  });

  it('signed-in user CANNOT create even a minimal pending org', async () => {
    const ctx = authed(env, USER.uid, USER.claims);
    await assertFails(
      setDoc(doc(ctx.firestore(), 'organizations', NEW_ORG), {
        name: '신청기관',
        applicantUid: USER.uid,
        status: 'pending',
      }),
    );
  });

  it('org admin CANNOT create another org', async () => {
    const ctx = authed(env, ADMIN_A.uid, ADMIN_A.claims);
    await assertFails(
      setDoc(doc(ctx.firestore(), 'organizations', NEW_ORG), {
        name: '두번째기관',
        applicantUid: ADMIN_A.uid,
        status: 'approved',
      }),
    );
  });

  it('superAdmin CAN create an org', async () => {
    const ctx = authed(env, SUPER.uid, SUPER.claims);
    await assertSucceeds(
      setDoc(doc(ctx.firestore(), 'organizations', NEW_ORG), {
        name: '플랫폼등록기관',
        applicantUid: SUPER.uid,
        status: 'approved',
      }),
    );
  });
});

describe('organizations — admin update field guard', () => {
  it('admin can update own org operational field (name)', async () => {
    await seedOrg(ORG_A, 'applicant-A');
    const ctx = authed(env, ADMIN_A.uid, ADMIN_A.claims);
    await assertSucceeds(
      updateDoc(doc(ctx.firestore(), 'organizations', ORG_A), { name: '새이름' }),
    );
  });

  // 시작 가이드 건너뛰기는 조직 단위 사실이라 기관 문서에 기록한다(기기 localStorage 아님).
  // 이 쓰기가 규칙에 막히면 안내가 조용히 계속 뜨므로 여기서 고정한다.
  it('admin can record onboarding dismissal (onboardingDismissedAt)', async () => {
    await seedOrg(ORG_A, 'applicant-A');
    const ctx = authed(env, ADMIN_A.uid, ADMIN_A.claims);
    await assertSucceeds(
      updateDoc(doc(ctx.firestore(), 'organizations', ORG_A), {
        onboardingDismissedAt: '2026-08-16T00:00:00.000Z',
      }),
    );
  });

  it('admin of another org CANNOT record onboarding dismissal on org A', async () => {
    await seedOrg(ORG_A, 'applicant-A');
    const ctx = authed(env, ADMIN_B.uid, ADMIN_B.claims);
    await assertFails(
      updateDoc(doc(ctx.firestore(), 'organizations', ORG_A), {
        onboardingDismissedAt: '2026-08-16T00:00:00.000Z',
      }),
    );
  });

  it('admin can regenerate inviteCode (legitimate flow — not blocked)', async () => {
    await seedOrg(ORG_A, 'applicant-A');
    const ctx = authed(env, ADMIN_A.uid, ADMIN_A.claims);
    await assertSucceeds(
      updateDoc(doc(ctx.firestore(), 'organizations', ORG_A), { inviteCode: 'NEWCDE' }),
    );
  });

  it('admin CANNOT change lifecycle status (self-approve / un-delete)', async () => {
    await seedOrg(ORG_A, 'applicant-A');
    const ctx = authed(env, ADMIN_A.uid, ADMIN_A.claims);
    await assertFails(
      updateDoc(doc(ctx.firestore(), 'organizations', ORG_A), { status: 'deleted' }),
    );
  });

  it('admin CANNOT forge OCR verification result (aiVerified)', async () => {
    await seedOrg(ORG_A, 'applicant-A');
    const ctx = authed(env, ADMIN_A.uid, ADMIN_A.claims);
    // 시드값(true)과 다른 값으로 바꿔 diff 가 변경을 감지하도록 한다.
    await assertFails(
      updateDoc(doc(ctx.firestore(), 'organizations', ORG_A), { aiVerified: false }),
    );
  });

  it('admin CANNOT tamper lifecycle timestamps (approvedAt)', async () => {
    await seedOrg(ORG_A, 'applicant-A');
    const ctx = authed(env, ADMIN_A.uid, ADMIN_A.claims);
    await assertFails(
      updateDoc(doc(ctx.firestore(), 'organizations', ORG_A), { approvedAt: new Date() }),
    );
  });

  it('admin CANNOT forge the rejection reason (신청자 알림톡 문구의 근거)', async () => {
    await seedOrg(ORG_A, 'applicant-A');
    const ctx = authed(env, ADMIN_A.uid, ADMIN_A.claims);
    // 반려 사유는 sendRejectionAlimtalk 가 신청자에게 보낼 문구를 조립하는 근거다.
    // 테넌트 admin 이 이를 바꿀 수 있으면 임의 문구를 알림톡으로 발송시킬 수 있다.
    await assertFails(
      updateDoc(doc(ctx.firestore(), 'organizations', ORG_A), { rejectionReasonCode: 'etc' }),
    );
    await assertFails(
      updateDoc(doc(ctx.firestore(), 'organizations', ORG_A), { rejectionReasonDetail: '임의 문구' }),
    );
  });

  it('admin of another org CANNOT update org A', async () => {
    await seedOrg(ORG_A, 'applicant-A');
    const ctx = authed(env, ADMIN_B.uid, ADMIN_B.claims);
    await assertFails(
      updateDoc(doc(ctx.firestore(), 'organizations', ORG_A), { name: 'hijack' }),
    );
  });

  it('employee CANNOT update org operational field', async () => {
    await seedOrg(ORG_A, 'applicant-A');
    const ctx = authed(env, EMP_A.uid, EMP_A.claims);
    await assertFails(
      updateDoc(doc(ctx.firestore(), 'organizations', ORG_A), { name: 'emp-edit' }),
    );
  });

  it('superAdmin CAN change lifecycle status', async () => {
    await seedOrg(ORG_A, 'applicant-A');
    const ctx = authed(env, SUPER.uid, SUPER.claims);
    await assertSucceeds(
      updateDoc(doc(ctx.firestore(), 'organizations', ORG_A), { status: 'deleted' }),
    );
  });
});

// 고유번호증 경로는 서버만 쓴다 — admin 이 바꾸면 superAdmin 심사 화면이 엉뚱한 파일(또는 외부 URL)을 연다.
describe('organizations — certificate fields are server-only', () => {
  it('admin CANNOT change uniqueNumberImagePath or uniqueNumberImageUrl', async () => {
    await seedOrg(ORG_A, 'applicant-A');
    const ctx = authed(env, ADMIN_A.uid, ADMIN_A.claims);
    const ref = doc(ctx.firestore(), 'organizations', ORG_A);
    await assertFails(updateDoc(ref, { uniqueNumberImagePath: 'organizations/org-B/uniqueNumberImage.jpg' }));
    await assertFails(updateDoc(ref, { uniqueNumberImageUrl: 'https://evil.example/x.jpg' }));
  });
});
