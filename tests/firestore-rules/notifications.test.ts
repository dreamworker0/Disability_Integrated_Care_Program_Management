import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';
import {
  assertFails,
  assertSucceeds,
  RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import { doc, getDoc, setDoc } from 'firebase/firestore';
import {
  ADMIN_A,
  EMP_A,
  ORG_A,
  ORG_B,
  SUPER,
  authed,
  createTestEnv,
} from './setup';

let env: RulesTestEnvironment;

// users 문서를 시드한다(알림 생성 시 수신자 동일-기관 검증에 필요).
const seedUser = async (uid: string, organizationId: string) => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), 'users', uid), {
      email: `${uid}@example.com`,
      organizationId,
      role: 'employee',
    });
  });
};

const seedNotification = async (id: string, targetUid: string, organizationId: string) => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), 'notifications', id), {
      targetUid,
      organizationId,
      title: 'seed',
      message: 'seed',
      read: false,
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

// 2026-12-13 보안 점검: 예전에는 같은 기관 구성원이면 누구나 알림의 종류·제목·내용을 정해 만들 수 있어서
// 직원이 관리자에게 '운영자 답변'(feedback_reply)을 사칭한 피싱 링크를 보낼 수 있었다.
// 클라이언트 생성은 superAdmin 만 남기고, 나머지는 Cloud Functions(Admin SDK)가 만든다.
describe('notifications — create authorization', () => {
  it('org member CANNOT create a notification even for a recipient in the same org', async () => {
    await seedUser('recipient-A', ORG_A);
    const ctx = authed(env, EMP_A.uid, EMP_A.claims);
    await assertFails(
      setDoc(doc(ctx.firestore(), 'notifications', 'n1'), {
        targetUid: 'recipient-A',
        organizationId: ORG_A,
        title: 'hi',
        message: 'same-org',
      }),
    );
  });

  it('org member CANNOT impersonate an operator reply with a phishing link', async () => {
    await seedUser(ADMIN_A.uid, ORG_A);
    const ctx = authed(env, EMP_A.uid, EMP_A.claims);
    await assertFails(
      setDoc(doc(ctx.firestore(), 'notifications', 'n2'), {
        targetUid: ADMIN_A.uid,
        organizationId: ORG_A,
        type: 'feedback_reply',
        title: '의견에 답변이 도착했습니다',
        message: '[보안 확인 — 다시 로그인](https://evil.example/login)',
        read: false,
      }),
    );
  });

  it('org member CANNOT create notification for a recipient in another org (cross-tenant)', async () => {
    await seedUser('recipient-B', ORG_B);
    const ctx = authed(env, EMP_A.uid, EMP_A.claims);
    await assertFails(
      setDoc(doc(ctx.firestore(), 'notifications', 'n3'), {
        targetUid: 'recipient-B',
        organizationId: ORG_A,
        title: 'phish',
        message: 'cross-org delivery attempt',
      }),
    );
  });

  it('admin CANNOT create notifications from the client either', async () => {
    await seedUser('recipient-A', ORG_A);
    const ctx = authed(env, ADMIN_A.uid, ADMIN_A.claims);
    await assertFails(
      setDoc(doc(ctx.firestore(), 'notifications', 'n4'), {
        targetUid: 'recipient-A',
        organizationId: ORG_A,
        title: 'notice',
        message: 'team announcement',
      }),
    );
  });

  it('superAdmin can create notification for any recipient regardless of org', async () => {
    await seedUser('recipient-B', ORG_B);
    const ctx = authed(env, SUPER.uid, SUPER.claims);
    await assertSucceeds(
      setDoc(doc(ctx.firestore(), 'notifications', 'n5'), {
        targetUid: 'recipient-B',
        organizationId: ORG_B,
        title: 'approval',
        message: 'from platform',
      }),
    );
  });

  it('superAdmin CANNOT create a notification without organizationId (기관 삭제가 찾는 열쇠)', async () => {
    const ctx = authed(env, SUPER.uid, SUPER.claims);
    await assertFails(
      setDoc(doc(ctx.firestore(), 'notifications', 'n6'), {
        targetUid: 'recipient-B',
        title: 'approval',
        message: 'no org tag',
      }),
    );
  });
});

describe('notifications — read authorization', () => {
  it('recipient can read own notification', async () => {
    await seedNotification('n-read-1', EMP_A.uid, ORG_A);
    const ctx = authed(env, EMP_A.uid, EMP_A.claims);
    await assertSucceeds(getDoc(doc(ctx.firestore(), 'notifications', 'n-read-1')));
  });

  it('non-recipient cannot read another user notification', async () => {
    await seedNotification('n-read-2', 'someone-else', ORG_A);
    const ctx = authed(env, EMP_A.uid, EMP_A.claims);
    await assertFails(getDoc(doc(ctx.firestore(), 'notifications', 'n-read-2')));
  });
});
