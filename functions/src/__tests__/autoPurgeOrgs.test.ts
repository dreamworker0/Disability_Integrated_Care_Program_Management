/**
 * autoPurgeOrgs — 데이터를 **영구 삭제**하는 스케줄러의 회귀 테스트.
 *
 * 무엇을 고정하는가:
 *   - 대상 선정: status ∈ {deleted, withdrawn} AND deletedAt <= (now - 30일). 경계(정확히 30일)는 포함,
 *     1ms 모자라면 제외. 그 외 상태(approved/pending/rejected)는 deletedAt 이 오래됐어도 제외.
 *   - 삭제 범위: 기관 문서 + users(organizationId == orgId) 문서 + 그 uid 들의 토큰 폐기.
 *     다른 기관의 users, orgId 로 격리된 업무 컬렉션(activityRecords 등)은 건드리지 않는다.
 *   - 부분 실패: 한 기관이 실패해도 나머지 기관은 계속 처리하고, 스케줄러는 throw 하지 않는다.
 *   - 멱등성: 두 번 돌려도 두 번째 실행은 아무것도 지우지 않는다.
 *
 * Firestore 는 조건 필터·배치를 흉내 내는 인메모리 가짜로 대체한다 — 쿼리 조건이 틀리면
 * (예: users 를 orgId 로 조회) 가짜 저장소에서 실제로 엉뚱한 문서가 남거나 지워져 드러난다.
 */
import type { Firestore } from "firebase-admin/firestore";

jest.mock("firebase-admin/firestore", () => ({ getFirestore: jest.fn() }));
// 기본 revokeManyUserAccess 가 실제 Auth 를 부르지 않도록 — 테스트는 revokeMany 를 주입한다.
jest.mock("../utils/authRevocation", () => ({ revokeManyUserAccess: jest.fn() }));

import { runAutoPurgeOrgs, PURGE_GRACE_DAYS, autoPurgeOrgs } from "../scheduler/autoPurgeOrgs";

// ── 인메모리 Firestore 가짜 ──────────────────────────────────────────────

type DocData = Record<string, unknown>;
type Filter = { field: string; op: "==" | "<="; value: unknown };

class FakeFirestore {
    store = new Map<string, Map<string, DocData>>();
    /** 커밋된 배치별 삭제 경로 — 어떤 문서가 한 원자 단위로 지워졌는지 검증용 */
    commits: string[][] = [];
    /** 경로 → 커밋 실패 주입 (해당 경로를 포함한 배치의 commit 이 reject) */
    failCommitFor = new Set<string>();
    /** 컬렉션 쿼리 실패 주입 */
    failQueryFor = new Set<string>();
    queryLog: { collection: string; filters: Filter[] }[] = [];

    seed(collection: string, id: string, data: DocData) {
        if (!this.store.has(collection)) this.store.set(collection, new Map());
        this.store.get(collection)!.set(id, data);
    }

    has(collection: string, id: string): boolean {
        return this.store.get(collection)?.has(id) ?? false;
    }

    ids(collection: string): string[] {
        return [...(this.store.get(collection)?.keys() ?? [])].sort();
    }

    private ref(collection: string, id: string) {
        return { path: `${collection}/${id}`, id, _collection: collection };
    }

    collection(name: string) {
        return this.query(name, []);
    }

    private query(name: string, filters: Filter[]) {
        return {
            where: (field: string, op: Filter["op"], value: unknown) =>
                this.query(name, [...filters, { field, op, value }]),
            get: async () => {
                this.queryLog.push({ collection: name, filters });
                if (this.failQueryFor.has(name)) throw new Error(`query failed: ${name}`);
                const docs = [...(this.store.get(name)?.entries() ?? [])]
                    .filter(([, data]) => filters.every((f) => matches(data[f.field], f)))
                    .map(([id, data]) => ({ id, ref: this.ref(name, id), data: () => data }));
                return { docs, size: docs.length, empty: docs.length === 0 };
            },
        };
    }

    batch() {
        const deletes: { path: string; collection: string; id: string }[] = [];
        return {
            delete: (ref: { path: string; id: string; _collection: string }) => {
                deletes.push({ path: ref.path, collection: ref._collection, id: ref.id });
            },
            commit: async () => {
                if (deletes.some((d) => this.failCommitFor.has(d.path))) {
                    throw new Error("commit failed");
                }
                deletes.forEach((d) => this.store.get(d.collection)?.delete(d.id));
                this.commits.push(deletes.map((d) => d.path));
            },
        };
    }

    asFirestore(): Firestore {
        return this as unknown as Firestore;
    }
}

function toMillis(v: unknown): number | null {
    if (v instanceof Date) return v.getTime();
    if (v && typeof v === "object" && "toMillis" in v && typeof (v as { toMillis: unknown }).toMillis === "function") {
        return (v as { toMillis: () => number }).toMillis();
    }
    return null;
}

function matches(actual: unknown, f: Filter): boolean {
    if (f.op === "==") return actual === f.value;
    // "<=" — Firestore 처럼 필드가 없거나 타입이 다르면 결과에서 빠진다.
    const a = toMillis(actual);
    const b = toMillis(f.value);
    return a !== null && b !== null && a <= b;
}

// ── 공통 픽스처 ─────────────────────────────────────────────────────────

/** 스케줄 실행 시각 — KST 일요일 04:00 (`"0 4 * * 0"` + Asia/Seoul) */
const NOW = new Date("2026-09-27T04:00:00+09:00");
const DAY_MS = 24 * 60 * 60 * 1000;
/** Asia/Seoul 은 DST 가 없으므로 setDate(-30) 과 30×24h 가 같다 */
const THRESHOLD = new Date(NOW.getTime() - PURGE_GRACE_DAYS * DAY_MS);
const daysAgo = (n: number) => new Date(NOW.getTime() - n * DAY_MS);

let db: FakeFirestore;
let revokeMany: jest.Mock<Promise<void>, [string[]]>;

async function run() {
    await runAutoPurgeOrgs({ db: db.asFirestore(), now: NOW, revokeMany });
}

beforeEach(() => {
    db = new FakeFirestore();
    revokeMany = jest.fn<Promise<void>, [string[]]>().mockResolvedValue(undefined);
    jest.spyOn(console, "log").mockImplementation(() => undefined);
    jest.spyOn(console, "error").mockImplementation(() => undefined);
});

afterEach(() => {
    jest.restoreAllMocks();
});

describe("autoPurgeOrgs — 대상 선정", () => {
    it("유예 기간은 30일이다", () => {
        expect(PURGE_GRACE_DAYS).toBe(30);
    });

    it("대상이 없으면 아무것도 지우지 않고 종료한다", async () => {
        db.seed("organizations", "live", { status: "approved", name: "운영 중" });

        await run();

        expect(db.commits).toEqual([]);
        expect(revokeMany).not.toHaveBeenCalled();
        expect(console.log).toHaveBeenCalledWith("No organizations to purge.");
    });

    it("status deleted/withdrawn 두 쿼리 모두 deletedAt <= now-30일 조건으로 조회한다", async () => {
        await run();

        const orgQueries = db.queryLog.filter((q) => q.collection === "organizations");
        expect(orgQueries).toHaveLength(2);
        const statuses = orgQueries.map((q) => q.filters.find((f) => f.field === "status")?.value).sort();
        expect(statuses).toEqual(["deleted", "withdrawn"]);
        for (const q of orgQueries) {
            const dateFilter = q.filters.find((f) => f.field === "deletedAt");
            expect(dateFilter?.op).toBe("<=");
            expect((dateFilter?.value as Date).getTime()).toBe(THRESHOLD.getTime());
        }
    });

    it("정확히 30일 경과한 기관은 삭제한다 (경계 포함)", async () => {
        db.seed("organizations", "edge", { status: "deleted", deletedAt: new Date(THRESHOLD.getTime()) });

        await run();

        expect(db.has("organizations", "edge")).toBe(false);
    });

    it("30일에서 1ms 모자라면 삭제하지 않는다 (복구 가능 기간)", async () => {
        db.seed("organizations", "almost", { status: "deleted", deletedAt: new Date(THRESHOLD.getTime() + 1) });
        db.seed("organizations", "day29", { status: "withdrawn", deletedAt: daysAgo(29) });

        await run();

        expect(db.ids("organizations")).toEqual(["almost", "day29"]);
        expect(db.commits).toEqual([]);
    });

    it("deleted(운영자 삭제)와 withdrawn(자진 탈퇴)을 모두 삭제한다", async () => {
        db.seed("organizations", "del", { status: "deleted", deletedAt: daysAgo(31) });
        db.seed("organizations", "wd", { status: "withdrawn", deletedAt: daysAgo(90) });

        await run();

        expect(db.ids("organizations")).toEqual([]);
    });

    it("deletedAt 이 오래됐어도 approved/pending/rejected 기관은 건드리지 않는다", async () => {
        db.seed("organizations", "approved", { status: "approved", deletedAt: daysAgo(365) });
        db.seed("organizations", "pending", { status: "pending", deletedAt: daysAgo(365) });
        db.seed("organizations", "rejected", { status: "rejected", deletedAt: daysAgo(365) });
        db.seed("users", "u-approved", { organizationId: "approved" });

        await run();

        expect(db.ids("organizations")).toEqual(["approved", "pending", "rejected"]);
        expect(db.ids("users")).toEqual(["u-approved"]);
    });

    it("deletedAt 이 없는 deleted 기관은 대상에서 빠진다 (삭제 시각을 모르면 지우지 않는다)", async () => {
        db.seed("organizations", "no-date", { status: "deleted" });

        await run();

        expect(db.has("organizations", "no-date")).toBe(true);
    });

    it("Timestamp(toMillis) 로 저장된 deletedAt 도 같은 기준으로 비교한다", async () => {
        const ts = (d: Date) => ({ toMillis: () => d.getTime() });
        db.seed("organizations", "ts-old", { status: "deleted", deletedAt: ts(daysAgo(40)) });
        db.seed("organizations", "ts-new", { status: "deleted", deletedAt: ts(daysAgo(10)) });

        await run();

        expect(db.ids("organizations")).toEqual(["ts-new"]);
    });
});

describe("autoPurgeOrgs — 삭제 범위와 기관 격리", () => {
    beforeEach(() => {
        db.seed("organizations", "gone", { status: "withdrawn", name: "탈퇴기관", deletedAt: daysAgo(45) });
        db.seed("organizations", "other", { status: "approved", name: "다른기관" });
        db.seed("users", "g-admin", { organizationId: "gone", role: "admin" });
        db.seed("users", "g-emp", { organizationId: "gone", role: "employee" });
        db.seed("users", "o-admin", { organizationId: "other", role: "admin" });
        // users 는 organizationId 가 격리 필드다. orgId 만 가진 문서는 소속 판정 대상이 아니다.
        db.seed("users", "legacy", { orgId: "gone" });
        db.seed("activityRecords", "rec-gone", { orgId: "gone" });
        db.seed("activityRecords", "rec-other", { orgId: "other" });
        db.seed("beneficiaries", "ben-gone", { orgId: "gone" });
    });

    it("기관 문서와 소속 users 문서(organizationId 기준)를 한 배치로 삭제한다", async () => {
        await run();

        expect(db.commits).toHaveLength(1);
        expect(db.commits[0].sort()).toEqual(["organizations/gone", "users/g-admin", "users/g-emp"]);
    });

    it("users 는 organizationId 필드로 조회한다 (orgId 가 아니다)", async () => {
        await run();

        const userQueries = db.queryLog.filter((q) => q.collection === "users");
        expect(userQueries).toHaveLength(1);
        expect(userQueries[0].filters).toEqual([{ field: "organizationId", op: "==", value: "gone" }]);
    });

    it("다른 기관의 기관 문서·users 는 남긴다", async () => {
        await run();

        expect(db.has("organizations", "other")).toBe(true);
        expect(db.has("users", "o-admin")).toBe(true);
    });

    it("삭제된 users 의 uid 로만 토큰 폐기를 요청한다", async () => {
        await run();

        expect(revokeMany).toHaveBeenCalledTimes(1);
        expect([...revokeMany.mock.calls[0][0]].sort()).toEqual(["g-admin", "g-emp"]);
    });

    it("토큰 폐기는 배치 커밋이 성공한 뒤에만 한다", async () => {
        db.failCommitFor.add("organizations/gone");

        await run();

        expect(revokeMany).not.toHaveBeenCalled();
        expect(db.has("users", "g-admin")).toBe(true);
    });

    it("소속 사용자가 없어도 기관 문서는 삭제하고 빈 목록으로 폐기를 호출한다", async () => {
        db.seed("organizations", "empty", { status: "deleted", deletedAt: daysAgo(31) });

        await run();

        expect(db.has("organizations", "empty")).toBe(false);
        expect(revokeMany).toHaveBeenCalledWith([]);
    });

    it("현재 범위: orgId 로 격리된 업무 컬렉션과 organizationId 없는 문서는 지우지 않는다", async () => {
        // ⚠️ 이 단언은 "그래야 한다"가 아니라 "현재 그렇다"를 고정한다. 업무 데이터(activityRecords,
        // beneficiaries 등)·Storage·Auth 계정까지 지우도록 범위를 넓히는 것은 별도 결정이 필요하다.
        await run();

        expect(db.ids("activityRecords")).toEqual(["rec-gone", "rec-other"]);
        expect(db.ids("beneficiaries")).toEqual(["ben-gone"]);
        expect(db.has("users", "legacy")).toBe(true);
        expect(db.queryLog.map((q) => q.collection).sort()).toEqual(["organizations", "organizations", "users"]);
    });
});

describe("autoPurgeOrgs — 실패 격리와 멱등성", () => {
    it("한 기관의 커밋이 실패해도 다음 기관은 계속 삭제한다", async () => {
        db.seed("organizations", "bad", { status: "deleted", name: "실패기관", deletedAt: daysAgo(40) });
        db.seed("organizations", "good", { status: "withdrawn", name: "정상기관", deletedAt: daysAgo(40) });
        db.seed("users", "bad-u", { organizationId: "bad" });
        db.seed("users", "good-u", { organizationId: "good" });
        db.failCommitFor.add("organizations/bad");

        await expect(run()).resolves.toBeUndefined();

        expect(db.has("organizations", "bad")).toBe(true);
        expect(db.has("users", "bad-u")).toBe(true);
        expect(db.has("organizations", "good")).toBe(false);
        expect(db.has("users", "good-u")).toBe(false);
        expect(revokeMany).toHaveBeenCalledTimes(1);
        expect(revokeMany).toHaveBeenCalledWith(["good-u"]);
        expect(console.error).toHaveBeenCalledWith('Failed to purge org "실패기관" (bad):', "commit failed");
        expect(console.log).toHaveBeenCalledWith("Auto-purge complete: 1 organizations permanently deleted.");
    });

    it("소속 users 조회가 실패하면 그 기관은 건너뛰고 기관 문서도 남긴다", async () => {
        db.seed("organizations", "x", { status: "deleted", deletedAt: daysAgo(40) });
        db.failQueryFor.add("users");

        await run();

        expect(db.has("organizations", "x")).toBe(true);
        // 기관명이 없으면 로그에 orgId 를 대신 쓴다
        expect(console.error).toHaveBeenCalledWith('Failed to purge org "x" (x):', "query failed: users");
    });

    it("토큰 폐기가 throw 해도 루프는 계속되고 해당 기관은 완료 건수에서 빠진다", async () => {
        db.seed("organizations", "a", { status: "deleted", deletedAt: daysAgo(40) });
        db.seed("organizations", "b", { status: "deleted", deletedAt: daysAgo(40) });
        revokeMany.mockRejectedValueOnce(new Error("auth down"));

        await run();

        // 문서는 이미 커밋돼 사라졌다 — 폐기는 best-effort 후속 작업이다.
        expect(db.ids("organizations")).toEqual([]);
        expect(revokeMany).toHaveBeenCalledTimes(2);
        expect(console.log).toHaveBeenCalledWith("Auto-purge complete: 1 organizations permanently deleted.");
    });

    it("대상 조회 자체가 실패하면 로그만 남기고 throw 하지 않는다", async () => {
        db.seed("organizations", "a", { status: "deleted", deletedAt: daysAgo(40) });
        db.failQueryFor.add("organizations");

        await expect(run()).resolves.toBeUndefined();

        expect(db.has("organizations", "a")).toBe(true);
        expect(console.error).toHaveBeenCalledWith("Auto-purge failed:", "query failed: organizations");
    });

    it("두 번 실행해도 두 번째 실행은 아무것도 지우지 않는다", async () => {
        db.seed("organizations", "a", { status: "deleted", deletedAt: daysAgo(40) });
        db.seed("organizations", "keep", { status: "deleted", deletedAt: daysAgo(5) });
        db.seed("users", "a-u", { organizationId: "a" });

        await run();
        const commitsAfterFirst = db.commits.length;
        await run();

        expect(db.commits.length).toBe(commitsAfterFirst);
        expect(revokeMany).toHaveBeenCalledTimes(1);
        expect(db.ids("organizations")).toEqual(["keep"]);
    });

    it("now 를 주지 않으면 실행 시각 기준으로 계산한다", async () => {
        db.seed("organizations", "old", { status: "deleted", deletedAt: new Date(Date.now() - 31 * DAY_MS) });
        db.seed("organizations", "recent", { status: "deleted", deletedAt: new Date(Date.now() - 29 * DAY_MS) });

        await runAutoPurgeOrgs({ db: db.asFirestore(), revokeMany });

        expect(db.ids("organizations")).toEqual(["recent"]);
    });
});

describe("autoPurgeOrgs — 스케줄 설정", () => {
    it("매주 일요일 04:00 KST 에 실행된다", () => {
        const endpoint = (autoPurgeOrgs as unknown as {
            __endpoint: { scheduleTrigger: { schedule: string; timeZone: string } };
        }).__endpoint;
        expect(endpoint.scheduleTrigger.schedule).toBe("0 4 * * 0");
        expect(endpoint.scheduleTrigger.timeZone).toBe("Asia/Seoul");
    });
});
