/**
 * autoApproveOrgApplication — 신규 기관 신청 자동 승인 트리거의 회귀 테스트.
 *
 * 무엇을 고정하는가:
 *   - 게이트: pending 이 아니거나 증빙이 전혀 없으면 아무것도 하지 않는다. 라이브 문서가 이미
 *     처리됐으면 OCR 비용도 쓰지 않는다.
 *   - OCR 출처: 접수 단계 결과(aiVerifyDetail)가 있으면 재사용하고 다시 분석하지 않는다.
 *   - 승인 조건: 비영리 + 기관명 일치 + (고유번호 또는 고유번호증 자체) + 중복 아님.
 *     하나라도 불충족이면 pending 유지(자동 거절 없음) + 검증 상세만 기록한다.
 *   - 쓰기: 승인 시 status/approvedAt/inviteCode, 부수효과(알림톡·이메일)는 승인을 성사시킨 실행에서만 1회.
 *   - 멱등성·경합: 재전달·수동 승인 경합에서 초대코드 덮어쓰기·중복 발송이 없다.
 *   - 실패: OCR/발송 실패는 throw 하지 않고 pending 유지.
 *
 * 증빙 이미지의 저장 필드는 바뀔 수 있어(호출자인 트리거가 정한다) 여기서는 본체
 * processOrgApplication 에 위치를 직접 넘기고, 다운로드 호출 여부만 본다.
 */
import type { Firestore } from "firebase-admin/firestore";
import type { OcrResult } from "../utils/orgDocumentOcr";

const SERVER_TS = { __serverTimestamp: true };
const ISSUED_AT = { __issuedAt: true };
jest.mock("firebase-admin/firestore", () => ({
    getFirestore: jest.fn(),
    FieldValue: { serverTimestamp: () => ({ __serverTimestamp: true }) },
    // utils/inviteCode.ts 의 inviteCodeFields 가 발급 시각을 Timestamp.now() 로 쓴다
    Timestamp: { now: () => ({ __issuedAt: true }) },
}));
// 기본 deps 가 실제 발송 모듈을 부르지 않도록 — 테스트는 sendSideEffects 를 주입한다.
jest.mock("../utils/sendApprovalSideEffects", () => ({ sendApprovalSideEffects: jest.fn() }));

import {
    processOrgApplication,
    autoApproveOrgApplication,
    type AutoApproveDeps,
} from "../triggers/autoApproveOrgApplication";

// ── 인메모리 Firestore 가짜 (doc get / 트랜잭션 / == · in 쿼리) ───────────────

type DocData = Record<string, unknown>;
type Filter = { field: string; op: "==" | "in"; value: unknown };
type Ref = { kind: "doc"; collection: string; id: string };
type Query = { kind: "query"; collection: string; filters: Filter[] };

class FakeFirestore {
    store = new Map<string, Map<string, DocData>>();
    updates: { path: string; data: DocData }[] = [];
    transactionCount = 0;
    /** 사전 확인(doc.get) 뒤, 트랜잭션 전에 끼어드는 동작 — 경합 재현용 */
    beforeTransaction: (() => void) | null = null;
    txQueries: Query[] = [];

    seed(collection: string, id: string, data: DocData) {
        if (!this.store.has(collection)) this.store.set(collection, new Map());
        this.store.get(collection)!.set(id, { ...data });
    }

    get(collection: string, id: string): DocData | undefined {
        return this.store.get(collection)?.get(id);
    }

    private snap(ref: Ref) {
        const data = this.get(ref.collection, ref.id);
        return { id: ref.id, exists: data !== undefined, data: () => data };
    }

    private runQuery(q: Query) {
        const docs = [...(this.store.get(q.collection)?.entries() ?? [])]
            .filter(([, data]) =>
                q.filters.every((f) =>
                    f.op === "==" ? data[f.field] === f.value : (f.value as unknown[]).includes(data[f.field]),
                ),
            )
            .map(([id, data]) => ({ id, data: () => data }));
        return { docs, size: docs.length, empty: docs.length === 0 };
    }

    doc(path: string) {
        const [collection, id] = path.split("/");
        const ref: Ref = { kind: "doc", collection, id };
        return { ...ref, get: async () => this.snap(ref) };
    }

    collection(name: string) {
        const build = (filters: Filter[]): Query & { where: (f: string, op: Filter["op"], v: unknown) => unknown } => ({
            kind: "query",
            collection: name,
            filters,
            where: (field: string, op: Filter["op"], value: unknown) => build([...filters, { field, op, value }]),
        });
        return build([]);
    }

    async runTransaction<T>(cb: (tx: unknown) => Promise<T>): Promise<T> {
        this.beforeTransaction?.();
        this.beforeTransaction = null;
        this.transactionCount++;
        const pending: { ref: Ref; data: DocData }[] = [];
        const tx = {
            get: async (target: Ref | Query) => {
                if (target.kind === "doc") return this.snap(target);
                this.txQueries.push({ kind: "query", collection: target.collection, filters: target.filters });
                return this.runQuery(target);
            },
            update: (ref: Ref, data: DocData) => {
                pending.push({ ref, data });
            },
        };
        const result = await cb(tx);
        for (const { ref, data } of pending) {
            const cur = this.get(ref.collection, ref.id) ?? {};
            this.store.get(ref.collection)!.set(ref.id, { ...cur, ...data });
            this.updates.push({ path: `${ref.collection}/${ref.id}`, data });
        }
        return result;
    }

    asFirestore(): Firestore {
        return this as unknown as Firestore;
    }
}

// ── 픽스처 ─────────────────────────────────────────────────────────────

const ORG_ID = "org-new";
const ORG_NAME = "행복사회복지관";
const IMAGE = "organizations/org-new/uniqueNumberImage.jpg";

/** 자동 승인 조건을 모두 만족하는 OCR 결과(고유번호증, 번호·이름 일치) */
function passingOcr(overrides: Partial<OcrResult> = {}): OcrResult {
    return {
        documentType: "고유번호증",
        documentCategory: "고유번호증",
        entityType: "비영리",
        legible: true,
        uniqueNumber: "123-82-12348",
        extractedName: ORG_NAME,
        nameMatch: true,
        address: "서울시 어딘가 1",
        aiVerified: true,
        raw: "{}",
        ...overrides,
    };
}

/** submitOrgApplication 이 접수 시 남기는 aiVerifyDetail 형태 */
function passingDetail(overrides: Record<string, unknown> = {}): Record<string, unknown> {
    const { raw: _raw, aiVerified: _aiVerified, ...detail } = passingOcr();
    return { ...detail, ...overrides };
}

function pendingOrg(extra: DocData = {}): DocData {
    return {
        status: "pending",
        name: ORG_NAME,
        applicantName: "홍길동",
        applicantPhone: "010-0000-0000",
        applicantEmail: "a@example.com",
        ...extra,
    };
}

let db: FakeFirestore;
let deps: AutoApproveDeps & {
    downloadFile: jest.Mock;
    analyze: jest.Mock;
    sendSideEffects: jest.Mock;
    reportError: jest.Mock;
    generateInviteCode: jest.Mock;
    consumeAutoApproveQuota: jest.Mock;
};

/** 문서를 저장소에 넣고(=생성 이벤트 직후 상태) 본체를 실행한다 */
async function createAndRun(data: DocData, opts: { imageLocation?: string } = { imageLocation: IMAGE }) {
    const { imageLocation } = opts;
    db.seed("organizations", ORG_ID, data);
    await processOrgApplication(ORG_ID, data, imageLocation, deps);
}

beforeEach(() => {
    db = new FakeFirestore();
    deps = {
        db: db.asFirestore(),
        downloadFile: jest.fn().mockResolvedValue({ base64: "BASE64", mimeType: "image/jpeg" }),
        analyze: jest.fn().mockResolvedValue(passingOcr()),
        sendSideEffects: jest.fn().mockResolvedValue(undefined),
        reportError: jest.fn(),
        generateInviteCode: jest.fn().mockReturnValue("ABC123"),
        consumeAutoApproveQuota: jest.fn().mockResolvedValue(true),
    };
    jest.spyOn(console, "log").mockImplementation(() => undefined);
    jest.spyOn(console, "error").mockImplementation(() => undefined);
});

afterEach(() => {
    jest.restoreAllMocks();
});

const org = () => db.get("organizations", ORG_ID)!;

// ── 게이트 ──────────────────────────────────────────────────────────────

describe("autoApproveOrgApplication — 대상 게이트", () => {
    it.each(["approved", "rejected", "withdrawn", "deleted"])(
        "이벤트 문서 status 가 %s 면 아무것도 하지 않는다",
        async (status) => {
            await createAndRun(pendingOrg({ status }));

            expect(deps.analyze).not.toHaveBeenCalled();
            expect(db.transactionCount).toBe(0);
            expect(db.updates).toEqual([]);
        },
    );

    it("증빙 이미지도 접수 단계 OCR 결과도 없으면 pending 그대로 두고 OCR 하지 않는다", async () => {
        await createAndRun(pendingOrg(), {});

        expect(deps.downloadFile).not.toHaveBeenCalled();
        expect(deps.analyze).not.toHaveBeenCalled();
        expect(db.transactionCount).toBe(0);
        expect(org().status).toBe("pending");
    });

    it("라이브 문서가 이미 승인됐으면(재전달·수동 승인) OCR 비용 없이 종료한다", async () => {
        const eventData = pendingOrg();
        db.seed("organizations", ORG_ID, { ...eventData, status: "approved", inviteCode: "MANUAL" });

        await processOrgApplication(ORG_ID, eventData, IMAGE, deps);

        expect(deps.downloadFile).not.toHaveBeenCalled();
        expect(deps.analyze).not.toHaveBeenCalled();
        expect(db.transactionCount).toBe(0);
        expect(org().inviteCode).toBe("MANUAL");
    });

    it("라이브 문서가 사라졌으면 아무것도 하지 않는다", async () => {
        await processOrgApplication(ORG_ID, pendingOrg(), IMAGE, deps);

        expect(deps.analyze).not.toHaveBeenCalled();
        expect(db.updates).toEqual([]);
    });
});

// ── OCR 출처 ────────────────────────────────────────────────────────────

describe("autoApproveOrgApplication — OCR 결과 재사용 vs 재분석", () => {
    it("접수 단계 aiVerifyDetail 이 있으면 다시 분석하지 않고 그 결과로 승인한다", async () => {
        await createAndRun(pendingOrg({ aiVerifyDetail: passingDetail() }));

        expect(deps.downloadFile).not.toHaveBeenCalled();
        expect(deps.analyze).not.toHaveBeenCalled();
        expect(org().status).toBe("approved");
    });

    it("aiVerifyDetail 이 있으면 증빙 위치가 없어도 판정한다", async () => {
        await createAndRun(pendingOrg({ aiVerifyDetail: passingDetail() }), {});

        expect(org().status).toBe("approved");
    });

    it("aiVerifyDetail 이 없으면 증빙을 한 번 내려받아 신청 기관명으로 분석한다", async () => {
        await createAndRun(pendingOrg());

        expect(deps.downloadFile).toHaveBeenCalledTimes(1);
        expect(deps.analyze).toHaveBeenCalledTimes(1);
        expect(deps.analyze).toHaveBeenCalledWith("BASE64", "image/jpeg", ORG_NAME);
        expect(org().status).toBe("approved");
    });

    it("접수 단계가 일일 OCR 캡으로 건너뛴 건은 트리거도 OCR 하지 않고 pending 으로 둔다", async () => {
        await createAndRun(pendingOrg({ ocrSkippedReason: "daily_cap" }));

        expect(deps.downloadFile).not.toHaveBeenCalled();
        expect(deps.analyze).not.toHaveBeenCalled();
        expect(org().status).toBe("pending");
        expect(db.updates).toHaveLength(0);
    });

    it("저장된 nameMatch 가 없으면 추출 기관명과 공백·대소문자 무시로 다시 대조한다", async () => {
        const detail = passingDetail({ extractedName: "행복 사회복지관" });
        delete detail.nameMatch;

        await createAndRun(pendingOrg({ aiVerifyDetail: detail }));

        expect(org().status).toBe("approved");
        expect((org().aiVerifyDetail as DocData).nameMatch).toBe(true);
    });

    it("저장된 nameMatch 가 없고 추출 기관명이 다르면 승인하지 않는다", async () => {
        const detail = passingDetail({ extractedName: "전혀다른재단" });
        delete detail.nameMatch;

        await createAndRun(pendingOrg({ aiVerifyDetail: detail }));

        expect(org().status).toBe("pending");
    });

    it("저장된 nameMatch=true 라도 짧은 신청명의 느슨한 부분일치면 승인하지 않는다", async () => {
        // 예전 규칙(포함이면 일치)으로 기록된 true 가 들어와도 현재 규칙으로 다시 판정한다.
        const data = pendingOrg({
            name: "복지",
            aiVerifyDetail: passingDetail({ extractedName: "사단법인 한국장애인복지협회", nameMatch: true }),
        });
        db.seed("organizations", ORG_ID, data);
        await processOrgApplication(ORG_ID, data, IMAGE, deps);

        expect(org().status).toBe("pending");
        expect((org().aiVerifyDetail as DocData).nameMatch).toBe(false);
    });

    it("법인격 표기만 다른 이름은 같은 기관으로 보고 승인한다", async () => {
        const detail = passingDetail({ extractedName: "사회복지법인 행복사회복지관" });
        delete detail.nameMatch;

        await createAndRun(pendingOrg({ aiVerifyDetail: detail }));

        expect(org().status).toBe("approved");
    });

    it("저장된 nameMatch=false 는 추출 기관명이 같아 보여도 그대로 존중한다", async () => {
        await createAndRun(pendingOrg({ aiVerifyDetail: passingDetail({ nameMatch: false }) }));

        expect(org().status).toBe("pending");
    });

    it("legible=false 로 저장된 결과는 승인하지 않는다", async () => {
        await createAndRun(pendingOrg({ aiVerifyDetail: passingDetail({ legible: false }) }));

        expect(org().status).toBe("pending");
    });

    it("legible 이 없는 구버전 detail 은 읽어낸 값이 있으면 판독된 것으로 본다", async () => {
        const detail = passingDetail();
        delete detail.legible;

        await createAndRun(pendingOrg({ aiVerifyDetail: detail }));

        expect(org().status).toBe("approved");
        expect((org().aiVerifyDetail as DocData).legible).toBe(true);
    });
});

// ── 승인 조건 ───────────────────────────────────────────────────────────

describe("autoApproveOrgApplication — 승인 조건 (엄격)", () => {
    it("기관명이 일치하지 않으면 pending 을 유지하고 검증 상세만 기록한다", async () => {
        deps.analyze.mockResolvedValue(passingOcr({ nameMatch: false, extractedName: "다른기관", aiVerified: false }));

        await createAndRun(pendingOrg());

        expect(org().status).toBe("pending");
        expect(org().inviteCode).toBeUndefined();
        expect(org().approvedAt).toBeUndefined();
        expect(org().aiVerified).toBe(false);
        expect((org().aiVerifyDetail as DocData).extractedName).toBe("다른기관");
        expect(deps.sendSideEffects).not.toHaveBeenCalled();
    });

    it("고유번호를 못 읽은 사업자등록증은 비영리여도 승인하지 않는다", async () => {
        deps.analyze.mockResolvedValue(passingOcr({
            documentType: "사업자등록증",
            documentCategory: "사업자등록증",
            uniqueNumber: null,
        }));

        await createAndRun(pendingOrg());

        expect(org().status).toBe("pending");
        expect(org().uniqueNumber).toBe("");
    });

    // 2026-12-13 보안 점검: 예전엔 "고유번호증이면 번호 없이도 승인"이었다. 서류는 누구나 올리므로
    // 위조 이미지 한 장으로 승인돼 알림톡·메일이 아무 번호·주소로 나갔다 — 이제 수동 검토로 남긴다.
    it("고유번호증이어도 번호를 못 읽었으면 승인하지 않고 pending 으로 남긴다", async () => {
        deps.analyze.mockResolvedValue(passingOcr({ uniqueNumber: null }));

        await createAndRun(pendingOrg());

        expect(org().status).toBe("pending");
        expect(deps.sendSideEffects).not.toHaveBeenCalled();
    });

    it("고유번호의 검증번호가 틀리면 승인하지 않는다 (지어낸 번호 차단)", async () => {
        deps.analyze.mockResolvedValue(passingOcr({ uniqueNumber: "123-82-12345" }));

        await createAndRun(pendingOrg());

        expect(org().status).toBe("pending");
        expect(deps.sendSideEffects).not.toHaveBeenCalled();
        expect(deps.consumeAutoApproveQuota).not.toHaveBeenCalled();
    });

    it("하루 자동 승인 상한을 다 썼으면 조건을 다 갖춰도 pending 으로 남긴다", async () => {
        deps.consumeAutoApproveQuota.mockResolvedValue(false);

        await createAndRun(pendingOrg());

        expect(org().status).toBe("pending");
        expect(org().inviteCode).toBeUndefined();
        expect(deps.sendSideEffects).not.toHaveBeenCalled();
        // 수동 검토를 돕는 검증 상세는 그대로 남긴다
        expect((org().aiVerifyDetail as DocData).uniqueNumber).toBe("123-82-12348");
    });

    it("승인 조건을 갖춘 건만 하루 상한을 소모한다", async () => {
        await createAndRun(pendingOrg());

        expect(org().status).toBe("approved");
        expect(deps.consumeAutoApproveQuota).toHaveBeenCalledTimes(1);
    });

    it("영리 회사(주식회사) 서류는 승인하지 않는다", async () => {
        deps.analyze.mockResolvedValue(passingOcr({
            documentType: "사업자등록증",
            documentCategory: "사업자등록증",
            uniqueNumber: "123-81-12345",
            extractedName: "주식회사 행복",
            entityType: "영리",
        }));

        await createAndRun(pendingOrg({ name: "주식회사 행복" }));

        expect(org().status).toBe("pending");
        expect(deps.sendSideEffects).not.toHaveBeenCalled();
    });

    it("비영리 점수를 넘는 사업자등록증(82 + 사회복지)은 승인한다", async () => {
        deps.analyze.mockResolvedValue(passingOcr({
            documentType: "사업자등록증",
            documentCategory: "사업자등록증",
            uniqueNumber: "123-82-54329",
        }));

        await createAndRun(pendingOrg());

        expect(org().status).toBe("approved");
    });

    it("판독 불가 서류는 승인하지 않는다 (자동 거절도 하지 않는다)", async () => {
        deps.analyze.mockResolvedValue(passingOcr({ legible: false, documentCategory: "판독불가" }));

        await createAndRun(pendingOrg());

        expect(org().status).toBe("pending");
    });
});

// ── 쓰기 · 부수효과 ─────────────────────────────────────────────────────

describe("autoApproveOrgApplication — 승인 시 쓰기와 알림", () => {
    it("status·approvedAt·inviteCode 와 검증 상세를 한 번에 기록한다", async () => {
        await createAndRun(pendingOrg());

        expect(db.updates).toHaveLength(1);
        expect(db.updates[0].path).toBe(`organizations/${ORG_ID}`);
        expect(db.updates[0].data).toEqual({
            status: "approved",
            approvedAt: SERVER_TS,
            inviteCode: "ABC123",
            inviteCodeIssuedAt: ISSUED_AT,
            aiVerified: true,
            aiVerifyDetail: {
                documentType: "고유번호증",
                documentCategory: "고유번호증",
                entityType: "비영리",
                legible: true,
                uniqueNumber: "123-82-12348",
                extractedName: ORG_NAME,
                nameMatch: true,
                address: "서울시 어딘가 1",
            },
            uniqueNumber: "123-82-12348",
            address: "서울시 어딘가 1",
        });
    });

    it("다른 기관이 이미 쓰는 초대코드는 다시 뽑는다 (중복 발급 차단)", async () => {
        // 예전에는 Math.random 결과를 중복 확인 없이 썼다. 같은 코드가 두 기관에 있으면
        // joinOrganization 의 limit(1) 조회가 어느 기관을 돌려줄지 보장되지 않는다.
        db.seed("organizations", "org-other", { status: "approved", inviteCode: "ABC123" });
        deps.generateInviteCode.mockReturnValueOnce("ABC123").mockReturnValueOnce("XYZ789");

        await createAndRun(pendingOrg());

        expect(org().inviteCode).toBe("XYZ789");
        expect(db.txQueries).toEqual(
            expect.arrayContaining([
                expect.objectContaining({
                    collection: "organizations",
                    filters: [{ field: "inviteCode", op: "==", value: "ABC123" }],
                }),
            ]),
        );
        expect(deps.sendSideEffects).toHaveBeenCalledWith(ORG_ID, expect.anything(), "XYZ789", "AutoApprove");
    });

    it("승인을 성사시킨 뒤 부수효과(알림톡·이메일)를 정확히 1회 보낸다", async () => {
        const data = pendingOrg();

        await createAndRun(data);

        expect(deps.sendSideEffects).toHaveBeenCalledTimes(1);
        expect(deps.sendSideEffects).toHaveBeenCalledWith(ORG_ID, data, "ABC123", "AutoApprove");
    });

    it("미승인 경로에서는 status 필드를 쓰지 않는다", async () => {
        deps.analyze.mockResolvedValue(passingOcr({ nameMatch: false }));

        await createAndRun(pendingOrg());

        expect(db.updates).toHaveLength(1);
        expect(db.updates[0].data).not.toHaveProperty("status");
        expect(db.updates[0].data).not.toHaveProperty("inviteCode");
        expect(db.updates[0].data).not.toHaveProperty("approvedAt");
    });
});

// ── 중복 신청 ───────────────────────────────────────────────────────────

describe("autoApproveOrgApplication — 중복 신청 방지", () => {
    it.each(["pending", "approved"])("같은 고유번호의 %s 기관이 있으면 승인을 보류한다", async (status) => {
        db.seed("organizations", "existing", { status, name: "기존기관", uniqueNumber: "123-82-12348" });

        await createAndRun(pendingOrg());

        expect(org().status).toBe("pending");
        expect(org().aiVerifyDetail).toBeDefined();
        expect(deps.sendSideEffects).not.toHaveBeenCalled();
        expect(db.txQueries[0].filters).toEqual([
            { field: "uniqueNumber", op: "==", value: "123-82-12348" },
            { field: "status", op: "in", value: ["pending", "approved"] },
        ]);
    });

    it.each(["rejected", "withdrawn", "deleted"])("같은 고유번호라도 %s 기관은 중복으로 보지 않는다", async (status) => {
        db.seed("organizations", "old", { status, uniqueNumber: "123-82-12348" });

        await createAndRun(pendingOrg());

        expect(org().status).toBe("approved");
    });

    it("번호가 없으면 같은 이름의 진행 중 기관을 중복으로 본다", async () => {
        deps.analyze.mockResolvedValue(passingOcr({ uniqueNumber: null }));
        db.seed("organizations", "same-name", { status: "approved", name: ORG_NAME });

        await createAndRun(pendingOrg());

        expect(org().status).toBe("pending");
        expect(deps.sendSideEffects).not.toHaveBeenCalled();
    });

    it("자기 자신(pending)은 중복으로 세지 않는다", async () => {
        await createAndRun(pendingOrg({ uniqueNumber: "123-82-12348" }));

        expect(org().status).toBe("approved");
    });
});

// ── 멱등성 · 경합 ───────────────────────────────────────────────────────

describe("autoApproveOrgApplication — 멱등성과 경합", () => {
    it("OCR 도중 superAdmin 이 수동 승인하면 초대코드를 덮어쓰지 않고 발송도 하지 않는다", async () => {
        const data = pendingOrg();
        db.seed("organizations", ORG_ID, data);
        db.beforeTransaction = () => {
            db.seed("organizations", ORG_ID, { ...data, status: "approved", inviteCode: "MANUAL" });
        };

        await processOrgApplication(ORG_ID, data, IMAGE, deps);

        expect(org().inviteCode).toBe("MANUAL");
        expect(db.updates).toEqual([]);
        expect(deps.sendSideEffects).not.toHaveBeenCalled();
    });

    it("트랜잭션 직전에 문서가 삭제되면 아무것도 쓰지 않는다", async () => {
        const data = pendingOrg();
        db.seed("organizations", ORG_ID, data);
        db.beforeTransaction = () => {
            db.store.get("organizations")!.delete(ORG_ID);
        };

        await processOrgApplication(ORG_ID, data, IMAGE, deps);

        expect(db.updates).toEqual([]);
        expect(deps.sendSideEffects).not.toHaveBeenCalled();
    });

    it("같은 생성 이벤트가 두 번 전달돼도 승인·발송은 1회뿐이다", async () => {
        const data = pendingOrg();
        db.seed("organizations", ORG_ID, data);

        await processOrgApplication(ORG_ID, data, IMAGE, deps);
        deps.generateInviteCode.mockReturnValue("ZZZ999");
        await processOrgApplication(ORG_ID, data, IMAGE, deps);

        expect(deps.sendSideEffects).toHaveBeenCalledTimes(1);
        expect(deps.analyze).toHaveBeenCalledTimes(1);
        expect(org().inviteCode).toBe("ABC123");
    });

    it("문서 생성(created) 이벤트에만 반응하므로 자기 update 로 다시 트리거되지 않는다", () => {
        const endpoint = (autoApproveOrgApplication as unknown as {
            __endpoint: { eventTrigger: { eventType: string } };
        }).__endpoint;
        expect(endpoint.eventTrigger.eventType).toBe("google.cloud.firestore.document.v1.created");
    });
});

// ── 실패 ────────────────────────────────────────────────────────────────

describe("autoApproveOrgApplication — 실패 처리", () => {
    it("OCR 분석이 실패하면 throw 하지 않고 pending 유지 + 에러 보고한다", async () => {
        deps.analyze.mockRejectedValue(new Error("gemini down"));

        await expect(createAndRun(pendingOrg())).resolves.toBeUndefined();

        expect(org().status).toBe("pending");
        expect(db.updates).toEqual([]);
        expect(deps.reportError).toHaveBeenCalledWith(
            expect.objectContaining({ message: "gemini down" }),
            { context: "autoApproveOrgApplication", orgId: ORG_ID },
        );
    });

    it("증빙 다운로드가 실패해도 throw 하지 않고 pending 유지한다", async () => {
        deps.downloadFile.mockRejectedValue(new Error("no such object"));

        await expect(createAndRun(pendingOrg())).resolves.toBeUndefined();

        expect(org().status).toBe("pending");
        expect(deps.analyze).not.toHaveBeenCalled();
        expect(deps.reportError).toHaveBeenCalledTimes(1);
    });

    it("부수효과 발송이 실패해도 승인은 유지되고 throw 하지 않는다", async () => {
        deps.sendSideEffects.mockRejectedValue(new Error("alimtalk down"));

        await expect(createAndRun(pendingOrg())).resolves.toBeUndefined();

        expect(org().status).toBe("approved");
        expect(deps.reportError).toHaveBeenCalledTimes(1);
    });
});

describe("autoApproveOrgApplication — 배포 설정", () => {
    it("서울 리전·512MiB 이고 minInstances 를 두지 않는다 (do-not-reintroduce R4)", () => {
        const endpoint = (autoApproveOrgApplication as unknown as {
            __endpoint: { region?: string[]; availableMemoryMb?: number; minInstances?: unknown };
        }).__endpoint;
        expect(endpoint.region).toEqual(["asia-northeast3"]);
        expect(endpoint.availableMemoryMb).toBe(512);
        // 미지정은 숫자가 아닌 리셋 센티널로 들어온다. 양수면 상시 워밍 재도입이다.
        const min = endpoint.minInstances;
        expect(typeof min === "number" && min > 0).toBe(false);
    });
});
