import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';
import { assertFails, assertSucceeds, RulesTestEnvironment } from '@firebase/rules-unit-testing';
import {
  collection,
  deleteDoc,
  doc,
  getCountFromServer,
  getDocs,
  query,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { ADMIN_A, ADMIN_B, EMP_A, ORG_A, authed, createTestEnv } from './setup';

/**
 * 삭제 가드(beneficiaryDeletionGuard)가 실제로 통과해야 하는 rules 경로를 고정한다.
 *
 * 단위 테스트는 Firestore 를 mock 하므로 "권한이 있느냐" 는 증명하지 못한다. 여기서 확인하는 것:
 *  1. 가드의 조회(보존 대상 집계, 참조 정리 대상 조회)가 rules 를 통과하는가
 *  2. 캐스케이드 쓰기(반별 매칭 삭제 등)가 통과하는가
 *  3. 통과하지 못하는 권한 조합이 조용히 지나가지 않고 **거부**되는가
 *
 * 특히 3번 — classMatchings 삭제는 beneficiaries 가 아니라 **classMatching 메뉴** 쓰기 권한을
 * 요구한다. 이용자 관리 권한만 위임받은 직원이 이용자를 지우면 반 배정을 정리하지 못한 채
 * 이용자만 사라져 정확히 고아가 생긴다. 그래서 가드는 이 경우 fail-closed 로 멈춘다.
 */

let env: RulesTestEnvironment;

const BEN = 'ben-1';

/** employeeMenuPermissions 를 지정해 기관·참조 문서를 심는다. */
const seed = async (menuPermissions: Record<string, string>) => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, 'organizations', ORG_A), {
      name: 'org A',
      status: 'active',
      employeeMenuPermissions: menuPermissions,
    });
    await setDoc(doc(db, 'beneficiaries', BEN), { orgId: ORG_A, name: 'seed' });
    await setDoc(doc(db, 'activityRecords', 'ar-1'), {
      orgId: ORG_A, beneficiaryId: BEN, beneficiaryName: 'seed', date: '2026-08-01',
    });
    await setDoc(doc(db, 'activityPlans', 'ap-1'), { orgId: ORG_A, beneficiaryId: BEN, date: '2026-08-01' });
    await setDoc(doc(db, 'classMatchings', 'cm-1'), {
      organizationId: ORG_A, beneficiaryId: BEN, yearMonth: '2026-08', group: '가반',
    });
    await setDoc(doc(db, 'beneficiaryMonthlyActivities', 'bma-1'), {
      orgId: ORG_A, beneficiaryId: BEN, yearMonth: '2026-08',
    });
    await setDoc(doc(db, 'groups', 'g-1'), {
      orgId: ORG_A, groupName: '가반', yearMonth: '2026-08', beneficiaryIds: [BEN],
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

describe('삭제 가드 — 보존 대상 집계 조회', () => {
  it('기관 관리자는 orgId + beneficiaryId 로 활동기록 건수를 셀 수 있다', async () => {
    await seed({ beneficiaries: 'write' });
    const db = authed(env, ADMIN_A.uid, ADMIN_A.claims).firestore();
    await assertSucceeds(
      getCountFromServer(
        query(collection(db, 'activityRecords'), where('orgId', '==', ORG_A), where('beneficiaryId', '==', BEN)),
      ),
    );
  });

  it('직원도 같은 집계를 할 수 있다 — 읽기는 기관 구성원이면 된다', async () => {
    await seed({ beneficiaries: 'write' });
    const db = authed(env, EMP_A.uid, EMP_A.claims).firestore();
    await assertSucceeds(
      getCountFromServer(
        query(collection(db, 'activityPlans'), where('orgId', '==', ORG_A), where('clientId', '==', BEN)),
      ),
    );
  });

  it('기관 필터 없이 집계하면 거부된다 — 가드가 orgId 를 반드시 걸어야 하는 이유', async () => {
    await seed({ beneficiaries: 'write' });
    const db = authed(env, ADMIN_A.uid, ADMIN_A.claims).firestore();
    await assertFails(
      getCountFromServer(query(collection(db, 'activityRecords'), where('beneficiaryId', '==', BEN))),
    );
  });

  it('다른 기관 관리자는 집계할 수 없다', async () => {
    await seed({ beneficiaries: 'write' });
    const db = authed(env, ADMIN_B.uid, ADMIN_B.claims).firestore();
    await assertFails(
      getCountFromServer(
        query(collection(db, 'activityRecords'), where('orgId', '==', ORG_A), where('beneficiaryId', '==', BEN)),
      ),
    );
  });
});

describe('삭제 가드 — 참조 정리 대상 조회', () => {
  it('기관 관리자는 정리 대상 반별 매칭을 조회할 수 있다', async () => {
    await seed({ beneficiaries: 'write' });
    const db = authed(env, ADMIN_A.uid, ADMIN_A.claims).firestore();
    await assertSucceeds(
      getDocs(
        query(
          collection(db, 'classMatchings'),
          where('organizationId', '==', ORG_A),
          where('beneficiaryId', '==', BEN),
        ),
      ),
    );
  });

  it('반 편성은 기관 단위로만 조회한다 — 복합 인덱스 없이도 rules 를 통과한다', async () => {
    await seed({ beneficiaries: 'write' });
    const db = authed(env, ADMIN_A.uid, ADMIN_A.claims).firestore();
    await assertSucceeds(getDocs(query(collection(db, 'groups'), where('orgId', '==', ORG_A))));
  });
});

describe('삭제 가드 — 캐스케이드 쓰기 권한', () => {
  it('기관 관리자는 반별 매칭·월별 활동정보를 지우고 반 편성을 수정할 수 있다', async () => {
    await seed({ beneficiaries: 'write' });
    const db = authed(env, ADMIN_A.uid, ADMIN_A.claims).firestore();

    await assertSucceeds(deleteDoc(doc(db, 'classMatchings', 'cm-1')));
    await assertSucceeds(deleteDoc(doc(db, 'beneficiaryMonthlyActivities', 'bma-1')));
    await assertSucceeds(updateDoc(doc(db, 'groups', 'g-1'), { beneficiaryIds: [] }));
    await assertSucceeds(deleteDoc(doc(db, 'beneficiaries', BEN)));
  });

  it('이용자 관리 권한만 위임받은 직원은 반별 매칭을 지울 수 없다 — 가드가 여기서 멈춰야 한다', async () => {
    await seed({ beneficiaries: 'write' }); // classMatching 권한 없음
    const db = authed(env, EMP_A.uid, EMP_A.claims).firestore();

    // 이용자 자체는 지울 수 있는데
    await assertSucceeds(deleteDoc(doc(db, 'beneficiaryMonthlyActivities', 'bma-1')));
    // 반 배정은 못 지운다 → 순서상 여기서 실패하므로 이용자는 살아남는다
    await assertFails(deleteDoc(doc(db, 'classMatchings', 'cm-1')));
  });

  it('반별 매칭 권한까지 위임받은 직원은 정리할 수 있다', async () => {
    await seed({ beneficiaries: 'write', classMatching: 'write' });
    const db = authed(env, EMP_A.uid, EMP_A.claims).firestore();
    await assertSucceeds(deleteDoc(doc(db, 'classMatchings', 'cm-1')));
  });

  it('다른 기관 관리자는 정리할 수 없다', async () => {
    await seed({ beneficiaries: 'write' });
    const db = authed(env, ADMIN_B.uid, ADMIN_B.claims).firestore();
    await assertFails(deleteDoc(doc(db, 'classMatchings', 'cm-1')));
  });
});
