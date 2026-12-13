/**
 * Storage rules 테스트.
 *
 * 이 테스트가 생기기 전에는 storage.rules 가 바뀌어도 pre-push·CI 가 Firestore 스위트만 돌리고
 * 통과를 표시했다 — Storage 규칙은 사실상 검증 없이 나갔다(2026-09-26).
 */
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';
import {
  assertFails,
  assertSucceeds,
  RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import {
  ADMIN_A,
  ADMIN_B,
  EMP_A,
  EMP_B,
  ORG_A,
  SUPER,
  authed,
  createStorageTestEnv,
} from './setup';

let env: RulesTestEnvironment;

const bytes = (n = 1024) => new Uint8Array(n);
const CERT = `organizations/${ORG_A}/uniqueNumberImage.jpg`;
const FEEDBACK_NAME = '1727000000000_0.jpg';

// clearStorage 가 테스트 사이에 파일을 확실히 비우지 않는다(실측). 새 파일 생성만 허용(resource == null)하는
// 규칙이라 남은 파일이 판정을 바꿀 수 있으므로, 업로드마다 고유한 FeedbackForm 형식 이름을 쓴다.
let seq = 0;
const freshName = () => `${1727000000000 + ++seq}_0.jpg`;

/** compat UploadTask 는 thenable 이라 assert* 에 넘기려면 Promise 로 감싼다. */
const put = (ctx: ReturnType<typeof authed>, path: string, data: Uint8Array, contentType: string) =>
  Promise.resolve(ctx.storage().ref(path).put(data, { contentType }));

const seedFile = async (path: string) => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await ctx.storage().ref(path).put(bytes(), { contentType: 'image/jpeg' });
  });
};

beforeAll(async () => {
  env = await createStorageTestEnv();
});

afterAll(async () => {
  await env?.cleanup();
});

beforeEach(async () => {
  await env.clearStorage();
});

describe('storage — organizations/{orgId}/** (고유번호증: 서버 전용)', () => {
  // 직원이 OCR 심사 근거인 고유번호증을 덮어쓸 수 있던 구멍
  it('employee CANNOT overwrite the org certificate', async () => {
    await seedFile(CERT);
    await assertFails(put(authed(env, EMP_A.uid, EMP_A.claims), CERT, bytes(), 'image/jpeg'));
  });

  it('org admin and superAdmin CANNOT write either (Admin SDK only)', async () => {
    await assertFails(put(authed(env, ADMIN_A.uid, ADMIN_A.claims), CERT, bytes(), 'image/jpeg'));
    await assertFails(put(authed(env, SUPER.uid, SUPER.claims), CERT, bytes(), 'image/jpeg'));
  });

  it('nobody can host arbitrary files under an org path', async () => {
    const emp = authed(env, EMP_A.uid, EMP_A.claims);
    await assertFails(put(emp, `organizations/${ORG_A}/evil.html`, bytes(), 'text/html'));
    await assertFails(put(emp, `organizations/${ORG_A}/a/b/c.png`, bytes(), 'image/png'));
  });

  it('delete is denied for everyone except the server', async () => {
    await seedFile(CERT);
    const admin = authed(env, ADMIN_A.uid, ADMIN_A.claims);
    await assertFails(Promise.resolve(admin.storage().ref(CERT).delete()));
  });

  it('superAdmin and own-org admin can read; employee and other-org admin cannot', async () => {
    await seedFile(CERT);
    const read = (ctx: ReturnType<typeof authed>) => Promise.resolve(ctx.storage().ref(CERT).getMetadata());
    await assertSucceeds(read(authed(env, SUPER.uid, SUPER.claims)));
    await assertSucceeds(read(authed(env, ADMIN_A.uid, ADMIN_A.claims)));
    await assertFails(read(authed(env, EMP_A.uid, EMP_A.claims)));
    await assertFails(read(authed(env, ADMIN_B.uid, ADMIN_B.claims)));
  });
});

describe('storage — feedbacks/{uid}/{fileName} (의견 보내기 첨부)', () => {
  const path = (uid: string, name = freshName()) => `feedbacks/${uid}/${name}`;

  it('user can upload a feedback image to own folder (FeedbackForm path)', async () => {
    await assertSucceeds(put(authed(env, EMP_A.uid, EMP_A.claims), path(EMP_A.uid), bytes(), 'image/jpeg'));
  });

  // 압축 실패 시 FeedbackForm 은 원본을 그대로 올린다 — HEIC 등도 막으면 안 된다.
  it('non-JPEG image content types are still accepted (compression fallback)', async () => {
    await assertSucceeds(
      put(authed(env, EMP_A.uid, EMP_A.claims), path(EMP_A.uid), bytes(), 'image/heic'),
    );
  });

  it('user CANNOT upload into another user folder', async () => {
    await assertFails(put(authed(env, EMP_B.uid, EMP_B.claims), path(EMP_A.uid), bytes(), 'image/jpeg'));
  });

  it('overwrite and delete are denied', async () => {
    const existing = path(EMP_A.uid);
    await seedFile(existing);
    const emp = authed(env, EMP_A.uid, EMP_A.claims);
    await assertFails(put(emp, existing, bytes(), 'image/jpeg'));
    await assertFails(Promise.resolve(emp.storage().ref(existing).delete()));
  });

  it('rejects oversized files, non-images and unexpected file names', async () => {
    const emp = authed(env, EMP_A.uid, EMP_A.claims);
    await assertFails(put(emp, path(EMP_A.uid), bytes(5 * 1024 * 1024), 'image/jpeg'));
    await assertFails(put(emp, path(EMP_A.uid), bytes(), 'text/plain'));
    await assertFails(put(emp, path(EMP_A.uid, 'x.png'), bytes(), 'image/png'));
    // 번호는 0~4 (의견 한 건의 첨부 상한 5장)
    await assertSucceeds(put(emp, path(EMP_A.uid, '1727000009999_4.jpg'), bytes(), 'image/jpeg'));
    await assertFails(put(emp, path(EMP_A.uid, '1727000009999_5.jpg'), bytes(), 'image/jpeg'));
    await assertFails(put(emp, path(EMP_A.uid, '1727000009999_10.jpg'), bytes(), 'image/jpeg'));
  });

  it('only the owner and superAdmin can read', async () => {
    const existing = path(EMP_A.uid);
    await seedFile(existing);
    const read = (ctx: ReturnType<typeof authed>) =>
      Promise.resolve(ctx.storage().ref(existing).getMetadata());
    await assertSucceeds(read(authed(env, EMP_A.uid, EMP_A.claims)));
    await assertSucceeds(read(authed(env, SUPER.uid, SUPER.claims)));
    await assertFails(read(authed(env, EMP_B.uid, EMP_B.claims)));
  });

  it('the removed ocr-report path is denied', async () => {
    await assertFails(
      put(authed(env, EMP_A.uid, EMP_A.claims), `feedbacks/ocr-report/${EMP_A.uid}/${FEEDBACK_NAME}`, bytes(), 'image/jpeg'),
    );
  });
});
