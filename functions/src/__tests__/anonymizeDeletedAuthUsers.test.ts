/**
 * anonymizeDeletedAuthUsers — 1세대 onUserDelete(계정 삭제 즉시 익명화)를 대체한 일일 예약 함수.
 *
 * 고정하는 것
 *   - 익명화 내용이 예전 onUserDelete 와 같다(role·organizationId 를 비워 멤버·admin 판정에서 빠짐).
 *   - Auth 계정이 없는 uid 만 익명화한다. 조회는 100개씩 나눠 부른다.
 *   - 안전장치: "계정 없음"이 MAX 를 넘으면 아무것도 바꾸지 않고 ERROR 를 남긴다.
 *   - 한 건이 실패해도 나머지는 계속 처리한다.
 *   - 이미 익명화된 문서(deleted-user- 이메일)는 조회 대상에서 빠진다.
 */
jest.mock("../utils/helpers", () => ({ log: jest.fn() }));

import { getAuth } from "firebase-admin/auth";
import {
    DELETED_USER_EMAIL_PREFIX,
    MAX_ANONYMIZE_PER_RUN,
    defaultAnonymizeDeps,
    deletedUserPatch,
    runAnonymizeDeletedAuthUsers,
    type AnonymizeDeps,
} from "../scheduler/anonymizeDeletedAuthUsers";
import { log } from "../utils/helpers";
import type { Firestore } from "firebase-admin/firestore";

jest.mock("firebase-admin/auth", () => ({ getAuth: jest.fn() }));

const mockLog = log as jest.MockedFunction<typeof log>;

type MockDeps = {
    listActiveUserUids: AnonymizeDeps["listActiveUserUids"];
    findMissingAuthUids: jest.Mock<Promise<string[]>, [string[]]>;
    anonymize: jest.Mock<Promise<void>, [string]>;
};

function deps(
    uids: string[],
    existing: Set<string>,
    over: Partial<Pick<MockDeps, "findMissingAuthUids" | "anonymize">> = {},
): MockDeps {
    return {
        listActiveUserUids: async () => uids,
        findMissingAuthUids:
            over.findMissingAuthUids ??
            jest.fn<Promise<string[]>, [string[]]>(async (chunk) => chunk.filter((u) => !existing.has(u))),
        anonymize: over.anonymize ?? jest.fn<Promise<void>, [string]>(async () => undefined),
    };
}

beforeEach(() => jest.clearAllMocks());

describe("deletedUserPatch", () => {
    it("예전 onUserDelete 와 같은 필드를 쓴다", () => {
        const patch = deletedUserPatch("u1");
        expect(patch).toMatchObject({
            name: "*** (탈퇴된 사용자)",
            email: "deleted-user-u1@example.com",
            phone: "***-****-****",
            status: "disabled",
            role: null,
            organizationId: null,
            photoURL: "",
        });
        expect(patch.deletedAt).toBeDefined();
        expect(String(patch.email).startsWith(DELETED_USER_EMAIL_PREFIX)).toBe(true);
    });
});

describe("runAnonymizeDeletedAuthUsers", () => {
    it("계정이 없는 uid 만 익명화한다", async () => {
        const d = deps(["a", "b", "c"], new Set(["a", "c"]));
        const report = await runAnonymizeDeletedAuthUsers(d);
        expect(d.anonymize.mock.calls.map((c) => c[0])).toEqual(["b"]);
        expect(report).toEqual({ checked: 3, missing: 1, anonymized: 1, failed: 0, aborted: false });
    });

    it("계정 조회는 100개씩 나눠 부른다", async () => {
        const uids = Array.from({ length: 250 }, (_, i) => `u${i}`);
        const d = deps(uids, new Set(uids));
        await runAnonymizeDeletedAuthUsers(d);
        expect(d.findMissingAuthUids.mock.calls.map((c) => c[0].length)).toEqual([100, 100, 50]);
        expect(d.anonymize).not.toHaveBeenCalled();
    });

    it("계정 없음이 MAX 를 넘으면 아무것도 바꾸지 않고 ERROR 를 남긴다", async () => {
        const uids = Array.from({ length: MAX_ANONYMIZE_PER_RUN + 1 }, (_, i) => `u${i}`);
        const d = deps(uids, new Set());
        const report = await runAnonymizeDeletedAuthUsers(d);
        expect(report.aborted).toBe(true);
        expect(d.anonymize).not.toHaveBeenCalled();
        expect(mockLog).toHaveBeenCalledWith("ERROR", "anonymizeDeletedAuthUsers", expect.any(String), expect.any(Object));
    });

    it("MAX 와 같은 수는 처리한다(경계)", async () => {
        const uids = Array.from({ length: MAX_ANONYMIZE_PER_RUN }, (_, i) => `u${i}`);
        const d = deps(uids, new Set());
        const report = await runAnonymizeDeletedAuthUsers(d);
        expect(report.anonymized).toBe(MAX_ANONYMIZE_PER_RUN);
    });

    it("계정 조회가 실패하면 아무것도 바꾸지 않고 오류를 올린다(조회 실패 ≠ 계정 없음)", async () => {
        const d = deps(["a"], new Set(), {
            findMissingAuthUids: jest.fn<Promise<string[]>, [string[]]>(async () => {
                throw new Error("auth unavailable");
            }),
        });
        await expect(runAnonymizeDeletedAuthUsers(d)).rejects.toThrow("auth unavailable");
        expect(d.anonymize).not.toHaveBeenCalled();
    });

    it("한 건이 실패해도 나머지는 처리하고 실패를 ERROR 로 남긴다", async () => {
        const anonymize = jest.fn<Promise<void>, [string]>(async (uid) => {
            if (uid === "a") throw new Error("write failed");
        });
        const d = deps(["a", "b"], new Set(), { anonymize });
        const report = await runAnonymizeDeletedAuthUsers(d);
        expect(anonymize).toHaveBeenCalledTimes(2);
        expect(report).toMatchObject({ anonymized: 1, failed: 1 });
        expect(mockLog).toHaveBeenCalledWith("ERROR", "anonymizeDeletedAuthUsers", expect.any(String), expect.objectContaining({ uid: "a" }));
    });
});

describe("defaultAnonymizeDeps", () => {
    it("이미 익명화된 문서는 조회 대상에서 빼고, 500개 단위로 페이지를 넘긴다", async () => {
        const all = Array.from({ length: 501 }, (_, i) => ({
            id: `u${String(i).padStart(3, "0")}`,
            email: i === 3 ? `${DELETED_USER_EMAIL_PREFIX}u003@example.com` : `u${i}@x.kr`,
        }));
        const startAfters: Array<string | null> = [];
        const makeQuery = (after: string | null) => ({
            startAfter: (id: string) => makeQuery(id),
            get: async () => {
                startAfters.push(after);
                const from = after ? all.findIndex((d) => d.id === after) + 1 : 0;
                const docs = all.slice(from, from + 500).map((d) => ({ id: d.id, get: (f: string) => (f === "email" ? d.email : undefined) }));
                return { docs, size: docs.length };
            },
        });
        const db = {
            collection: () => ({ orderBy: () => ({ limit: () => makeQuery(null) }) }),
        } as unknown as Firestore;
        const uids = await defaultAnonymizeDeps(db).listActiveUserUids();
        expect(uids).toHaveLength(500);
        expect(uids).not.toContain("u003");
        expect(startAfters).toEqual([null, "u499"]);
    });

    it("getUsers 의 notFound 에서 uid 를 꺼낸다", async () => {
        (getAuth as jest.Mock).mockReturnValue({
            getUsers: jest.fn(async () => ({ users: [{ uid: "a" }], notFound: [{ uid: "b" }] })),
        });
        const missing = await defaultAnonymizeDeps({} as Firestore).findMissingAuthUids(["a", "b"]);
        expect(missing).toEqual(["b"]);
    });
});
