/**
 * 서버가 쓰는 최상위 컬렉션 — orders · payments · system.
 *
 *  - orders: createOrder·confirmPayment(Admin SDK)만 쓴다. 클라이언트가 쓸 수 있으면 확정 금액(amount)이나
 *    상태(PAID)를 고쳐 금액 위변조·중복 승인 방어가 무너진다. 읽기는 주문자 본인과 superAdmin 만.
 *  - payments: 결제 내역. 읽기는 본인(getUserPayments 의 uid 쿼리)과 superAdmin, 쓰기는 superAdmin 만.
 *  - system: 공휴일(holidays)만 로그인 사용자에게 열고, 나머지(플랫폼 대시보드 집계 등)는 superAdmin 만 읽는다.
 *    쓰기는 아무도 — Cloud Functions 전용.
 */
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';
import {
  assertFails,
  assertSucceeds,
  RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  orderBy,
  query,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { ADMIN_A, ADMIN_B, EMP_A, SUPER, anon, authed, createTestEnv } from './setup';

let env: RulesTestEnvironment;

beforeAll(async () => {
  env = await createTestEnv();
});

afterAll(async () => {
  await env?.cleanup();
});

const ORDER = {
  orderId: 'order-1',
  uid: ADMIN_A.uid,
  orgId: 'org-A',
  amount: 15000,
  beneficiaryCount: 3,
  unitPrice: 5000,
  orderName: '이용료',
  status: 'PENDING',
  expiresAt: Date.now() + 15 * 60 * 1000,
};

const PAYMENT = {
  paymentKey: 'pk-1',
  orderId: 'order-1',
  totalAmount: 15000,
  method: '카드',
  status: 'DONE',
  uid: ADMIN_A.uid,
  createdAt: new Date('2026-11-01T00:00:00Z'),
};

beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, 'orders', 'order-1'), ORDER);
    await setDoc(doc(db, 'payments', 'order-1'), PAYMENT);
    await setDoc(doc(db, 'payments', 'order-b'), { ...PAYMENT, orderId: 'order-b', uid: ADMIN_B.uid });
    await setDoc(doc(db, 'system', 'holidays'), { 2026: ['2026-01-01'] });
    await setDoc(doc(db, 'system', 'dashboardStats'), { totalOrgs: 3 });
  });
});

describe('orders — 읽기는 주문자 본인·superAdmin 만', () => {
  it('주문자 본인은 자기 주문을 읽을 수 있다', async () => {
    const ctx = authed(env, ADMIN_A.uid, ADMIN_A.claims);
    await assertSucceeds(getDoc(doc(ctx.firestore(), 'orders', 'order-1')));
  });

  it('같은 기관 직원도 남의 주문은 읽을 수 없다', async () => {
    const ctx = authed(env, EMP_A.uid, EMP_A.claims);
    await assertFails(getDoc(doc(ctx.firestore(), 'orders', 'order-1')));
  });

  it('다른 기관 관리자는 읽을 수 없다', async () => {
    const ctx = authed(env, ADMIN_B.uid, ADMIN_B.claims);
    await assertFails(getDoc(doc(ctx.firestore(), 'orders', 'order-1')));
  });

  it('비로그인은 읽을 수 없다', async () => {
    await assertFails(getDoc(doc(anon(env).firestore(), 'orders', 'order-1')));
  });

  it('superAdmin 은 읽을 수 있다', async () => {
    const ctx = authed(env, SUPER.uid, SUPER.claims);
    await assertSucceeds(getDoc(doc(ctx.firestore(), 'orders', 'order-1')));
  });

  it('본인 uid 로 거른 목록은 되고, 거르지 않은 목록은 안 된다', async () => {
    const ctx = authed(env, ADMIN_A.uid, ADMIN_A.claims);
    await assertSucceeds(
      getDocs(query(collection(ctx.firestore(), 'orders'), where('uid', '==', ADMIN_A.uid))),
    );
    await assertFails(getDocs(collection(ctx.firestore(), 'orders')));
  });
});

describe('orders — 클라이언트 쓰기 전면 차단(금액·상태 위변조 방지)', () => {
  it('주문자 본인도 확정 금액을 고칠 수 없다', async () => {
    const ctx = authed(env, ADMIN_A.uid, ADMIN_A.claims);
    await assertFails(updateDoc(doc(ctx.firestore(), 'orders', 'order-1'), { amount: 100 }));
  });

  it('주문자 본인도 상태를 PAID 로 바꿀 수 없다', async () => {
    const ctx = authed(env, ADMIN_A.uid, ADMIN_A.claims);
    await assertFails(updateDoc(doc(ctx.firestore(), 'orders', 'order-1'), { status: 'PAID' }));
  });

  it('본인 uid 로도 주문을 직접 만들 수 없다', async () => {
    const ctx = authed(env, ADMIN_A.uid, ADMIN_A.claims);
    await assertFails(
      setDoc(doc(ctx.firestore(), 'orders', 'order-2'), { ...ORDER, orderId: 'order-2', amount: 1 }),
    );
  });

  it('주문자 본인도 지울 수 없다', async () => {
    const ctx = authed(env, ADMIN_A.uid, ADMIN_A.claims);
    await assertFails(deleteDoc(doc(ctx.firestore(), 'orders', 'order-1')));
  });

  it('superAdmin 도 클라이언트에서 쓸 수 없다', async () => {
    const ctx = authed(env, SUPER.uid, SUPER.claims);
    await assertFails(updateDoc(doc(ctx.firestore(), 'orders', 'order-1'), { status: 'PAID' }));
    await assertFails(setDoc(doc(ctx.firestore(), 'orders', 'order-3'), ORDER));
  });
});

describe('payments — 결제 내역', () => {
  it('본인 결제 내역 조회(getUserPayments 쿼리)는 된다', async () => {
    const ctx = authed(env, ADMIN_A.uid, ADMIN_A.claims);
    await assertSucceeds(
      getDocs(
        query(
          collection(ctx.firestore(), 'payments'),
          where('uid', '==', ADMIN_A.uid),
          orderBy('createdAt', 'desc'),
        ),
      ),
    );
  });

  it('남의 uid 로 거른 조회와 거르지 않은 목록은 안 된다', async () => {
    const ctx = authed(env, ADMIN_A.uid, ADMIN_A.claims);
    await assertFails(
      getDocs(query(collection(ctx.firestore(), 'payments'), where('uid', '==', ADMIN_B.uid))),
    );
    await assertFails(getDocs(collection(ctx.firestore(), 'payments')));
  });

  it('남의 결제 문서는 읽을 수 없다', async () => {
    const ctx = authed(env, ADMIN_A.uid, ADMIN_A.claims);
    await assertFails(getDoc(doc(ctx.firestore(), 'payments', 'order-b')));
  });

  it('비로그인은 읽을 수 없다', async () => {
    await assertFails(getDoc(doc(anon(env).firestore(), 'payments', 'order-1')));
  });

  it('superAdmin 은 전체 목록을 읽을 수 있다', async () => {
    const ctx = authed(env, SUPER.uid, SUPER.claims);
    await assertSucceeds(getDocs(collection(ctx.firestore(), 'payments')));
  });

  it('본인도 결제 내역을 만들거나 고치거나 지울 수 없다', async () => {
    const ctx = authed(env, ADMIN_A.uid, ADMIN_A.claims);
    await assertFails(
      setDoc(doc(ctx.firestore(), 'payments', 'fake'), { ...PAYMENT, orderId: 'fake' }),
    );
    await assertFails(updateDoc(doc(ctx.firestore(), 'payments', 'order-1'), { status: 'CANCELED' }));
    await assertFails(deleteDoc(doc(ctx.firestore(), 'payments', 'order-1')));
  });

  it('superAdmin 은 결제 내역을 고칠 수 있다(운영 보정)', async () => {
    const ctx = authed(env, SUPER.uid, SUPER.claims);
    await assertSucceeds(updateDoc(doc(ctx.firestore(), 'payments', 'order-1'), { status: 'CANCELED' }));
  });
});

describe('system — 공휴일만 로그인 사용자에게, 나머지는 superAdmin 읽기 전용', () => {
  it('로그인 사용자는 공휴일 문서를 읽을 수 있다', async () => {
    const ctx = authed(env, EMP_A.uid, EMP_A.claims);
    await assertSucceeds(getDoc(doc(ctx.firestore(), 'system', 'holidays')));
  });

  it('비로그인은 공휴일 문서도 읽을 수 없다', async () => {
    await assertFails(getDoc(doc(anon(env).firestore(), 'system', 'holidays')));
  });

  it('기관 관리자는 플랫폼 집계 문서를 읽을 수 없다', async () => {
    const ctx = authed(env, ADMIN_A.uid, ADMIN_A.claims);
    await assertFails(getDoc(doc(ctx.firestore(), 'system', 'dashboardStats')));
  });

  it('superAdmin 은 플랫폼 집계 문서를 읽을 수 있다', async () => {
    const ctx = authed(env, SUPER.uid, SUPER.claims);
    await assertSucceeds(getDoc(doc(ctx.firestore(), 'system', 'dashboardStats')));
  });

  it('로그인 사용자는 system 전체 목록을 읽을 수 없다', async () => {
    const ctx = authed(env, ADMIN_A.uid, ADMIN_A.claims);
    await assertFails(getDocs(collection(ctx.firestore(), 'system')));
  });

  it('superAdmin 도 클라이언트에서 쓸 수 없다', async () => {
    const ctx = authed(env, SUPER.uid, SUPER.claims);
    await assertFails(setDoc(doc(ctx.firestore(), 'system', 'holidays'), { 2026: [] }));
    await assertFails(updateDoc(doc(ctx.firestore(), 'system', 'dashboardStats'), { totalOrgs: 0 }));
    await assertFails(deleteDoc(doc(ctx.firestore(), 'system', 'dashboardStats')));
  });

  it('로그인 사용자는 공휴일 문서를 고칠 수 없다', async () => {
    const ctx = authed(env, ADMIN_A.uid, ADMIN_A.claims);
    await assertFails(setDoc(doc(ctx.firestore(), 'system', 'holidays'), { 2026: ['2026-12-31'] }));
  });
});
