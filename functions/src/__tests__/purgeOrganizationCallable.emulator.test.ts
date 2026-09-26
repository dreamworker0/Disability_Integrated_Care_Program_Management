/**
 * purgeOrganization(onCall) 안전장치 통합 테스트 — 실제 Firestore 에뮬레이터.
 *
 * 삭제 자체(purgeOrganizationData)는 purgeOrganization.emulator.test.ts 가 검증하므로 여기서는
 * 가짜로 바꾸고, **누가·어떤 기관에** 부를 수 있는지만 고정한다.
 *   - superAdmin(users 문서 기준)만 호출 가능
 *   - 대상 기관은 status 가 deleted/withdrawn 이어야 함 (운영 중인 기관을 실수로 지우지 않게)
 */
import { initializeTestApp, getTestFirestore, cleanupAll, clearFirestoreData } from "./emulator.setup";
import fft from "firebase-functions-test";

const purgeMock = jest.fn();
jest.mock("../utils/purgeOrganization", () => ({
    purgeOrganizationData: (...args: unknown[]) => purgeMock(...args),
    defaultPurgeDeps: () => ({}),
}));

import { purgeOrganization } from "../api/purgeOrganization";

const testEnv = fft({ projectId: "demo-vehicle-log" });
const wrapped = testEnv.wrap(purgeOrganization);

describe("Integration Test: purgeOrganization callable", () => {
    let db: FirebaseFirestore.Firestore;

    const call = (uid: string | null, data: unknown) =>
        wrapped({
            data,
            ...(uid ? { auth: { uid, token: {} as never } } : {}),
        } as never);

    beforeAll(() => {
        initializeTestApp();
        db = getTestFirestore();
    });

    beforeEach(async () => {
        await clearFirestoreData();
        purgeMock.mockReset();
        purgeMock.mockResolvedValue({ orgId: "x", deletedDocs: 3, deletedAuthUsers: 1, keptSuperAdmins: 0 });
        await db.doc("users/super-1").set({ role: "superAdmin" });
        await db.doc("users/admin-1").set({ role: "admin", organizationId: "org-w" });
        await db.doc("organizations/org-w").set({ name: "탈퇴기관", status: "withdrawn" });
        await db.doc("organizations/org-d").set({ name: "삭제기관", status: "deleted" });
        await db.doc("organizations/org-live").set({ name: "운영기관", status: "approved" });
    });

    afterAll(async () => {
        await cleanupAll();
        testEnv.cleanup();
    });

    it("superAdmin 은 탈퇴·삭제 상태 기관을 영구 삭제할 수 있다", async () => {
        await expect(call("super-1", { orgId: "org-w" })).resolves.toMatchObject({ success: true });
        await expect(call("super-1", { orgId: "org-d" })).resolves.toMatchObject({ success: true });
        expect(purgeMock.mock.calls.map((c) => c[0])).toEqual(["org-w", "org-d"]);
    });

    it("운영 중인 기관은 superAdmin 이어도 거부한다", async () => {
        await expect(call("super-1", { orgId: "org-live" })).rejects.toMatchObject({ code: "failed-precondition" });
        expect(purgeMock).not.toHaveBeenCalled();
    });

    it("기관 admin(자기 기관이어도)·비로그인은 거부한다", async () => {
        await expect(call("admin-1", { orgId: "org-w" })).rejects.toMatchObject({ code: "permission-denied" });
        await expect(call(null, { orgId: "org-w" })).rejects.toMatchObject({ code: "unauthenticated" });
        expect(purgeMock).not.toHaveBeenCalled();
    });

    it("없는 기관·잘못된 ID 는 거부한다", async () => {
        await expect(call("super-1", { orgId: "nope" })).rejects.toMatchObject({ code: "not-found" });
        await expect(call("super-1", { orgId: "" })).rejects.toMatchObject({ code: "invalid-argument" });
        await expect(call("super-1", { orgId: "a/b" })).rejects.toMatchObject({ code: "invalid-argument" });
        expect(purgeMock).not.toHaveBeenCalled();
    });

    it("삭제 중 오류는 internal 로 알리고 내부 메시지를 노출하지 않는다", async () => {
        purgeMock.mockRejectedValueOnce(new Error("secret internal detail"));
        await expect(call("super-1", { orgId: "org-w" })).rejects.toMatchObject({ code: "internal" });
    });
});
