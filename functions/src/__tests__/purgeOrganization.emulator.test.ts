/**
 * purgeOrganizationData 통합 테스트 — 실제 Firestore·Auth 에뮬레이터.
 *
 * 영구 삭제는 되돌릴 수 없으므로 "무엇을 지우고 무엇을 남기는가"를 실제 저장소로 고정한다.
 *   - 대상 기관: 업무 컬렉션 전부(하위 컬렉션 포함)·사용자 문서·로그인 계정·Storage 경로·대시보드 캐시·
 *     기관 문서(하위 설정 포함)를 지운다.
 *   - 남긴다: 결제 기록(orders·payments), 다른 기관의 모든 데이터, 소속 superAdmin 계정(연결만 끊음).
 * Storage 는 이 에뮬레이터 세트(auth·firestore)에 없으므로 deleteFiles 호출을 기록하는 가짜를 쓴다.
 */
import { initializeTestApp, getTestFirestore, cleanupAll, clearFirestoreData, clearAuthUsers } from "./emulator.setup";
import { getAuth } from "firebase-admin/auth";
import {
    purgeOrganizationData,
    ORG_ID_COLLECTIONS,
    ORGANIZATION_ID_COLLECTIONS,
    RETAINED_COLLECTIONS,
} from "../utils/purgeOrganization";

const GONE = "org-gone";
const KEEP = "org-keep";

describe("Integration Test: purgeOrganizationData", () => {
    let db: FirebaseFirestore.Firestore;
    let storagePrefixes: string[];

    const deps = () => ({
        db,
        storage: { deleteFiles: async ({ prefix }: { prefix: string }) => { storagePrefixes.push(prefix); } },
        deleteAuthUsers: async (uids: string[]) => {
            const result = await getAuth().deleteUsers(uids);
            const real = result.errors.filter((e) => e.error.code !== "auth/user-not-found");
            if (real.length) throw new Error(real[0].error.message);
        },
    });

    const exists = async (path: string) => (await db.doc(path).get()).exists;
    const authExists = async (uid: string) => getAuth().getUser(uid).then(() => true, () => false);

    /** 두 기관에 같은 모양의 데이터를 심는다 */
    async function seedOrg(orgId: string, prefix: string) {
        await db.doc(`organizations/${orgId}`).set({ name: orgId, status: "withdrawn" });
        await db.doc(`organizations/${orgId}/customHolidays/h1`).set({ date: "2026-01-01" });
        await db.doc(`organizations/${orgId}/preRegistered/p1`).set({ email: `${prefix}@x.kr` });
        for (const col of ORG_ID_COLLECTIONS) {
            await db.doc(`${col}/${prefix}-${col}`).set({ orgId, name: `${prefix} ${col}` });
        }
        // 하위 컬렉션까지 지우는지 — 이용자 시간 이력
        await db.doc(`beneficiaries/${prefix}-beneficiaries/hourHistories/2026-01`).set({ orgId, hours: 10 });
        for (const col of ORGANIZATION_ID_COLLECTIONS) {
            await db.doc(`${col}/${prefix}-${col}`).set({ organizationId: orgId });
        }
        await db.doc(`users/${prefix}-admin`).set({ organizationId: orgId, role: "admin" });
        await db.doc(`users/${prefix}-emp`).set({ organizationId: orgId, role: "employee" });
        await db.doc(`favorites/${prefix}-fav`).set({ userId: `${prefix}-emp` });
        await db.doc(`system/dashboardStats_${orgId}`).set({ total: 1 });
        for (const col of RETAINED_COLLECTIONS) {
            await db.doc(`${col}/${prefix}-${col}`).set({ orgId, amount: 10000 });
        }
        for (const uid of [`${prefix}-admin`, `${prefix}-emp`]) {
            await getAuth().createUser({ uid, email: `${uid}@x.kr` });
        }
    }

    beforeAll(() => {
        initializeTestApp();
        db = getTestFirestore();
    });

    beforeEach(async () => {
        await clearFirestoreData();
        await clearAuthUsers();
        storagePrefixes = [];
        await seedOrg(GONE, "g");
        await seedOrg(KEEP, "k");
    });

    afterAll(async () => {
        await cleanupAll();
    });

    it("대상 기관의 업무 데이터를 하위 컬렉션까지 모두 지운다", async () => {
        await purgeOrganizationData(GONE, deps());

        for (const col of [...ORG_ID_COLLECTIONS, ...ORGANIZATION_ID_COLLECTIONS]) {
            expect(await exists(`${col}/g-${col}`)).toBe(false);
        }
        expect(await exists("beneficiaries/g-beneficiaries/hourHistories/2026-01")).toBe(false);
        expect(await exists("favorites/g-fav")).toBe(false);
        expect(await exists(`system/dashboardStats_${GONE}`)).toBe(false);
    });

    it("기관 문서와 하위 설정 컬렉션을 지운다", async () => {
        await purgeOrganizationData(GONE, deps());

        expect(await exists(`organizations/${GONE}`)).toBe(false);
        expect(await exists(`organizations/${GONE}/customHolidays/h1`)).toBe(false);
        expect(await exists(`organizations/${GONE}/preRegistered/p1`)).toBe(false);
    });

    it("소속 사용자 문서와 로그인 계정을 지운다", async () => {
        const report = await purgeOrganizationData(GONE, deps());

        expect(await exists("users/g-admin")).toBe(false);
        expect(await exists("users/g-emp")).toBe(false);
        expect(await authExists("g-admin")).toBe(false);
        expect(await authExists("g-emp")).toBe(false);
        expect(report.deletedAuthUsers).toBe(2);
    });

    it("Storage 의 기관 폴더와 소속 사용자의 의견 첨부 폴더를 지운다", async () => {
        await purgeOrganizationData(GONE, deps());

        expect(storagePrefixes.sort()).toEqual(
            [`organizations/${GONE}/`, "feedbacks/g-admin/", "feedbacks/g-emp/"].sort(),
        );
    });

    it("결제 기록(orders·payments)은 남긴다", async () => {
        await purgeOrganizationData(GONE, deps());

        for (const col of RETAINED_COLLECTIONS) {
            expect(await exists(`${col}/g-${col}`)).toBe(true);
        }
    });

    it("다른 기관의 데이터·계정은 하나도 건드리지 않는다", async () => {
        await purgeOrganizationData(GONE, deps());

        expect(await exists(`organizations/${KEEP}`)).toBe(true);
        expect(await exists(`organizations/${KEEP}/customHolidays/h1`)).toBe(true);
        for (const col of [...ORG_ID_COLLECTIONS, ...ORGANIZATION_ID_COLLECTIONS]) {
            expect(await exists(`${col}/k-${col}`)).toBe(true);
        }
        expect(await exists("beneficiaries/k-beneficiaries/hourHistories/2026-01")).toBe(true);
        expect(await exists("users/k-admin")).toBe(true);
        expect(await exists("favorites/k-fav")).toBe(true);
        expect(await authExists("k-emp")).toBe(true);
        expect(storagePrefixes.some((p) => p.includes(KEEP) || p.includes("/k-"))).toBe(false);
    });

    it("소속으로 잡힌 superAdmin 계정은 지우지 않고 기관 연결만 끊는다", async () => {
        await db.doc("users/super-1").set({ organizationId: GONE, role: "superAdmin" });
        await getAuth().createUser({ uid: "super-1", email: "super@x.kr" });

        const report = await purgeOrganizationData(GONE, deps());

        const snap = await db.doc("users/super-1").get();
        expect(snap.exists).toBe(true);
        expect(snap.data()?.organizationId).toBeUndefined();
        expect(await authExists("super-1")).toBe(true);
        expect(report.keptSuperAdmins).toBe(1);
    });

    it("중간에 실패해도 기관 문서는 남아 재실행으로 이어서 지울 수 있다 (멱등)", async () => {
        const failing = {
            ...deps(),
            deleteAuthUsers: async () => { throw new Error("auth down"); },
        };
        await expect(purgeOrganizationData(GONE, failing)).rejects.toThrow("auth down");
        // 로그인 계정 단계에서 실패 — 기관 문서는 마지막 단계라 아직 남아 있다
        expect(await exists(`organizations/${GONE}`)).toBe(true);

        await purgeOrganizationData(GONE, deps());

        expect(await exists(`organizations/${GONE}`)).toBe(false);
        expect(await authExists("g-emp")).toBe(false);
    });

    it("잘못된 기관 ID(빈 값·경로 문자)는 아무것도 지우지 않고 거부한다", async () => {
        await expect(purgeOrganizationData("", deps())).rejects.toThrow();
        await expect(purgeOrganizationData("a/b", deps())).rejects.toThrow();
        expect(await exists(`organizations/${GONE}`)).toBe(true);
    });
});
