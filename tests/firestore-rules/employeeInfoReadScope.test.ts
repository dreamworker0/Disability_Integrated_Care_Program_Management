/**
 * 직원(employee)이 동료 정보를 읽는 우회 경로 차단.
 *
 * users 읽기는 employee 본인 문서로 좁혀져 있다(동료 이메일·전화 열람 차단). 그런데 같은 정보가
 * 기관 서브컬렉션 두 곳에도 있었고, 그 읽기가 isOrgMember 라 우회가 됐다:
 *  - employeeStatusLogs: 대상 직원·처리자 이메일, 퇴사·휴직 사유
 *  - preRegistered: 사전 등록한 직원의 이름·이메일
 * 두 컬렉션을 쓰는 화면은 직원 관리(alwaysAdminOnly)뿐이다.
 */
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';
import {
  assertFails,
  assertSucceeds,
  RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import { collection, doc, getDoc, getDocs, setDoc } from 'firebase/firestore';
import { ADMIN_A, ADMIN_B, EMP_A, ORG_A, SUPER, authed, createTestEnv } from './setup';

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
    const db = ctx.firestore();
    await setDoc(doc(db, 'organizations', ORG_A), { name: ORG_A, status: 'approved' });
    await setDoc(doc(db, 'organizations', ORG_A, 'employeeStatusLogs', 'log-1'), {
      employeeId: 'emp-other',
      employeeEmail: 'peer@x.com',
      previousStatus: 'active',
      newStatus: 'on_leave',
      reason: '병가',
      changedByUid: ADMIN_A.uid,
      changedByEmail: 'admin@x.com',
    });
    await setDoc(doc(db, 'organizations', ORG_A, 'preRegistered', 'pre-1'), {
      name: '동료',
      email: 'peer@x.com',
    });
  });
});

const SUBCOLLECTIONS = [
  ['employeeStatusLogs', 'log-1'],
  ['preRegistered', 'pre-1'],
] as const;

describe.each(SUBCOLLECTIONS)('organizations/{orgId}/%s — 읽기는 관리자만', (sub, id) => {
  it('같은 기관 직원은 문서를 읽을 수 없다', async () => {
    const ctx = authed(env, EMP_A.uid, EMP_A.claims);
    await assertFails(getDoc(doc(ctx.firestore(), 'organizations', ORG_A, sub, id)));
  });

  it('같은 기관 직원은 목록을 조회할 수 없다', async () => {
    const ctx = authed(env, EMP_A.uid, EMP_A.claims);
    await assertFails(getDocs(collection(ctx.firestore(), 'organizations', ORG_A, sub)));
  });

  it('같은 기관 관리자는 읽을 수 있다', async () => {
    const ctx = authed(env, ADMIN_A.uid, ADMIN_A.claims);
    await assertSucceeds(getDocs(collection(ctx.firestore(), 'organizations', ORG_A, sub)));
  });

  it('다른 기관 관리자는 읽을 수 없다', async () => {
    const ctx = authed(env, ADMIN_B.uid, ADMIN_B.claims);
    await assertFails(getDocs(collection(ctx.firestore(), 'organizations', ORG_A, sub)));
  });

  it('superAdmin 은 읽을 수 있다', async () => {
    const ctx = authed(env, SUPER.uid, SUPER.claims);
    await assertSucceeds(getDoc(doc(ctx.firestore(), 'organizations', ORG_A, sub, id)));
  });
});

describe('직원 관리 화면의 쓰기 경로는 그대로', () => {
  it('관리자는 재직 상태 로그를 남길 수 있다', async () => {
    const ctx = authed(env, ADMIN_A.uid, ADMIN_A.claims);
    await assertSucceeds(
      setDoc(doc(ctx.firestore(), 'organizations', ORG_A, 'employeeStatusLogs', 'log-2'), {
        employeeId: EMP_A.uid,
        previousStatus: 'active',
        newStatus: 'resigned',
        changedByUid: ADMIN_A.uid,
      }),
    );
  });

  it('직원은 재직 상태 로그를 남길 수 없다', async () => {
    const ctx = authed(env, EMP_A.uid, EMP_A.claims);
    await assertFails(
      setDoc(doc(ctx.firestore(), 'organizations', ORG_A, 'employeeStatusLogs', 'log-3'), {
        employeeId: EMP_A.uid,
        previousStatus: 'resigned',
        newStatus: 'active',
        changedByUid: EMP_A.uid,
      }),
    );
  });

  it('관리자는 사전 등록을 추가할 수 있다', async () => {
    const ctx = authed(env, ADMIN_A.uid, ADMIN_A.claims);
    await assertSucceeds(
      setDoc(doc(ctx.firestore(), 'organizations', ORG_A, 'preRegistered', 'pre-2'), {
        name: '신규',
        email: 'new@x.com',
      }),
    );
  });
});
