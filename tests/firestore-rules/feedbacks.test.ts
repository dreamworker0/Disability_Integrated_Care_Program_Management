import { afterAll, beforeAll, beforeEach, describe } from 'vitest';
import {
  assertFails,
  assertSucceeds,
  RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import { doc, getDoc, setDoc } from 'firebase/firestore';
import {
  EMP_A,
  ORG_A,
  SUPER,
  authed,
  createTestEnv,
} from './setup';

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
    const ctx = authed(env, EMP_A.uid, EMP_A.claims);
    await assertSucceeds(
      setDoc(doc(ctx.firestore(), 'feedbacks', 'f1'), {
        authorUid: EMP_A.uid,
        message: '의견입니다',
        imageUrls: [],
        userEmail: 'emp-a@example.com',
        userName: '직원A',
        organizationId: ORG_A,
        status: 'unread',
        createdAt: new Date(),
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
    userEmail: 'emp-a@example.com',
    userName: '직원A',
    organizationId: ORG_A,
    status: 'unread',
    createdAt: new Date(),
  };
  const url = (i: number) =>
    `https://firebasestorage.googleapis.com/v0/b/b/o/feedbacks%2F${EMP_A.uid}%2F${i}.jpg`;

  it('message of exactly 2000 chars is allowed', async () => {
    const ctx = authed(env, EMP_A.uid, EMP_A.claims);
    await assertSucceeds(
      setDoc(doc(ctx.firestore(), 'feedbacks', 'fs1'), { ...base, message: 'a'.repeat(2000) }),
    );
  });

  it('message over 2000 chars is rejected', async () => {
    const ctx = authed(env, EMP_A.uid, EMP_A.claims);
    await assertFails(
      setDoc(doc(ctx.firestore(), 'feedbacks', 'fs2'), { ...base, message: 'a'.repeat(2001) }),
    );
  });

  it('message must be a string (and present)', async () => {
    const ctx = authed(env, EMP_A.uid, EMP_A.claims);
    await assertFails(
      setDoc(doc(ctx.firestore(), 'feedbacks', 'fs3'), { ...base, message: ['배열'] }),
    );
    await assertFails(setDoc(doc(ctx.firestore(), 'feedbacks', 'fs4'), { ...base }));
  });

  it('up to 5 imageUrls are allowed', async () => {
    const ctx = authed(env, EMP_A.uid, EMP_A.claims);
    await assertSucceeds(
      setDoc(doc(ctx.firestore(), 'feedbacks', 'fs5'), {
        ...base, message: '첨부', imageUrls: [0, 1, 2, 3, 4].map(url),
      }),
    );
  });

  it('more than 5 imageUrls are rejected', async () => {
    const ctx = authed(env, EMP_A.uid, EMP_A.claims);
    await assertFails(
      setDoc(doc(ctx.firestore(), 'feedbacks', 'fs6'), {
        ...base, message: '첨부', imageUrls: [0, 1, 2, 3, 4, 5].map(url),
      }),
    );
  });

  it('imageUrls must be a list', async () => {
    const ctx = authed(env, EMP_A.uid, EMP_A.claims);
    await assertFails(
      setDoc(doc(ctx.firestore(), 'feedbacks', 'fs7'), {
        ...base, message: '첨부', imageUrls: 'http://169.254.169.254/',
      }),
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
