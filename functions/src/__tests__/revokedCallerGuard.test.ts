/**
 * 관리 콜러블의 호출자 재직 상태 확인(assertCallerActive) + 기관 탈퇴의 superAdmin 보존.
 *
 * 관리 함수들은 호출자 권한을 claims 가 아니라 users 문서의 role 로 판정한다. 비활성·퇴사 처리는
 * claims 만 비우고 문서의 role 은 남기므로, 문서만 보던 함수에서는 퇴사한 admin 이 여전히 admin 이었다.
 * withdrawOrganization 은 그 기관 users 를 역할 무관 전부 지워, 소속으로 잡힌 superAdmin 의 계정까지
 * 지우고 접근을 회수했다.
 */
type Handler = (request: unknown) => Promise<unknown>;
type DocData = Record<string, unknown>;

jest.mock("firebase-functions/v2/https", () => ({
    ...jest.requireActual("firebase-functions/v2/https"),
    onCall: (_opts: unknown, handler: Handler) => handler,
}));

// ── 가짜 Firestore: 컬렉션별 문서 맵 + == 쿼리 + 배치 ─────────────────────
const mockStore = new Map<string, Map<string, DocData>>();
const mockBatchOps: { op: "delete" | "update"; path: string; data?: DocData }[] = [];

function mockRef(collection: string, id: string) {
    return {
        id,
        path: `${collection}/${id}`,
        get: async () => {
            const data = mockStore.get(collection)?.get(id);
            return { id, exists: data !== undefined, data: () => data };
        },
        update: async () => undefined,
    };
}

jest.mock("firebase-admin/firestore", () => ({
    getFirestore: () => ({
        collection: (name: string) => ({
            doc: (id: string) => mockRef(name, id),
            where: (field: string, _op: string, value: unknown) => ({
                get: async () => {
                    const docs = [...(mockStore.get(name)?.entries() ?? [])]
                        .filter(([, d]) => d[field] === value)
                        .map(([id, d]) => ({ id, ref: mockRef(name, id), data: () => d }));
                    return { docs, size: docs.length, empty: docs.length === 0 };
                },
            }),
        }),
        doc: (path: string) => {
            const [c, id] = path.split("/");
            return mockRef(c, id);
        },
        batch: () => ({
            delete: (ref: { path: string }) => mockBatchOps.push({ op: "delete", path: ref.path }),
            update: (ref: { path: string }, data: DocData) => mockBatchOps.push({ op: "update", path: ref.path, data }),
            commit: async () => undefined,
        }),
    }),
    FieldValue: { serverTimestamp: () => "SERVER_TS", delete: () => "DELETE" },
}));

const mockRevokeMany = jest.fn().mockResolvedValue(undefined);
const mockRevokeOne = jest.fn().mockResolvedValue(undefined);
jest.mock("../utils/authRevocation", () => ({
    revokeManyUserAccess: (...a: unknown[]) => mockRevokeMany(...a),
    revokeUserAccess: (...a: unknown[]) => mockRevokeOne(...a),
}));
jest.mock("../utils/rateLimit", () => ({ checkRateLimitByUid: jest.fn().mockResolvedValue(undefined) }));
const mockPushToOrg = jest.fn().mockResolvedValue(undefined);
jest.mock("../utils/sendNotification", () => ({
    sendPushToOrg: (...a: unknown[]) => mockPushToOrg(...a),
    createInAppNotificationForOrg: jest.fn().mockResolvedValue(undefined),
}));
const mockPurge = jest.fn().mockResolvedValue({ deletedDocs: 0 });
jest.mock("../utils/purgeOrganization", () => ({
    defaultPurgeDeps: () => ({}),
    purgeOrganizationData: (...a: unknown[]) => mockPurge(...a),
}));
const mockComputeAll = jest.fn().mockResolvedValue(undefined);
jest.mock("../caching/computeDashboardStats", () => ({
    computeAllDashboardStats: (...a: unknown[]) => mockComputeAll(...a),
}));
jest.mock("../utils/helpers", () => ({ log: jest.fn() }));
// reactivateUser 는 모듈 상단이 아니라 핸들러 안에서 getAuth() 를 부른다 — 기본 앱 없이도 돌게 한다.
jest.mock("firebase-admin/auth", () => ({
    getAuth: () => ({ updateUser: jest.fn(), setCustomUserClaims: jest.fn() }),
}));

import { HttpsError } from "firebase-functions/v2/https";
import { assertCallerActive } from "../utils/callerGuard";
import { withdrawOrganization } from "../api/withdrawOrganization";
import { disableUser } from "../api/disableUser";
import { reactivateUser } from "../api/reactivateUser";
import { purgeOrganization } from "../api/purgeOrganization";
import { refreshDashboardStats } from "../caching/refreshDashboardStats";
import { sendAdminNotice } from "../utils/sendAdminNotice";

function seed(collection: string, id: string, data: DocData) {
    if (!mockStore.has(collection)) mockStore.set(collection, new Map());
    mockStore.get(collection)!.set(id, data);
}

async function codeOf(p: Promise<unknown>): Promise<string> {
    try {
        await p;
        return "NO_ERROR";
    } catch (err) {
        return (err as { code?: string }).code ?? "UNKNOWN";
    }
}

const req = (uid: string, data: DocData) => ({ auth: { uid, token: {} }, data });

beforeEach(() => {
    mockStore.clear();
    mockBatchOps.length = 0;
    jest.clearAllMocks();
    jest.spyOn(console, "log").mockImplementation(() => undefined);
    jest.spyOn(console, "error").mockImplementation(() => undefined);
});

afterEach(() => jest.restoreAllMocks());

describe("assertCallerActive", () => {
    it.each(["disabled", "resigned"])("%s 이면 permission-denied", (status) => {
        expect(() => assertCallerActive({ status })).toThrow(HttpsError);
    });

    it.each([undefined, "active", "on_leave"])("%s 이면 통과", (status) => {
        expect(() => assertCallerActive({ status })).not.toThrow();
    });

    it("문서가 없으면 판단을 role 확인에 맡긴다(통과)", () => {
        expect(() => assertCallerActive(undefined)).not.toThrow();
    });
});

describe("withdrawOrganization", () => {
    const call = withdrawOrganization as unknown as Handler;

    beforeEach(() => {
        seed("organizations", "org-1", { status: "approved" });
        seed("users", "admin-1", { role: "admin", organizationId: "org-1", status: "active" });
        seed("users", "emp-1", { role: "employee", organizationId: "org-1" });
        seed("users", "super-1", { role: "superAdmin", organizationId: "org-1" });
    });

    it("소속 superAdmin 은 지우지도 접근을 회수하지도 않고 organizationId 만 끊는다", async () => {
        await call(req("admin-1", { reason: "기타" }));

        const deleted = mockBatchOps.filter((o) => o.op === "delete").map((o) => o.path);
        expect(deleted.sort()).toEqual(["users/admin-1", "users/emp-1"]);
        expect(mockBatchOps).toContainEqual({ op: "update", path: "users/super-1", data: { organizationId: null } });

        const revoked = mockRevokeMany.mock.calls[0][0] as string[];
        expect(revoked.sort()).toEqual(["admin-1", "emp-1"]);
        expect(revoked).not.toContain("super-1");
    });

    it("퇴사 처리된 admin 은 탈퇴시킬 수 없다", async () => {
        seed("users", "admin-1", { role: "admin", organizationId: "org-1", status: "resigned" });

        expect(await codeOf(call(req("admin-1", { reason: "기타" })))).toBe("permission-denied");
        expect(mockBatchOps).toHaveLength(0);
        expect(mockRevokeMany).not.toHaveBeenCalled();
    });
});

describe("관리 콜러블 — 비활성·퇴사 호출자 거부", () => {
    it("disableUser: 비활성 admin 은 직원을 비활성화할 수 없다", async () => {
        seed("users", "admin-1", { role: "admin", organizationId: "org-1", status: "disabled" });
        seed("users", "emp-1", { role: "employee", organizationId: "org-1" });

        const code = await codeOf((disableUser as unknown as Handler)(req("admin-1", { uid: "emp-1" })));
        expect(code).toBe("permission-denied");
        expect(mockRevokeOne).not.toHaveBeenCalled();
    });

    it("reactivateUser: 퇴사 admin 은 재활성화할 수 없다", async () => {
        seed("users", "admin-1", { role: "admin", organizationId: "org-1", status: "resigned" });
        seed("users", "emp-1", { role: "employee", organizationId: "org-1", status: "disabled" });

        const code = await codeOf((reactivateUser as unknown as Handler)(req("admin-1", { uid: "emp-1" })));
        expect(code).toBe("permission-denied");
    });

    it("purgeOrganization: 비활성 superAdmin 은 영구 삭제할 수 없다", async () => {
        seed("users", "super-1", { role: "superAdmin", status: "disabled" });
        seed("organizations", "org-1", { status: "deleted" });

        const code = await codeOf((purgeOrganization as unknown as Handler)(req("super-1", { orgId: "org-1" })));
        expect(code).toBe("permission-denied");
        expect(mockPurge).not.toHaveBeenCalled();
    });

    it("refreshDashboardStats: 퇴사 superAdmin 은 재계산을 일으킬 수 없다", async () => {
        seed("users", "super-1", { role: "superAdmin", status: "resigned" });

        const code = await codeOf((refreshDashboardStats as unknown as Handler)(req("super-1", {})));
        expect(code).toBe("permission-denied");
        expect(mockComputeAll).not.toHaveBeenCalled();
    });

    it("sendAdminNotice: 퇴사 직원은 기관 공지를 보낼 수 없다", async () => {
        seed("users", "emp-1", { role: "employee", organizationId: "org-1", status: "resigned" });

        const code = await codeOf(
            (sendAdminNotice as unknown as Handler)(req("emp-1", { orgId: "org-1", title: "t", message: "m" })),
        );
        expect(code).toBe("permission-denied");
        expect(mockPushToOrg).not.toHaveBeenCalled();
    });

    it("sendAdminNotice: 재직 중 직원은 그대로 보낼 수 있다(역할 범위는 바꾸지 않았다)", async () => {
        seed("users", "emp-1", { role: "employee", organizationId: "org-1", status: "active" });

        await (sendAdminNotice as unknown as Handler)(req("emp-1", { orgId: "org-1", title: "t", message: "m" }));
        expect(mockPushToOrg).toHaveBeenCalledTimes(1);
    });
});
