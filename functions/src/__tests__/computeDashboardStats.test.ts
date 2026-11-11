const writes = new Map<string, Record<string, unknown>>();

const snapshot = (docs: { id: string; data: Record<string, unknown> }[]) => ({
    docs: docs.map(({ id, data }) => ({ id, data: () => data })),
});

const activityRecords = {
    get: jest.fn(),
    where: jest.fn(),
    count: jest.fn(),
};

const approvedOrg = {
    id: "org-1",
    data: {
        name: "테스트 기관",
        status: "approved",
        createdAt: "2026-05-01T00:00:00.000Z",
        approvedAt: "2026-05-01T00:00:00.000Z",
    },
};
let orgDocs: { id: string; data: Record<string, unknown> }[] = [approvedOrg];

const mockDb = {
    collection: jest.fn((name: string) => {
        if (name === "activityRecords") return activityRecords;
        if (name === "organizations") {
            return {
                get: jest.fn().mockResolvedValue(snapshot(orgDocs)),
            };
        }
        return {
            get: jest.fn().mockResolvedValue(snapshot([])),
        };
    }),
    doc: jest.fn((path: string) => ({ path })),
    batch: jest.fn(() => ({
        set: (
            ref: { path: string },
            data: Record<string, unknown>,
        ) => writes.set(ref.path, data),
        commit: jest.fn().mockResolvedValue(undefined),
    })),
};

jest.mock("firebase-admin/firestore", () => ({
    getFirestore: () => mockDb,
}));

import { computeAllDashboardStats } from "../caching/computeDashboardStats";

describe("computeAllDashboardStats", () => {
    beforeEach(() => {
        jest.useFakeTimers().setSystemTime(
            new Date("2026-07-30T12:00:00+09:00"),
        );
        writes.clear();
        jest.clearAllMocks();
        orgDocs = [approvedOrg];
        activityRecords.get.mockResolvedValue(snapshot([{
            id: "record-prev-month",
            data: {
                orgId: "org-1",
                createdBy: "employee-1",
                date: "2026-06-01",
                startTime: "09:00",
                endTime: "10:00",
            },
        }]));
        activityRecords.where.mockReturnValue({
            get: jest.fn().mockResolvedValue(snapshot([])),
        });
        activityRecords.count.mockReturnValue({
            get: jest.fn().mockResolvedValue({
                data: () => ({ count: 1 }),
            }),
        });
    });

    afterEach(() => {
        jest.useRealTimers();
    });

    it("30일보다 오래된 전월 기록도 전체·기관 활동시간과 전월 지표에 포함한다", async () => {
        await computeAllDashboardStats();

        expect(writes.get("system/dashboardStats")).toMatchObject({
            totalRecords: 1,
            totalActivityMinutes: 60,
            monthlyStats: {
                prevRecords: 1,
                prevActivityMinutes: 60,
            },
        });
        expect(writes.get("system/dashboardStats_org-1")).toMatchObject({
            totalRecords: 1,
            totalActivityMinutes: 60,
        });
    });
    it("대기 신청 수는 승인 전(status:'pending') organizations 문서로 센다 — 레거시 orgApplications 는 보지 않는다", async () => {
        orgDocs = [
            approvedOrg,
            { id: "org-2", data: { name: "대기 기관 A", status: "pending", createdAt: "2026-07-29T00:00:00.000Z" } },
            { id: "org-3", data: { name: "대기 기관 B", status: "pending", createdAt: "2026-07-29T00:00:00.000Z" } },
        ];

        await computeAllDashboardStats();

        expect(writes.get("system/dashboardStats")).toMatchObject({ pendingApps: 2 });
        expect(mockDb.collection).not.toHaveBeenCalledWith("orgApplications");
    });
});
