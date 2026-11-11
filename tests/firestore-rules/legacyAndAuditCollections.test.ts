/**
 * 2026-11 외부 평가 P1 — 규칙 4곳 정리의 회귀 테스트.
 *
 *  - favorites: 이 앱에 쓰는 화면이 없는 포크 잔재 — 클라이언트 읽기·쓰기 전면 차단.
 *  - orgApplications: 레거시. 신청은 submitOrgApplication(Admin SDK)이 organizations 로 만든다.
 *    클라이언트 생성이 열려 있으면 superAdmin 대시보드의 대기 신청 수를 부풀릴 수 있었다.
 *  - organizations/{orgId}/customHolidays: superAdmin 읽기 누락(쓰기는 열려 있었다).
 *  - organizations/{orgId}/employeeStatusLogs: 감사 로그 — 생성만, 수정·삭제 불가.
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
  ORG_A,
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

beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, 'organizations', ORG_A), { name: ORG_A, status: 'approved' });
    await setDoc(doc(db, 'favorites', 'fav-1'), { userId: EMP_A.uid, beneficiaryId: 'b-1' });
    await setDoc(doc(db, 'orgApplications', 'app-1'), {
      applicantEmail: 'applicant@x.com',
      status: 'pending',
    });
    await setDoc(doc(db, 'organizations', ORG_A, 'customHolidays', 'h-1'), {
      date: '2026-12-24',
      name: '기관 휴무',
    });
    await setDoc(doc(db, 'organizations', ORG_A, 'employeeStatusLogs', 'log-1'), {
      employeeId: EMP_A.uid,
      previousStatus: 'active',
      newStatus: 'resigned',
      reason: '개인 사정',
      changedByUid: ADMIN_A.uid,
    });
  });
});

describe('favorites — 클라이언트 접근 전면 차단', () => {
  it('소유자도 자기 문서를 읽을 수 없다', async () => {
    const ctx = authed(env, EMP_A.uid, EMP_A.claims);
    await assertFails(getDoc(doc(ctx.firestore(), 'favorites', 'fav-1')));
  });

  it('소유자도 새 문서를 만들 수 없다', async () => {
    const ctx = authed(env, EMP_A.uid, EMP_A.claims);
    await assertFails(
      setDoc(doc(ctx.firestore(), 'favorites', 'fav-2'), { userId: EMP_A.uid }),
    );
  });

  it('소유자도 userId 를 다른 사람으로 바꿀 수 없다', async () => {
    const ctx = authed(env, EMP_A.uid, EMP_A.claims);
    await assertFails(
      updateDoc(doc(ctx.firestore(), 'favorites', 'fav-1'), { userId: 'someone-else' }),
    );
  });

  it('소유자도 지울 수 없다', async () => {
    const ctx = authed(env, EMP_A.uid, EMP_A.claims);
    await assertFails(deleteDoc(doc(ctx.firestore(), 'favorites', 'fav-1')));
  });

  it('superAdmin 도 읽을 수 없다', async () => {
    const ctx = authed(env, SUPER.uid, SUPER.claims);
    await assertFails(getDoc(doc(ctx.firestore(), 'favorites', 'fav-1')));
  });
});

describe('orgApplications — 레거시, 클라이언트 생성 차단', () => {
  it('로그인 사용자는 자기 이메일로도 신청 문서를 만들 수 없다', async () => {
    const ctx = env.authenticatedContext('applicant-1', { email: 'applicant@x.com' });
    await assertFails(
      setDoc(doc(ctx.firestore(), 'orgApplications', 'app-2'), {
        applicantEmail: 'applicant@x.com',
        status: 'pending',
      }),
    );
  });

  it('superAdmin 도 클라이언트에서 만들 수 없다', async () => {
    const ctx = authed(env, SUPER.uid, SUPER.claims);
    await assertFails(
      setDoc(doc(ctx.firestore(), 'orgApplications', 'app-3'), { status: 'pending' }),
    );
  });

  it('비로그인은 만들 수 없다', async () => {
    await assertFails(
      setDoc(doc(anon(env).firestore(), 'orgApplications', 'app-4'), { status: 'pending' }),
    );
  });

  it('기존 문서 읽기·관리는 그대로 — superAdmin 은 읽고 고칠 수 있다', async () => {
    const ctx = authed(env, SUPER.uid, SUPER.claims);
    await assertSucceeds(getDoc(doc(ctx.firestore(), 'orgApplications', 'app-1')));
    await assertSucceeds(
      updateDoc(doc(ctx.firestore(), 'orgApplications', 'app-1'), { status: 'rejected' }),
    );
  });

  it('신청자 본인은 자기 신청 문서를 읽을 수 있다', async () => {
    const ctx = env.authenticatedContext('applicant-1', { email: 'applicant@x.com' });
    await assertSucceeds(getDoc(doc(ctx.firestore(), 'orgApplications', 'app-1')));
  });

  it('신청자 본인도 상태를 바꿀 수 없다', async () => {
    const ctx = env.authenticatedContext('applicant-1', { email: 'applicant@x.com' });
    await assertFails(
      updateDoc(doc(ctx.firestore(), 'orgApplications', 'app-1'), { status: 'approved' }),
    );
  });
});

describe('organizations/{orgId}/customHolidays — 읽기 범위', () => {
  it('superAdmin 은 읽을 수 있다', async () => {
    const ctx = authed(env, SUPER.uid, SUPER.claims);
    await assertSucceeds(
      getDocs(collection(ctx.firestore(), 'organizations', ORG_A, 'customHolidays')),
    );
  });

  it('같은 기관 직원은 읽을 수 있다 (활동계획·기록 화면의 휴일 표시)', async () => {
    const ctx = authed(env, EMP_A.uid, EMP_A.claims);
    await assertSucceeds(
      getDocs(collection(ctx.firestore(), 'organizations', ORG_A, 'customHolidays')),
    );
  });

  it('다른 기관 관리자는 읽을 수 없다', async () => {
    const ctx = authed(env, ADMIN_B.uid, ADMIN_B.claims);
    await assertFails(
      getDocs(collection(ctx.firestore(), 'organizations', ORG_A, 'customHolidays')),
    );
  });

  it('같은 기관 직원은 쓸 수 없다', async () => {
    const ctx = authed(env, EMP_A.uid, EMP_A.claims);
    await assertFails(
      addDoc(collection(ctx.firestore(), 'organizations', ORG_A, 'customHolidays'), {
        date: '2026-12-31',
        name: '임의 휴무',
      }),
    );
  });

  it('같은 기관 관리자는 추가·삭제할 수 있다', async () => {
    const ctx = authed(env, ADMIN_A.uid, ADMIN_A.claims);
    await assertSucceeds(
      addDoc(collection(ctx.firestore(), 'organizations', ORG_A, 'customHolidays'), {
        date: '2026-12-31',
        name: '종무식',
      }),
    );
    await assertSucceeds(
      deleteDoc(doc(ctx.firestore(), 'organizations', ORG_A, 'customHolidays', 'h-1')),
    );
  });
});

describe('organizations/{orgId}/employeeStatusLogs — 쓰기 후 불변', () => {
  const logRef = (uid: string, claims: Parameters<typeof authed>[2]) =>
    doc(authed(env, uid, claims).firestore(), 'organizations', ORG_A, 'employeeStatusLogs', 'log-1');

  it('같은 기관 관리자는 로그를 추가할 수 있다 (addEmployeeStatusLog)', async () => {
    const ctx = authed(env, ADMIN_A.uid, ADMIN_A.claims);
    await assertSucceeds(
      addDoc(collection(ctx.firestore(), 'organizations', ORG_A, 'employeeStatusLogs'), {
        employeeId: EMP_A.uid,
        previousStatus: 'active',
        newStatus: 'on_leave',
        changedByUid: ADMIN_A.uid,
      }),
    );
  });

  it('superAdmin 은 로그를 추가할 수 있다', async () => {
    const ctx = authed(env, SUPER.uid, SUPER.claims);
    await assertSucceeds(
      addDoc(collection(ctx.firestore(), 'organizations', ORG_A, 'employeeStatusLogs'), {
        employeeId: EMP_A.uid,
        previousStatus: 'on_leave',
        newStatus: 'active',
        changedByUid: SUPER.uid,
      }),
    );
  });

  it('같은 기관 관리자도 기존 로그를 고칠 수 없다', async () => {
    await assertFails(updateDoc(logRef(ADMIN_A.uid, ADMIN_A.claims), { reason: '수정됨' }));
  });

  it('같은 기관 관리자도 기존 로그를 덮어쓸 수 없다', async () => {
    await assertFails(
      setDoc(logRef(ADMIN_A.uid, ADMIN_A.claims), {
        employeeId: EMP_A.uid,
        previousStatus: 'active',
        newStatus: 'active',
        changedByUid: ADMIN_A.uid,
      }),
    );
  });

  it('같은 기관 관리자도 로그를 지울 수 없다', async () => {
    await assertFails(deleteDoc(logRef(ADMIN_A.uid, ADMIN_A.claims)));
  });

  it('superAdmin 도 클라이언트에서 고치거나 지울 수 없다', async () => {
    await assertFails(updateDoc(logRef(SUPER.uid, SUPER.claims), { reason: '수정됨' }));
    await assertFails(deleteDoc(logRef(SUPER.uid, SUPER.claims)));
  });
});
