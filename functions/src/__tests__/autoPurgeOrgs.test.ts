/**
 * autoPurgeOrgs — 데이터를 **영구 삭제**하는 스케줄러의 회귀 테스트.
 *
 * 무엇을 고정하는가:
 *   - 대상 선정: status ∈ {deleted, withdrawn} AND deletedAt <= (now - 30일). 경계(정확히 30일)는 포함,
 *     1ms 모자라면 제외. 그 외 상태(approved/pending/rejected)는 deletedAt 이 오래됐어도 제외.
 *   - 선정된 기관마다 purgeOrg(= purgeOrganizationData)를 한 번씩 부른다. **무엇을 지우는지**는
 *     purgeOrganization.emulator.test.ts 가 실제 Firestore·Auth 에뮬레이터로 검증한다.
 *   - 부분 실패: 한 기관이 실패해도 나머지 기관은 계속 처리하고, 실패는 ERROR 로그(알림)로 남기며,
 *     스케줄러는 throw 하지 않는다.
 *   - 멱등성: purge 가 기관 문서를 마지막에 지우므로 두 번째 실행은 같은 기관을 다시 고르지 않는다.
 *
 * Firestore 는 조건 필터를 흉내 내는 인메모리 가짜로 대체한다 — 선정 쿼리 조건이 틀리면 엉뚱한
 * 기관이 골라져 드러난다.
 */
import type { Firestore } from "firebase-admin/firestore";

jest.mock("firebase-admin/firestore", () => ({ getFirestore: jest.fn() }));
jest.mock("../utils/purgeOrganization", () => ({ purgeOrganizationData: jest.fn(), defaultPurgeDeps: jest.fn() }));
jest.mock("../utils/helpers", () => ({ log: jest.fn() }));

import { runAutoPurgeOrgs, PURGE_GRACE_DAYS, autoPurgeOrgs } from "../scheduler/autoPurgeOrgs";
import { log } from "../utils/helpers";
import type { PurgeReport } from "../utils/purgeOrganization";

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
/** 실패시킬 기관 ID → purgeOrg 가 throw */
let failPurgeFor: Set<string>;
let purgeOrg: jest.Mock<Promise<PurgeReport>, [string]>;

async function run() {
    await runAutoPurgeOrgs({ db: db.asFirestore(), now: NOW, purgeOrg });
}

beforeEach(() => {
    db = new FakeFirestore();
    failPurgeFor = new Set();
    // 실제 purgeOrganizationData 처럼 성공하면 기관 문서가 (마지막에) 사라진다
    purgeOrg = jest.fn(async (orgId: string) => {
        if (failPurgeFor.has(orgId)) throw new Error(`purge failed: ${orgId}`);
        db.store.get("organizations")?.delete(orgId);
        return { orgId, deletedDocs: 1, deletedAuthUsers: 0, keptSuperAdmins: 0 };
    });
    (log as jest.Mock).mockReset();
    jest.spyOn(console, "log").mockImplementation(() => undefined);
    jest.spyOn(console, "error").mockImplementation(() => undefined);
});

afterEach(() => {
    jest.restoreAllMocks();
});

const purgedIds = () => purgeOrg.mock.calls.map((c) => c[0]).sort();

describe("autoPurgeOrgs — 대상 선정", () => {
    it("유예 기간은 30일이다", () => {
        expect(PURGE_GRACE_DAYS).toBe(30);
    });

    it("대상이 없으면 아무것도 지우지 않고 종료한다", async () => {
        db.seed("organizations", "live", { status: "approved", name: "운영 중" });

        await run();

        expect(purgeOrg).not.toHaveBeenCalled();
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
        expect(purgeOrg).not.toHaveBeenCalled();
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

        await run();

        expect(db.ids("organizations")).toEqual(["approved", "pending", "rejected"]);
        expect(purgeOrg).not.toHaveBeenCalled();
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

describe("autoPurgeOrgs — 기관별 purge 호출", () => {
    it("선정된 기관마다 purgeOrg 를 한 번씩 부르고, 대상이 아닌 기관은 부르지 않는다", async () => {
        db.seed("organizations", "gone", { status: "withdrawn", name: "탈퇴기관", deletedAt: daysAgo(45) });
        db.seed("organizations", "del", { status: "deleted", name: "삭제기관", deletedAt: daysAgo(31) });
        db.seed("organizations", "other", { status: "approved", name: "다른기관" });

        await run();

        expect(purgedIds()).toEqual(["del", "gone"]);
        expect(db.ids("organizations")).toEqual(["other"]);
    });

    it("성공한 기관은 INFO 로그로 남긴다", async () => {
        db.seed("organizations", "gone", { status: "withdrawn", name: "탈퇴기관", deletedAt: daysAgo(45) });

        await run();

        expect(log).toHaveBeenCalledWith("INFO", "autoPurgeOrgs", "기관 영구 삭제 완료",
            expect.objectContaining({ orgId: "gone", orgName: "탈퇴기관" }));
        expect(console.log).toHaveBeenCalledWith("Auto-purge complete: 1 organizations permanently deleted.");
    });
});

describe("autoPurgeOrgs — 실패 격리와 멱등성", () => {
    it("한 기관의 purge 가 실패해도 다음 기관은 계속 처리하고, 실패는 ERROR(알림)로 남긴다", async () => {
        db.seed("organizations", "bad", { status: "deleted", name: "실패기관", deletedAt: daysAgo(40) });
        db.seed("organizations", "good", { status: "withdrawn", name: "정상기관", deletedAt: daysAgo(40) });
        failPurgeFor.add("bad");

        await expect(run()).resolves.toBeUndefined();

        expect(purgedIds()).toEqual(["bad", "good"]);
        // 실패한 기관은 기관 문서가 남아 다음 주 실행에서 다시 골라진다
        expect(db.ids("organizations")).toEqual(["bad"]);
        expect(log).toHaveBeenCalledWith("ERROR", "autoPurgeOrgs", expect.stringContaining("실패"),
            expect.objectContaining({ orgId: "bad", orgName: "실패기관", error: "purge failed: bad" }));
        expect(console.log).toHaveBeenCalledWith("Auto-purge complete: 1 organizations permanently deleted.");
    });

    it("기관명이 없으면 로그에 orgId 를 대신 쓴다", async () => {
        db.seed("organizations", "x", { status: "deleted", deletedAt: daysAgo(40) });
        failPurgeFor.add("x");

        await run();

        expect(log).toHaveBeenCalledWith("ERROR", "autoPurgeOrgs", expect.any(String),
            expect.objectContaining({ orgId: "x", orgName: "x" }));
    });

    it("대상 조회 자체가 실패하면 로그만 남기고 throw 하지 않는다", async () => {
        db.seed("organizations", "a", { status: "deleted", deletedAt: daysAgo(40) });
        db.failQueryFor.add("organizations");

        await expect(run()).resolves.toBeUndefined();

        expect(purgeOrg).not.toHaveBeenCalled();
        expect(console.error).toHaveBeenCalledWith("Auto-purge failed:", "query failed: organizations");
    });

    it("두 번 실행해도 두 번째 실행은 같은 기관을 다시 purge 하지 않는다", async () => {
        db.seed("organizations", "a", { status: "deleted", deletedAt: daysAgo(40) });
        db.seed("organizations", "keep", { status: "deleted", deletedAt: daysAgo(5) });

        await run();
        await run();

        expect(purgedIds()).toEqual(["a"]);
        expect(db.ids("organizations")).toEqual(["keep"]);
    });

    it("now 를 주지 않으면 실행 시각 기준으로 계산한다", async () => {
        db.seed("organizations", "old", { status: "deleted", deletedAt: new Date(Date.now() - 31 * DAY_MS) });
        db.seed("organizations", "recent", { status: "deleted", deletedAt: new Date(Date.now() - 29 * DAY_MS) });

        await runAutoPurgeOrgs({ db: db.asFirestore(), purgeOrg });

        expect(purgedIds()).toEqual(["old"]);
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
