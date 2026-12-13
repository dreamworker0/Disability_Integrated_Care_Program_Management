import { afterAll, beforeAll, beforeEach, describe } from 'vitest';
import {
  assertFails,
  assertSucceeds,
  RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import { doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore';
import {
  EMP_A,
  ORG_A,
  ORG_B,
  SUPER,
  authed,
  createTestEnv,
} from './setup';

const EMP_A_EMAIL = 'emp-a@example.com';

/** 실제 로그인 토큰처럼 email claim 을 단 직원 A — 규칙이 userEmail 을 토큰 이메일과 대조한다. */
const empA = () =>
  env.authenticatedContext(EMP_A.uid, { role: 'employee', orgId: ORG_A, email: EMP_A_EMAIL });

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

describe('feedbacks — create authorization', () => {
  it('signed-in user can create feedback authored by themselves with allowed keys', async () => {
    await assertSucceeds(
      setDoc(doc(empA().firestore(), 'feedbacks', 'f1'), {
        authorUid: EMP_A.uid,
        message: '의견입니다',
        imageUrls: [],
        userEmail: EMP_A_EMAIL,
        userName: '직원A',
        organizationId: ORG_A,
        status: 'unread',
        createdAt: serverTimestamp(),
      }),
    );
  });

  it('user CANNOT create feedback spoofing another author', async () => {
    const ctx = authed(env, EMP_A.uid, EMP_A.claims);
    await assertFails(
      setDoc(doc(ctx.firestore(), 'feedbacks', 'f2'), {
        authorUid: 'someone-else',
        message: '사칭 시도',
        organizationId: ORG_A,
        status: 'unread',
        createdAt: new Date(),
      }),
    );
  });

  it('user CANNOT inject disallowed keys', async () => {
    const ctx = authed(env, EMP_A.uid, EMP_A.claims);
    await assertFails(
      setDoc(doc(ctx.firestore(), 'feedbacks', 'f3'), {
        authorUid: EMP_A.uid,
        message: '필드 주입',
        status: 'unread',
        createdAt: new Date(),
        reply: '관리자 답변 위조', // superAdmin 전용 필드 — 허용 목록 외
      }),
    );
  });

  it('anonymous (unauthenticated) cannot create feedback', async () => {
    const ctx = env.unauthenticatedContext();
    await assertFails(
      setDoc(doc(ctx.firestore(), 'feedbacks', 'f4'), {
        authorUid: 'anon',
        message: 'x',
        status: 'unread',
        createdAt: new Date(),
      }),
    );
  });
});

// 생성 트리거(generateFeedbackDraft)가 message·imageUrls 를 Gemini 요청에 싣는다. 수정 전에는
// 둘 다 상한이 없어 문서 하나로 호출당 비용을 키울 수 있었다(화면은 2000자·3장으로 막고 있었다).
describe('feedbacks — create size limits (cost amplification)', () => {
  const base = {
    authorUid: EMP_A.uid,
    userEmail: EMP_A_EMAIL,
    userName: '직원A',
    organizationId: ORG_A,
    status: 'unread',
    createdAt: serverTimestamp(),
  };
  const url = (i: number) =>
    `https://firebasestorage.googleapis.com/v0/b/b/o/feedbacks%2F${EMP_A.uid}%2F${i}.jpg`;

  it('message of exactly 2000 chars is allowed', async () => {
    const ctx = empA();
    await assertSucceeds(
      setDoc(doc(ctx.firestore(), 'feedbacks', 'fs1'), { ...base, message: 'a'.repeat(2000) }),
    );
  });

  it('message over 2000 chars is rejected', async () => {
    const ctx = empA();
    await assertFails(
      setDoc(doc(ctx.firestore(), 'feedbacks', 'fs2'), { ...base, message: 'a'.repeat(2001) }),
    );
  });

  it('message must be a string (and present)', async () => {
    const ctx = empA();
    await assertFails(
      setDoc(doc(ctx.firestore(), 'feedbacks', 'fs3'), { ...base, message: ['배열'] }),
    );
    await assertFails(setDoc(doc(ctx.firestore(), 'feedbacks', 'fs4'), { ...base }));
  });

  it('up to 5 imageUrls are allowed', async () => {
    const ctx = empA();
    await assertSucceeds(
      setDoc(doc(ctx.firestore(), 'feedbacks', 'fs5'), {
        ...base, message: '첨부', imageUrls: [0, 1, 2, 3, 4].map(url),
      }),
    );
  });

  it('more than 5 imageUrls are rejected', async () => {
    const ctx = empA();
    await assertFails(
      setDoc(doc(ctx.firestore(), 'feedbacks', 'fs6'), {
        ...base, message: '첨부', imageUrls: [0, 1, 2, 3, 4, 5].map(url),
      }),
    );
  });

  it('imageUrls must be a list', async () => {
    const ctx = empA();
    await assertFails(
      setDoc(doc(ctx.firestore(), 'feedbacks', 'fs7'), {
        ...base, message: '첨부', imageUrls: 'http://169.254.169.254/',
      }),
    );
  });
});

// 운영자는 작성자 표시값(기관·이메일·이름)으로 누가 보낸 건의인지 판단한다. 예전에는 셋 다 마음대로
// 적을 수 있어 다른 기관 사람인 척할 수 있었다(2026-12-13 보안 점검).
describe('feedbacks — author display fields are pinned to the token', () => {
  const valid = {
    authorUid: EMP_A.uid,
    message: '의견',
    imageUrls: [],
    userEmail: EMP_A_EMAIL,
    userName: '직원A',
    organizationId: ORG_A,
    status: 'unread',
    createdAt: serverTimestamp(),
  };

  it('CANNOT claim another organization', async () => {
    await assertFails(
      setDoc(doc(empA().firestore(), 'feedbacks', 'fp1'), { ...valid, organizationId: ORG_B }),
    );
  });

  it('may leave the organization empty', async () => {
    await assertSucceeds(
      setDoc(doc(empA().firestore(), 'feedbacks', 'fp2'), { ...valid, organizationId: '' }),
    );
  });

  it('a user without an organization can send with an empty organization only', async () => {
    const ctx = env.authenticatedContext('no-org', { orgId: null, email: 'no-org@example.com' });
    const mine = { ...valid, authorUid: 'no-org', userEmail: 'no-org@example.com' };
    await assertSucceeds(
      setDoc(doc(ctx.firestore(), 'feedbacks', 'fp3'), { ...mine, organizationId: '' }),
    );
    await assertFails(
      setDoc(doc(ctx.firestore(), 'feedbacks', 'fp4'), { ...mine, organizationId: ORG_A }),
    );
  });

  it('CANNOT use an email other than the login email', async () => {
    await assertFails(
      setDoc(doc(empA().firestore(), 'feedbacks', 'fp5'), { ...valid, userEmail: 'ceo@other.org' }),
    );
  });

  it('a login without an email sends an empty email', async () => {
    const ctx = authed(env, EMP_A.uid, EMP_A.claims);
    await assertSucceeds(
      setDoc(doc(ctx.firestore(), 'feedbacks', 'fp6'), { ...valid, userEmail: '' }),
    );
  });

  it('userName is limited to 100 chars', async () => {
    await assertFails(
      setDoc(doc(empA().firestore(), 'feedbacks', 'fp7'), { ...valid, userName: '가'.repeat(101) }),
    );
  });

  it('status must start as unread and createdAt must be the server time', async () => {
    await assertFails(
      setDoc(doc(empA().firestore(), 'feedbacks', 'fp8'), { ...valid, status: 'resolved' }),
    );
    await assertFails(
      setDoc(doc(empA().firestore(), 'feedbacks', 'fp9'), { ...valid, createdAt: new Date('2020-01-01') }),
    );
  });

  it('the server-only type field cannot be set', async () => {
    await assertFails(
      setDoc(doc(empA().firestore(), 'feedbacks', 'fp10'), { ...valid, type: 'public-inquiry' }),
    );
  });
});

describe('feedbacks — read authorization', () => {
  const seedFeedback = async (id: string) => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), 'feedbacks', id), {
        authorUid: EMP_A.uid,
        message: 'seed',
        status: 'unread',
        createdAt: new Date(),
      });
    });
  };

  it('author (non-superAdmin) CANNOT read feedbacks', async () => {
    await seedFeedback('fr1');
    const ctx = authed(env, EMP_A.uid, EMP_A.claims);
    await assertFails(getDoc(doc(ctx.firestore(), 'feedbacks', 'fr1')));
  });

  it('superAdmin CAN read feedbacks', async () => {
    await seedFeedback('fr2');
    const ctx = authed(env, SUPER.uid, SUPER.claims);
    await assertSucceeds(getDoc(doc(ctx.firestore(), 'feedbacks', 'fr2')));
  });
});
