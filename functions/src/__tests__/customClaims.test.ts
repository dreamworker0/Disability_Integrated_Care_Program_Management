/**
 * Custom Claims 가 재직 상태를 반영하는지.
 *
 * 관리자 편집 폼은 퇴사 처리 때 disableUser(claims 초기화 + Auth 잠금)를 부르지만, 그 호출이
 * 실패해도 오류를 삼키고 status:'resigned' 만 기록한다. 예전 setCustomClaims 트리거는 role/orgId
 * 만 비교해 그 쓰기를 건너뛰었으므로 '퇴사'로 보이는 직원의 claims 가 그대로 남았다.
 *
 * setCustomClaims.emulator.test.ts 는 에뮬레이터가 필요해 로컬 게이트에서 빠진다 — 이 파일이
 * 실제 트리거 핸들러를 직접 불러 경계를 고정한다.
 */
type WrittenEvent = {
    params: { uid: string };
    data?: {
        before?: { data: () => Record<string, unknown> | undefined };
        after?: { data: () => Record<string, unknown> | undefined };
    };
};
type Handler = (event: WrittenEvent) => Promise<void>;

const mockSetCustomUserClaims = jest.fn();

jest.mock("firebase-functions/firestore", () => ({
    onDocumentWritten: (_opts: unknown, handler: Handler) => handler,
}));

jest.mock("firebase-admin/auth", () => ({
    getAuth: () => ({
        setCustomUserClaims: (...args: unknown[]) => mockSetCustomUserClaims(...args),
    }),
}));

import { desiredClaims, isRevokedStatus, sameClaims } from "../utils/customClaims";
import { setCustomClaims } from "../triggers/setCustomClaims";

const run = setCustomClaims as unknown as Handler;

const event = (
    before: Record<string, unknown> | null,
    after: Record<string, unknown> | null,
): WrittenEvent => ({
    params: { uid: "u1" },
    data: {
        before: before ? { data: () => before } : undefined,
        after: { data: () => after ?? undefined },
    },
});

describe("desiredClaims", () => {
    it("문서가 없으면 빈 claims", () => {
        expect(desiredClaims(null)).toEqual({});
    });

    it("role 이 없으면 employee, organizationId 가 없으면 null", () => {
        expect(desiredClaims({})).toEqual({ role: "employee", orgId: null });
    });

    it.each(["disabled", "resigned"])("%s 상태면 claims 를 갖지 않는다", (status) => {
        expect(desiredClaims({ role: "admin", organizationId: "org-1", status })).toEqual({});
        expect(isRevokedStatus(status)).toBe(true);
    });

    it("휴직(on_leave)은 접근이 열린 상태이므로 claims 를 유지한다", () => {
        expect(desiredClaims({ role: "employee", organizationId: "org-1", status: "on_leave" }))
            .toEqual({ role: "employee", orgId: "org-1" });
        expect(isRevokedStatus("on_leave")).toBe(false);
    });

    it("재직 중(active)·상태 없음은 그대로 부여한다", () => {
        expect(desiredClaims({ role: "admin", organizationId: "org-1", status: "active" }))
            .toEqual({ role: "admin", orgId: "org-1" });
        expect(desiredClaims({ role: "admin", organizationId: "org-1" }))
            .toEqual({ role: "admin", orgId: "org-1" });
    });
});

describe("sameClaims", () => {
    it("빈 claims 와 부여 claims 는 다르다", () => {
        expect(sameClaims({}, { role: "employee", orgId: null })).toBe(false);
    });

    it("빈 claims 끼리는 같다", () => {
        expect(sameClaims({}, {})).toBe(true);
    });
});

describe("setCustomClaims 트리거", () => {
    beforeEach(() => {
        mockSetCustomUserClaims.mockReset().mockResolvedValue(undefined);
    });

    it("퇴사 처리되면 남아 있던 claims 를 걷어낸다", async () => {
        await run(event(
            { role: "employee", organizationId: "org-1", status: "active" },
            { role: "employee", organizationId: "org-1", status: "resigned" },
        ));
        expect(mockSetCustomUserClaims).toHaveBeenCalledWith("u1", {});
    });

    it("비활성 처리되면 claims 를 걷어낸다", async () => {
        await run(event(
            { role: "admin", organizationId: "org-1" },
            { role: "admin", organizationId: "org-1", status: "disabled" },
        ));
        expect(mockSetCustomUserClaims).toHaveBeenCalledWith("u1", {});
    });

    it("재직 중으로 되돌리면(reactivateUser) claims 를 다시 부여한다", async () => {
        await run(event(
            { role: "employee", organizationId: "org-1", status: "disabled" },
            { role: "employee", organizationId: "org-1", status: "active" },
        ));
        expect(mockSetCustomUserClaims).toHaveBeenCalledWith("u1", { role: "employee", orgId: "org-1" });
    });

    it("휴직 전환은 claims 를 바꾸지 않는다", async () => {
        await run(event(
            { role: "employee", organizationId: "org-1", status: "active" },
            { role: "employee", organizationId: "org-1", status: "on_leave" },
        ));
        expect(mockSetCustomUserClaims).not.toHaveBeenCalled();
    });

    it("회수 상태에서 다른 필드만 바뀌면 claims 를 되살리지 않는다", async () => {
        await run(event(
            { role: "employee", organizationId: "org-1", status: "resigned", name: "a" },
            { role: "employee", organizationId: "org-1", status: "resigned", name: "b" },
        ));
        expect(mockSetCustomUserClaims).not.toHaveBeenCalled();
    });

    it("role 변경은 기존처럼 반영한다", async () => {
        await run(event(
            { role: "employee", organizationId: "org-1" },
            { role: "admin", organizationId: "org-1" },
        ));
        expect(mockSetCustomUserClaims).toHaveBeenCalledWith("u1", { role: "admin", orgId: "org-1" });
    });

    it("role·orgId·상태가 같으면 호출하지 않는다", async () => {
        await run(event(
            { role: "employee", organizationId: "org-1", status: "active" },
            { role: "employee", organizationId: "org-1", status: "active", theme: "dark" },
        ));
        expect(mockSetCustomUserClaims).not.toHaveBeenCalled();
    });

    it("문서 삭제 시 claims 를 비운다", async () => {
        await run(event({ role: "admin", organizationId: "org-1" }, null));
        expect(mockSetCustomUserClaims).toHaveBeenCalledWith("u1", {});
    });

    it("퇴사 상태로 처음 만들어진 문서에도 claims 를 주지 않는다", async () => {
        await run(event(null, { role: "employee", organizationId: "org-1", status: "resigned" }));
        expect(mockSetCustomUserClaims).toHaveBeenCalledWith("u1", {});
    });
});
