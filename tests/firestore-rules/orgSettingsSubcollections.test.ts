/**
 * organizations/{orgId} 하위 설정·집계·감사 서브컬렉션 — 테스트가 없던 것들.
 *
 *  - 관리자 전용 설정 이력(scheduleSettings · cityHoursSettings · paymentThresholdSettings ·
 *    cityGroupTypeSettings): 읽기는 같은 기관 구성원·superAdmin, 쓰기는 같은 기관 admin·superAdmin.
 *    직원은 메뉴 위임을 받아도 쓸 수 없다(canWriteMenu 가 아니라 isOrgAdmin).
 *  - stats: Cloud Functions 집계 — 읽기만, 쓰기는 아무도.
 *  - dailyPlanTemplates: canWriteMenu('dailyPlanTemplates') — 'write' 위임 받은 직원만 쓴다.
 *  - programChangeLogs: 감사 로그 — activityRecords 또는 monthlyActivityReport 쓰기 권한자가 생성만, 수정·삭제 불가.
 *
 * customHolidays · employeeStatusLogs 는 legacyAndAuditCollections.test.ts,
 * preRegistered 는 employeeInfoReadScope.test.ts 가 맡는다.
 */
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';
import {
  assertFails,
  assertSucceeds,
  RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import {
  ADMIN_A,
  ADMIN_B,
  EMP_A,
  EMP_B,
  ORG_A,
  ORG_B,
  SUPER,
  anon,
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

/** 기관 문서의 직원 메뉴 위임 맵을 바꾼다(규칙 우회). */
async function setEmployeePerms(orgId: string, perms: Record<string, 'read' | 'write'>) {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await updateDoc(doc(ctx.firestore(), 'organizations', orgId), { employeeMenuPermissions: perms });
  });
}

const ADMIN_ONLY_SETTINGS = [
  'scheduleSettings',
  'cityHoursSettings',
  'paymentThresholdSettings',
  'cityGroupTypeSettings',
] as const;

beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, 'organizations', ORG_A), { name: ORG_A, status: 'approved' });
    await setDoc(doc(db, 'organizations', ORG_B), { name: ORG_B, status: 'approved' });
    for (const sub of ADMIN_ONLY_SETTINGS) {
      await setDoc(doc(db, 'organizations', ORG_A, sub, 's-1'), { effectiveFrom: '2026-01', value: 1 });
    }
    await setDoc(doc(db, 'organizations', ORG_A, 'stats', 'monthly-2026-11'), { records: 10 });
    await setDoc(doc(db, 'organizations', ORG_A, 'dailyPlanTemplates', 't-1'), { name: '기본틀' });
    await setDoc(doc(db, 'organizations', ORG_A, 'programChangeLogs', 'log-1'), {
      programId: 'p-1',
      changedBy: ADMIN_A.uid,
      summary: '시간 변경',
    });
  });
});

describe.each(ADMIN_ONLY_SETTINGS)('organizations/{orgId}/%s — 관리자 전용 설정', (sub) => {
  const ref = (uid: string, claims: Parameters<typeof authed>[2], id = 's-1') =>
    doc(authed(env, uid, claims).firestore(), 'organizations', ORG_A, sub, id);

  it('같은 기관 직원은 읽을 수 있다', async () => {
    await assertSucceeds(getDoc(ref(EMP_A.uid, EMP_A.claims)));
  });

  it('superAdmin 은 읽을 수 있다', async () => {
    await assertSucceeds(getDoc(ref(SUPER.uid, SUPER.claims)));
  });

  it('다른 기관 관리자와 비로그인은 읽을 수 없다', async () => {
    await assertFails(getDoc(ref(ADMIN_B.uid, ADMIN_B.claims)));
    await assertFails(getDoc(doc(anon(env).firestore(), 'organizations', ORG_A, sub, 's-1')));
  });

  it('같은 기관 관리자는 추가·수정·삭제할 수 있다', async () => {
    await assertSucceeds(setDoc(ref(ADMIN_A.uid, ADMIN_A.claims, 's-2'), { effectiveFrom: '2026-12', value: 2 }));
    await assertSucceeds(updateDoc(ref(ADMIN_A.uid, ADMIN_A.claims), { value: 3 }));
    await assertSucceeds(deleteDoc(ref(ADMIN_A.uid, ADMIN_A.claims)));
  });

  it('superAdmin 은 쓸 수 있다', async () => {
    await assertSucceeds(updateDoc(ref(SUPER.uid, SUPER.claims), { value: 4 }));
  });

  it('같은 기관 직원은 쓸 수 없다', async () => {
    await assertFails(updateDoc(ref(EMP_A.uid, EMP_A.claims), { value: 9 }));
    await assertFails(setDoc(ref(EMP_A.uid, EMP_A.claims, 's-3'), { effectiveFrom: '2026-12', value: 9 }));
  });

  it('메뉴 위임을 모두 write 로 받은 직원도 쓸 수 없다(위임 대상 아님)', async () => {
    await setEmployeePerms(ORG_A, {
      beneficiaries: 'write',
      activityRecords: 'write',
      monthlyActivityReport: 'write',
      dailyPlanTemplates: 'write',
      vouchers: 'write',
    });
    await assertFails(updateDoc(ref(EMP_A.uid, EMP_A.claims), { value: 9 }));
  });

  it('다른 기관 관리자는 쓸 수 없다', async () => {
    await assertFails(updateDoc(ref(ADMIN_B.uid, ADMIN_B.claims), { value: 9 }));
    await assertFails(deleteDoc(ref(ADMIN_B.uid, ADMIN_B.claims)));
  });
});

describe('organizations/{orgId}/stats — 서버 집계, 읽기 전용', () => {
  const statRef = (uid: string, claims: Parameters<typeof authed>[2]) =>
    doc(authed(env, uid, claims).firestore(), 'organizations', ORG_A, 'stats', 'monthly-2026-11');

  it('같은 기관 직원과 superAdmin 은 읽을 수 있다', async () => {
    await assertSucceeds(getDoc(statRef(EMP_A.uid, EMP_A.claims)));
    await assertSucceeds(getDoc(statRef(SUPER.uid, SUPER.claims)));
  });

  it('다른 기관 관리자는 읽을 수 없다', async () => {
    await assertFails(getDoc(statRef(ADMIN_B.uid, ADMIN_B.claims)));
  });

  it('같은 기관 관리자도 집계를 고치거나 지울 수 없다', async () => {
    await assertFails(updateDoc(statRef(ADMIN_A.uid, ADMIN_A.claims), { records: 999 }));
    await assertFails(deleteDoc(statRef(ADMIN_A.uid, ADMIN_A.claims)));
  });

  it('superAdmin 도 클라이언트에서 쓸 수 없다', async () => {
    await assertFails(setDoc(statRef(SUPER.uid, SUPER.claims), { records: 0 }));
  });
});

describe('organizations/{orgId}/dailyPlanTemplates — 메뉴 위임 쓰기', () => {
  const tplCol = (uid: string, claims: Parameters<typeof authed>[2], orgId = ORG_A) =>
    collection(authed(env, uid, claims).firestore(), 'organizations', orgId, 'dailyPlanTemplates');
  const tplRef = (uid: string, claims: Parameters<typeof authed>[2]) =>
    doc(authed(env, uid, claims).firestore(), 'organizations', ORG_A, 'dailyPlanTemplates', 't-1');

  it('같은 기관 직원은 목록을 읽을 수 있다(반 매칭·활동계획 화면)', async () => {
    await assertSucceeds(getDocs(tplCol(EMP_A.uid, EMP_A.claims)));
  });

  it('다른 기관 직원은 읽을 수 없다', async () => {
    await assertFails(getDocs(tplCol(EMP_B.uid, EMP_B.claims)));
  });

  it('같은 기관 관리자와 superAdmin 은 쓸 수 있다', async () => {
    await assertSucceeds(addDoc(tplCol(ADMIN_A.uid, ADMIN_A.claims), { name: '새 틀' }));
    await assertSucceeds(updateDoc(tplRef(SUPER.uid, SUPER.claims), { name: '수정' }));
  });

  it('위임 없는 직원은 쓸 수 없다', async () => {
    await assertFails(addDoc(tplCol(EMP_A.uid, EMP_A.claims), { name: '새 틀' }));
    await assertFails(deleteDoc(tplRef(EMP_A.uid, EMP_A.claims)));
  });

  it("'read' 위임은 쓰기 권한이 아니다", async () => {
    await setEmployeePerms(ORG_A, { dailyPlanTemplates: 'read' });
    await assertFails(updateDoc(tplRef(EMP_A.uid, EMP_A.claims), { name: '수정' }));
  });

  it("다른 메뉴의 'write' 위임으로는 쓸 수 없다", async () => {
    await setEmployeePerms(ORG_A, { beneficiaries: 'write', activityRecords: 'write' });
    await assertFails(updateDoc(tplRef(EMP_A.uid, EMP_A.claims), { name: '수정' }));
  });

  it("'write' 위임 받은 직원은 추가·수정·삭제할 수 있다", async () => {
    await setEmployeePerms(ORG_A, { dailyPlanTemplates: 'write' });
    await assertSucceeds(addDoc(tplCol(EMP_A.uid, EMP_A.claims), { name: '새 틀' }));
    await assertSucceeds(updateDoc(tplRef(EMP_A.uid, EMP_A.claims), { name: '수정' }));
    await assertSucceeds(deleteDoc(tplRef(EMP_A.uid, EMP_A.claims)));
  });

  it('자기 기관에서 위임 받은 직원도 다른 기관 계획틀은 쓸 수 없다', async () => {
    await setEmployeePerms(ORG_B, { dailyPlanTemplates: 'write' });
    await assertFails(updateDoc(tplRef(EMP_B.uid, EMP_B.claims), { name: '침범' }));
  });
});

describe('organizations/{orgId}/programChangeLogs — 감사 로그, 쓰기 후 불변', () => {
  const logCol = (uid: string, claims: Parameters<typeof authed>[2]) =>
    collection(authed(env, uid, claims).firestore(), 'organizations', ORG_A, 'programChangeLogs');
  const logRef = (uid: string, claims: Parameters<typeof authed>[2]) =>
    doc(authed(env, uid, claims).firestore(), 'organizations', ORG_A, 'programChangeLogs', 'log-1');
  const entry = (by: string) => ({ programId: 'p-1', changedBy: by, summary: '변경' });

  it('같은 기관 직원은 읽을 수 있다(로그 화면)', async () => {
    await assertSucceeds(getDocs(logCol(EMP_A.uid, EMP_A.claims)));
  });

  it('다른 기관 관리자와 비로그인은 읽을 수 없다', async () => {
    await assertFails(getDocs(logCol(ADMIN_B.uid, ADMIN_B.claims)));
    await assertFails(getDoc(doc(anon(env).firestore(), 'organizations', ORG_A, 'programChangeLogs', 'log-1')));
  });

  it('같은 기관 관리자와 superAdmin 은 로그를 추가할 수 있다', async () => {
    await assertSucceeds(addDoc(logCol(ADMIN_A.uid, ADMIN_A.claims), entry(ADMIN_A.uid)));
    await assertSucceeds(addDoc(logCol(SUPER.uid, SUPER.claims), entry(SUPER.uid)));
  });

  it('위임 없는 직원은 로그를 추가할 수 없다', async () => {
    await assertFails(addDoc(logCol(EMP_A.uid, EMP_A.claims), entry(EMP_A.uid)));
  });

  it.each(['activityRecords', 'monthlyActivityReport'])(
    "%s 'write' 위임 받은 직원은 로그를 추가할 수 있다",
    async (menuKey) => {
      await setEmployeePerms(ORG_A, { [menuKey]: 'write' });
      await assertSucceeds(addDoc(logCol(EMP_A.uid, EMP_A.claims), entry(EMP_A.uid)));
    },
  );

  it('다른 기관 관리자는 로그를 추가할 수 없다', async () => {
    await assertFails(addDoc(logCol(ADMIN_B.uid, ADMIN_B.claims), entry(ADMIN_B.uid)));
  });

  it('같은 기관 관리자도 기존 로그를 고치거나 덮어쓰거나 지울 수 없다', async () => {
    await assertFails(updateDoc(logRef(ADMIN_A.uid, ADMIN_A.claims), { summary: '조작' }));
    await assertFails(setDoc(logRef(ADMIN_A.uid, ADMIN_A.claims), entry(ADMIN_A.uid)));
    await assertFails(deleteDoc(logRef(ADMIN_A.uid, ADMIN_A.claims)));
  });

  it('superAdmin 도 클라이언트에서 고치거나 지울 수 없다', async () => {
    await assertFails(updateDoc(logRef(SUPER.uid, SUPER.claims), { summary: '조작' }));
    await assertFails(deleteDoc(logRef(SUPER.uid, SUPER.claims)));
  });
});
