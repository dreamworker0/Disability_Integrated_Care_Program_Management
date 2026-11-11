/**
 * 에러 알림 경로 — Discord 는 Sentry 유무와 무관하게 에러당 1회, 래퍼는 발송을 기다린 뒤 끝난다.
 *
 * 예전 결함:
 *   - captureError 는 Sentry 가 초기화되지 않으면(DSN 없음) 조기 반환해 Discord 도 보내지 않았다.
 *   - log("ERROR") 는 captureError 에 더해 sendDiscordAlert 를 또 불러, DSN 이 설정된 운영에서는
 *     에러 하나에 Discord 2건이 나갔다.
 *   - 두 발송 모두 Promise 를 기다리지 않아(fire-and-forget) Gen2 에서 응답 후 CPU 가 회수되면 유실될
 *     수 있었다. wrapHttps/wrapHandler 는 flushSentry 만 기다렸다.
 * 테스트 환경(NODE_ENV=test)에서는 Sentry 가 초기화되지 않는다 — 즉 "Sentry 없음" 경로를 그대로 탄다.
 */
const mockSendDiscordAlert = jest.fn();
jest.mock("../utils/discord", () => ({
    sendDiscordAlert: (...a: unknown[]) => mockSendDiscordAlert(...a),
}));

import { captureError, flushSentry } from "../utils/sentry";
import { log, wrapHandler, wrapHttps } from "../utils/helpers";
import { HttpsError } from "firebase-functions/v2/https";
import type { Request, Response } from "express";

/** 끝을 테스트가 정하는 Promise */
function deferred() {
    let resolve!: () => void;
    const promise = new Promise<void>((r) => {
        resolve = r;
    });
    return { promise, resolve };
}

/** p 가 지금 이미 끝났는지 (마이크로태스크 몇 번 돌린 뒤) */
async function isSettled(p: Promise<unknown>): Promise<boolean> {
    let settled = false;
    p.then(() => (settled = true), () => (settled = true));
    for (let i = 0; i < 10; i++) await Promise.resolve();
    return settled;
}

beforeEach(() => {
    mockSendDiscordAlert.mockReset().mockResolvedValue(undefined);
    jest.spyOn(console, "error").mockImplementation(() => undefined);
    jest.spyOn(console, "warn").mockImplementation(() => undefined);
});

afterEach(async () => {
    await flushSentry();
    jest.restoreAllMocks();
});

describe("Discord 발송 경로", () => {
    it("Sentry 가 없어도 captureError 는 Discord 를 1회 보낸다", () => {
        captureError(new Error("boom"), { function: "fnA" });

        expect(mockSendDiscordAlert).toHaveBeenCalledTimes(1);
        expect(mockSendDiscordAlert.mock.calls[0][0].title).toContain("fnA");
        expect(mockSendDiscordAlert.mock.calls[0][0].description).toContain("boom");
    });

    it('log("ERROR") 는 에러 하나에 Discord 를 정확히 1회 보낸다', () => {
        log("ERROR", "fnB", "실패", { orgId: "org-1" });

        expect(mockSendDiscordAlert).toHaveBeenCalledTimes(1);
    });

    it("WARNING 은 Discord 를 보내지 않는다", () => {
        log("WARNING", "fnB", "경고");

        expect(mockSendDiscordAlert).not.toHaveBeenCalled();
    });

    it("Discord 발송 실패는 호출자에게 전파되지 않는다", async () => {
        mockSendDiscordAlert.mockRejectedValue(new Error("webhook down"));

        expect(() => captureError(new Error("boom"))).not.toThrow();
        await expect(flushSentry()).resolves.toBeUndefined();
    });
});

describe("래퍼는 진행 중인 Discord 발송을 기다린 뒤 끝난다", () => {
    it("wrapHandler — 시스템 오류 경로", async () => {
        const d = deferred();
        mockSendDiscordAlert.mockReturnValue(d.promise);
        const wrapped = wrapHandler("fnC", async () => {
            throw new Error("system");
        });

        const p = wrapped();
        p.catch(() => undefined);
        expect(await isSettled(p)).toBe(false); // 발송이 끝나기 전에는 끝나지 않는다

        d.resolve();
        await expect(p).rejects.toThrow("system");
    });

    it("wrapHandler — 핸들러가 log(ERROR) 후 정상 반환해도 기다린다", async () => {
        const d = deferred();
        mockSendDiscordAlert.mockReturnValue(d.promise);
        const wrapped = wrapHandler("fnD", async () => {
            log("ERROR", "fnD", "처리 중 일부 실패");
            return "ok";
        });

        const p = wrapped();
        expect(await isSettled(p)).toBe(false);

        d.resolve();
        await expect(p).resolves.toBe("ok");
    });

    it("wrapHandler — HttpsError(클라이언트 오류)는 Discord 를 보내지 않는다", async () => {
        const wrapped = wrapHandler("fnE", async () => {
            throw new HttpsError("invalid-argument", "bad");
        });

        await expect(wrapped()).rejects.toThrow("bad");
        expect(mockSendDiscordAlert).not.toHaveBeenCalled();
    });

    it("wrapHttps — 오류 응답 전에 Discord 발송을 기다린다", async () => {
        const d = deferred();
        mockSendDiscordAlert.mockReturnValue(d.promise);
        const res = { headersSent: false, status: jest.fn().mockReturnThis(), json: jest.fn() };
        const wrapped = wrapHttps("fnF", async () => {
            throw new Error("http fail");
        });

        const p = wrapped({ method: "GET", path: "/" } as Request, res as unknown as Response);
        expect(await isSettled(p)).toBe(false);

        d.resolve();
        await p;
        expect(mockSendDiscordAlert).toHaveBeenCalledTimes(1);
        expect(res.status).toHaveBeenCalledWith(500);
    });
});
