/**
 * 소속 없는 사용자는 어떤 기관의 구성원도 아니다.
 *
 * 소속 없는 사용자의 claim 은 orgId:null 이다(functions/src/utils/customClaims.ts desiredClaims).
 * 예전 isOrgMember 는 `token.orgId == orgId` 만 봐서, 격리 필드가 null 인 문서와 비교하면
 * null == null 로 구성원이 됐다(2026-12-13 보안 점검 — 운영에 그런 문서는 없었다).
 */
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';
import { assertFails, assertSucceeds, RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { doc, getDoc, setDoc } from 'firebase/firestore';
import { EMP_A, ORG_A, authed, createTestEnv } from './setup';

let env: RulesTestEnvironment;

beforeAll(async () => {
  env = await createTestEnv();
});

afterAll(async () => {
  await env?.cleanup();
});

beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), 'programs', 'null-org'), { orgId: null, name: '격리 필드 없음' });
    await setDoc(doc(ctx.firestore(), 'programs', 'org-a'), { orgId: ORG_A, name: 'A 기관' });
  });
});

describe('isOrgMember — orgId 가 null 인 경우', () => {
  it('소속 없는 사용자(orgId:null)는 orgId 가 null 인 문서를 읽지 못한다', async () => {
    const ctx = authed(env, 'no-org', { role: 'employee', orgId: null });
    await assertFails(getDoc(doc(ctx.firestore(), 'programs', 'null-org')));
  });

  it('orgId claim 이 아예 없는 사용자도 읽지 못한다', async () => {
    const ctx = env.authenticatedContext('no-claim', {});
    await assertFails(getDoc(doc(ctx.firestore(), 'programs', 'null-org')));
  });

  it('같은 기관 구성원은 그대로 읽는다', async () => {
    const ctx = authed(env, EMP_A.uid, EMP_A.claims);
    await assertSucceeds(getDoc(doc(ctx.firestore(), 'programs', 'org-a')));
  });
});
