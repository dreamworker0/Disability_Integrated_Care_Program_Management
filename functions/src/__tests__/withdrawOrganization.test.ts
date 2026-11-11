/**
 * withdrawOrganization — 기관 자진 탈퇴의 권한·상태 전이·정상 경로.
 *
 * superAdmin 보존과 퇴사 admin 거부는 revokedCallerGuard.test.ts 가 맡는다. 여기서는 그 밖의 경로를 고정한다.
 *   - 권한: 비로그인·사유 누락·admin 아님·기관 없음은 아무것도 지우지 않고 거부한다.
 *   - 대상 기관은 요청 값이 아니라 호출자 users 문서에서 도출한다(남의 기관 탈퇴 불가).
 *   - 상태 전이: approved 만 withdrawn 으로 바뀐다. 이미 탈퇴·삭제·대기 중인 기관은 거부(재탈퇴 불가).
 *   - 정상 경로: 같은 기관 구성원만 지우고, 탈퇴 사유·삭제 기준 시각(deletedAt)을 남긴 뒤 접근을 회수한다.
 *   - 커밋 실패 시 접근 회수를 하지 않는다(활성 기관 구성원을 잘못 잠그지 않게).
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
const mockCommitFail = { value: false };

function mockRef(collection: string, id: string) {
    return {
        id,
        path: `${collection}/${id}`,
        get: async () => {
            const data = mockStore.get(collection)?.get(id);
            return { id, exists: data !== undefined, data: () => data };
        },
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
        batch: () => {
            const ops: typeof mockBatchOps = [];
            return {
                delete: (ref: { path: string }) => ops.push({ op: "delete", path: ref.path }),
                update: (ref: { path: string }, data: DocData) => ops.push({ op: "update", path: ref.path, data }),
                commit: async () => {
                    if (mockCommitFail.value) throw new Error("ABORTED");
                    mockBatchOps.push(...ops);
                },
            };
        },
    }),
    FieldValue: { serverTimestamp: () => "SERVER_TS" },
}));

const mockRevokeMany = jest.fn().mockResolvedValue(undefined);
jest.mock("../utils/authRevocation", () => ({
    revokeManyUserAccess: (...a: unknown[]) => mockRevokeMany(...a),
}));

import { HttpsError } from "firebase-functions/v2/https";
import { withdrawOrganization } from "../api/withdrawOrganization";

const call = withdrawOrganization as unknown as Handler;

function seed(collection: string, id: string, data: DocData) {
    if (!mockStore.has(collection)) mockStore.set(collection, new Map());
    mockStore.get(collection)!.set(id, data);
}

async function codeOf(p: Promise<unknown>): Promise<string> {
    try {
        await p;
        return "NO_ERROR";
    } catch (err) {
        expect(err).toBeInstanceOf(HttpsError);
        return (err as HttpsError).code;
    }
}

const req = (uid: string | null, data: DocData) => ({ auth: uid ? { uid, token: {} } : undefined, data });

const orgUpdate = () => mockBatchOps.find((o) => o.op === "update" && o.path === "organizations/org-1");

beforeEach(() => {
    mockStore.clear();
    mockBatchOps.length = 0;
    mockCommitFail.value = false;
    jest.clearAllMocks();
    jest.spyOn(console, "log").mockImplementation(() => undefined);
    jest.spyOn(console, "error").mockImplementation(() => undefined);

    seed("organizations", "org-1", { status: "approved" });
    seed("organizations", "org-2", { status: "approved" });
    seed("users", "admin-1", { role: "admin", organizationId: "org-1", status: "active" });
    seed("users", "emp-1", { role: "employee", organizationId: "org-1" });
    seed("users", "emp-2", { role: "employee", organizationId: "org-1" });
    seed("users", "other-admin", { role: "admin", organizationId: "org-2" });
});

afterEach(() => jest.restoreAllMocks());

describe("withdrawOrganization — 권한·입력", () => {
    it("비로그인은 unauthenticated", async () => {
        expect(await codeOf(call(req(null, { reason: "기타" })))).toBe("unauthenticated");
        expect(mockBatchOps).toHaveLength(0);
    });

    it.each([
        ["사유 없음", {}],
        ["사유 빈 문자열", { reason: "" }],
        ["사유가 문자열이 아님", { reason: 3 }],
    ])("%s 이면 invalid-argument", async (_label, data) => {
        expect(await codeOf(call(req("admin-1", data)))).toBe("invalid-argument");
        expect(mockBatchOps).toHaveLength(0);
    });

    it("직원(employee)은 기관을 탈퇴시킬 수 없다", async () => {
        expect(await codeOf(call(req("emp-1", { reason: "기타" })))).toBe("permission-denied");
        expect(mockBatchOps).toHaveLength(0);
        expect(mockRevokeMany).not.toHaveBeenCalled();
    });

    it("users 문서가 없는 호출자는 permission-denied", async () => {
        expect(await codeOf(call(req("ghost", { reason: "기타" })))).toBe("permission-denied");
    });

    it("소속 기관이 없는 admin 은 permission-denied", async () => {
        seed("users", "admin-1", { role: "admin", organizationId: null, status: "active" });
        expect(await codeOf(call(req("admin-1", { reason: "기타" })))).toBe("permission-denied");
    });

    it("요청에 다른 기관 ID 를 넣어도 호출자 소속 기관만 탈퇴된다", async () => {
        await call(req("admin-1", { reason: "기타", orgId: "org-2", organizationId: "org-2" }));

        expect(mockBatchOps.some((o) => o.path === "organizations/org-2")).toBe(false);
        expect(mockBatchOps.some((o) => o.path === "users/other-admin")).toBe(false);
        expect(orgUpdate()).toBeDefined();
    });
});

describe("withdrawOrganization — 상태 전이", () => {
    it("기관 문서가 없으면 not-found", async () => {
        mockStore.get("organizations")!.delete("org-1");
        expect(await codeOf(call(req("admin-1", { reason: "기타" })))).toBe("not-found");
        expect(mockBatchOps).toHaveLength(0);
    });

    it.each(["pending", "withdrawn", "deleted", "rejected"])(
        "%s 상태 기관은 failed-precondition (approved 만 탈퇴 가능)",
        async (status) => {
            seed("organizations", "org-1", { status });
            expect(await codeOf(call(req("admin-1", { reason: "기타" })))).toBe("failed-precondition");
            expect(mockBatchOps).toHaveLength(0);
            expect(mockRevokeMany).not.toHaveBeenCalled();
        },
    );
});

describe("withdrawOrganization — 정상 경로", () => {
    it("기관을 withdrawn 으로 바꾸고 사유·삭제 기준 시각·처리자를 남긴다", async () => {
        const res = await call(req("admin-1", { reason: "서비스 불만족", reasonDetail: "기능 부족" }));

        expect(res).toEqual({ success: true, orgId: "org-1" });
        expect(orgUpdate()?.data).toEqual({
            status: "withdrawn",
            withdrawnAt: "SERVER_TS",
            deletedAt: "SERVER_TS",
            withdrawalReason: "서비스 불만족",
            withdrawalReasonDetail: "기능 부족",
            withdrawnBy: "admin-1",
        });
    });

    it("같은 기관 구성원(호출자 포함)만 지우고, 다른 기관 사용자는 건드리지 않는다", async () => {
        await call(req("admin-1", { reason: "기타" }));

        const deleted = mockBatchOps.filter((o) => o.op === "delete").map((o) => o.path).sort();
        expect(deleted).toEqual(["users/admin-1", "users/emp-1", "users/emp-2"]);
        expect(mockRevokeMany).toHaveBeenCalledTimes(1);
        expect((mockRevokeMany.mock.calls[0][0] as string[]).sort()).toEqual(["admin-1", "emp-1", "emp-2"]);
    });

    it("상세 사유는 1000자로 자르고, 문자열이 아니면 빈 값으로 저장한다", async () => {
        await call(req("admin-1", { reason: "기타", reasonDetail: "가".repeat(1500) }));
        expect((orgUpdate()?.data?.withdrawalReasonDetail as string).length).toBe(1000);

        mockBatchOps.length = 0;
        seed("organizations", "org-1", { status: "approved" });
        await call(req("admin-1", { reason: "기타", reasonDetail: { evil: true } }));
        expect(orgUpdate()?.data?.withdrawalReasonDetail).toBe("");
    });

    it("커밋이 실패하면 internal 이고 접근 회수를 하지 않는다", async () => {
        mockCommitFail.value = true;

        expect(await codeOf(call(req("admin-1", { reason: "기타" })))).toBe("internal");
        expect(mockRevokeMany).not.toHaveBeenCalled();
    });
});
