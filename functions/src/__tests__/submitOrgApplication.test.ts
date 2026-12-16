/**
 * submitOrgApplication — 기관 가입 신청 접수의 입력 검증·서류 판별·저장 형태.
 *
 * MIME·IP 상한·일일 OCR 캡은 publicEndpointCostGuards.test.ts 가 맡는다. 여기서는 그 밖의 경로를 고정한다.
 *   - 필수 값·용량 검증은 레이트리밋 카운터·OCR·업로드보다 먼저 거부한다.
 *   - 이메일은 정규화(trim·소문자)해 레이트리밋 키와 저장 값에 같이 쓴다. 이메일 상한 초과는 OCR 전에 막는다.
 *   - 서류 판별 block 은 업로드·문서 생성 없이 신청자에게 사유를 돌려준다. OCR 장애는 접수를 막지 않는다.
 *   - 저장 문서: pending 상태, 토큰 URL 이 아닌 객체 경로만, OCR 결과는 autoApprove 가 재사용할 형태로.
 *   - 업로드 실패는 internal 로 감싸고 기관 문서를 만들지 않는다.
 */
import { HttpsError, type CallableRequest } from "firebase-functions/v2/https";

const mockCheckRateLimitByUid = jest.fn();
const mockCheckRateLimitByIp = jest.fn();
jest.mock("../utils/rateLimit", () => ({
    checkRateLimitByUid: (...a: unknown[]) => mockCheckRateLimitByUid(...a),
    checkRateLimitByIp: (...a: unknown[]) => mockCheckRateLimitByIp(...a),
    clientIpOf: jest.requireActual("../utils/rateLimit").clientIpOf,
}));

const mockOrgSet = jest.fn().mockResolvedValue(undefined);
jest.mock("firebase-admin/firestore", () => ({
    getFirestore: () => ({
        collection: () => ({ doc: () => ({ id: "org-new", set: mockOrgSet }) }),
    }),
    FieldValue: { serverTimestamp: () => "SERVER_TS" },
}));

const mockFileSave = jest.fn().mockResolvedValue(undefined);
const mockBucketFile = jest.fn((_path: string) => ({ save: mockFileSave }));
jest.mock("firebase-admin/storage", () => ({
    getStorage: () => ({ bucket: () => ({ file: (path: string) => mockBucketFile(path) }) }),
}));
jest.mock("firebase-functions/params", () => ({
    defineSecret: () => ({ value: () => "test-key" }),
}));

const mockAnalyze = jest.fn();
jest.mock("../utils/orgDocumentOcr", () => ({
    analyzeOrgDocument: (...a: unknown[]) => mockAnalyze(...a),
}));
jest.mock("../utils/helpers", () => ({
    log: jest.fn(),
    wrapHandler: (_name: string, fn: unknown) => fn,
}));

import { submitOrgApplication } from "../api/submitOrgApplication";

type Runnable = { run: (req: unknown) => Promise<unknown> };
const callOrgApp = (data: Record<string, unknown>) =>
    (submitOrgApplication as unknown as Runnable).run({
        data,
        rawRequest: { ip: "1.2.3.4", headers: {} },
    } as unknown as CallableRequest);

const IMAGE_BYTES = Buffer.from("fake-image-bytes");

const validApplication = (overrides: Record<string, unknown> = {}) => ({
    orgName: "  행복복지관 ",
    applicantName: " 홍길동 ",
    applicantEmail: "  Apply@Example.COM ",
    applicantPhone: " 010-0000-0000 ",
    message: "  잘 부탁드립니다  ",
    imageBase64: IMAGE_BYTES.toString("base64"),
    imageMimeType: "image/jpeg",
    ...overrides,
});

/** 비영리 고유번호증 + 기관명 일치 → 정책상 pass */
const passOcr = {
    documentType: "고유번호증",
    documentCategory: "고유번호증",
    entityType: "비영리",
    legible: true,
    uniqueNumber: "123-80-00001",
    extractedName: "행복복지관",
    nameMatch: true,
    address: "서울시 어딘가",
    aiVerified: true,
    raw: "{}",
};

async function errorOf(p: Promise<unknown>): Promise<HttpsError> {
    const err = await p.then(
        () => {
            throw new Error("에러를 기대했지만 성공했다");
        },
        (e: unknown) => e,
    );
    expect(err).toBeInstanceOf(HttpsError);
    return err as HttpsError;
}

function expectNothingStored() {
    expect(mockFileSave).not.toHaveBeenCalled();
    expect(mockOrgSet).not.toHaveBeenCalled();
}

beforeEach(() => {
    jest.clearAllMocks();
    mockCheckRateLimitByUid.mockResolvedValue(undefined);
    mockCheckRateLimitByIp.mockResolvedValue(false);
    mockAnalyze.mockResolvedValue(passOcr);
    mockFileSave.mockResolvedValue(undefined);
    mockOrgSet.mockResolvedValue(undefined);
});

describe("submitOrgApplication — 입력 검증", () => {
    it.each(["orgName", "applicantName", "applicantEmail", "applicantPhone"])(
        "%s 가 없으면 레이트리밋 카운터를 쓰기 전에 invalid-argument",
        async (field) => {
            const err = await errorOf(callOrgApp(validApplication({ [field]: "" })));
            expect(err.code).toBe("invalid-argument");
            expect(mockCheckRateLimitByUid).not.toHaveBeenCalled();
            expect(mockCheckRateLimitByIp).not.toHaveBeenCalled();
            expectNothingStored();
        },
    );

    // 초대 코드 알림톡이 이 번호로 가므로 유선 번호는 받지 않는다 (화면의 isMobilePhoneNumber 와 같은 규칙)
    it.each(["02-123-4567", "031-123-4567", "070-1234-5678", "1588-1234", "010-1234-567"])(
        "휴대폰이 아닌 번호(%s)는 레이트리밋 카운터를 쓰기 전에 invalid-argument",
        async (phone) => {
            const err = await errorOf(callOrgApp(validApplication({ applicantPhone: phone })));
            expect(err.code).toBe("invalid-argument");
            expect(mockCheckRateLimitByUid).not.toHaveBeenCalled();
            expect(mockCheckRateLimitByIp).not.toHaveBeenCalled();
            expectNothingStored();
        },
    );

    // 2026-12-13 보안 점검: 형식이 틀린 요청이 TypeError 로 터지면 시스템 오류 경보(Discord·Sentry)가
    // 나갔다. 로그인 없이 반복할 수 있어 진짜 경보를 묻을 수 있었다 → 모두 invalid-argument 로 끝나야 한다.
    it.each([
        ["본문 없음(null)", null],
        ["본문이 문자열", "hello"],
        ["이메일이 숫자", validApplication({ applicantEmail: 1 })],
        ["기관명이 객체", validApplication({ orgName: { a: 1 } })],
        ["이미지가 숫자", validApplication({ imageBase64: 123 })],
        ["메시지가 배열", validApplication({ message: ["x"] })],
    ])("형식이 틀린 요청(%s)은 TypeError 가 아니라 invalid-argument", async (_label, data) => {
        const err = await errorOf((submitOrgApplication as unknown as Runnable).run({
            data,
            rawRequest: { ip: "1.2.3.4", headers: {} },
        }));
        expect(err.code).toBe("invalid-argument");
        expectNothingStored();
    });

    // 승인 메일이 이 주소로 간다 — 주소 하나만 받는다(쉼표로 여러 명에게 보내기 차단).
    it.each([
        "a@x.com,b@y.com",
        "a@x.com; b@y.com",
        "a b@x.com",
        "a/b@x.com",
        "<a@x.com>",
        "no-at-sign",
        `${"a".repeat(250)}@x.com`,
    ])("이메일 주소 하나가 아닌 값(%s)은 invalid-argument", async (email) => {
        const err = await errorOf(callOrgApp(validApplication({ applicantEmail: email })));
        expect(err.code).toBe("invalid-argument");
        expect(mockCheckRateLimitByUid).not.toHaveBeenCalled();
        expectNothingStored();
    });

    // 기관명·이름은 승인 알림톡·메일 본문에 들어간다 — 길이와 줄바꿈·꺾쇠를 막는다.
    it.each([
        ["기관명 줄바꿈", { orgName: "행복복지관\n지금 아래 링크로 로그인하세요" }],
        ["기관명 꺾쇠", { orgName: '<a href="https://evil.example">행복</a>' }],
        ["기관명 길이 초과", { orgName: "가".repeat(101) }],
        ["이름 줄바꿈", { applicantName: "홍길동\r\n" + "x" }],
        ["이름 길이 초과", { applicantName: "가".repeat(51) }],
        ["메시지 길이 초과", { message: "가".repeat(501) }],
    ])("%s 는 invalid-argument", async (_label, overrides) => {
        const err = await errorOf(callOrgApp(validApplication(overrides)));
        expect(err.code).toBe("invalid-argument");
        expectNothingStored();
    });

    it("길이 상한 정확히(기관명 100자·이름 50자·메시지 500자)는 받는다", async () => {
        await callOrgApp(validApplication({
            orgName: "가".repeat(100),
            applicantName: "나".repeat(50),
            message: "다".repeat(500),
        }));
        expect(mockOrgSet).toHaveBeenCalled();
    });

    it.each(["010-1234-5678", "01012345678", "011-123-4567"])("휴대폰 번호(%s)는 받는다", async (phone) => {
        await callOrgApp(validApplication({ applicantPhone: phone }));
        expect(mockOrgSet).toHaveBeenCalled();
    });

    it.each([
        ["이미지 데이터", { imageBase64: "" }],
        ["MIME", { imageMimeType: "" }],
    ])("%s 가 없으면 invalid-argument", async (_label, overrides) => {
        expect((await errorOf(callOrgApp(validApplication(overrides)))).code).toBe("invalid-argument");
        expectNothingStored();
    });

    it("5MB 를 넘는 파일은 OCR·업로드 전에 out-of-range", async () => {
        const big = Buffer.alloc(5 * 1024 * 1024 + 1).toString("base64");
        expect((await errorOf(callOrgApp(validApplication({ imageBase64: big })))).code).toBe("out-of-range");
        expect(mockAnalyze).not.toHaveBeenCalled();
        expectNothingStored();
    });

    it("정확히 5MB 는 받는다", async () => {
        const edge = Buffer.alloc(5 * 1024 * 1024).toString("base64");
        await expect(callOrgApp(validApplication({ imageBase64: edge }))).resolves.toMatchObject({ success: true });
    });
});

describe("submitOrgApplication — 이메일 정규화·레이트리밋", () => {
    it("정규화한 이메일을 키로 시간당 6회 상한을 검사한다", async () => {
        await callOrgApp(validApplication());
        expect(mockCheckRateLimitByUid).toHaveBeenCalledWith("submitOrgApplication", "apply@example.com", 6, 3600);
    });

    it("이메일 상한 초과는 OCR·업로드 전에 그대로 전파한다", async () => {
        mockCheckRateLimitByUid.mockImplementation(async (name: string) => {
            if (name === "submitOrgApplication") throw new HttpsError("resource-exhausted", "too many");
        });
        expect((await errorOf(callOrgApp(validApplication()))).code).toBe("resource-exhausted");
        expect(mockAnalyze).not.toHaveBeenCalled();
        expectNothingStored();
    });
});

describe("submitOrgApplication — 접수 전 서류 판별", () => {
    it("판독 불가 서류는 업로드·문서 생성 없이 failed-precondition 으로 사유를 돌려준다", async () => {
        mockAnalyze.mockResolvedValue({ ...passOcr, legible: false, documentCategory: "판독불가" });

        const err = await errorOf(callOrgApp(validApplication()));

        expect(err.code).toBe("failed-precondition");
        expect(err.message).toContain("글자를 읽을 수 없습니다");
        expectNothingStored();
    });

    it("영리 사업자 서류는 접수를 거부한다", async () => {
        mockAnalyze.mockResolvedValue({
            ...passOcr,
            documentType: "사업자등록증",
            documentCategory: "사업자등록증",
            entityType: "영리",
            uniqueNumber: null,
            extractedName: "주식회사 행복",
        });

        const err = await errorOf(callOrgApp(validApplication()));

        expect(err.code).toBe("failed-precondition");
        expect(err.message).toContain("영리");
        expectNothingStored();
    });

    it("OCR 이 실패해도 접수는 받고, 검증 상세·건너뜀 표시를 남기지 않는다(트리거가 다시 분석)", async () => {
        mockAnalyze.mockRejectedValue(new Error("quota exceeded"));

        await expect(callOrgApp(validApplication())).resolves.toEqual({ success: true, orgId: "org-new" });

        const saved = mockOrgSet.mock.calls[0][0];
        expect(saved.aiVerified).toBe(false);
        expect(saved.aiVerifyDetail).toBeUndefined();
        expect(saved.uniqueNumber).toBeUndefined();
        expect(saved.ocrSkippedReason).toBeUndefined();
    });

    it("OCR 에는 받은 MIME 과 trim 한 기관명을 넘긴다", async () => {
        await callOrgApp(validApplication({ imageMimeType: "application/pdf" }));
        expect(mockAnalyze).toHaveBeenCalledWith(
            IMAGE_BYTES.toString("base64"),
            "application/pdf",
            "행복복지관",
            // Claude 가 기본, 실패 시 Gemini — 두 키를 함께 넘긴다(utils/aiText.ts)
            { anthropic: "test-key", gemini: "test-key" },
        );
    });
});

describe("submitOrgApplication — 저장", () => {
    it("pending 기관 문서를 trim·정규화한 값과 OCR 결과로 만든다", async () => {
        const res = await callOrgApp(validApplication());

        expect(res).toEqual({ success: true, orgId: "org-new" });
        expect(mockOrgSet).toHaveBeenCalledTimes(1);
        expect(mockOrgSet.mock.calls[0][0]).toEqual({
            name: "행복복지관",
            applicantName: "홍길동",
            applicantEmail: "apply@example.com",
            applicantPhone: "010-0000-0000",
            applicantUid: "anonymous-app",
            message: "잘 부탁드립니다",
            status: "pending",
            aiVerified: true,
            uniqueNumberImagePath: "organizations/org-new/uniqueNumberImage.jpg",
            uniqueNumber: "123-80-00001",
            address: "서울시 어딘가",
            aiVerifyDetail: {
                documentType: "고유번호증",
                documentCategory: "고유번호증",
                entityType: "비영리",
                legible: true,
                uniqueNumber: "123-80-00001",
                extractedName: "행복복지관",
                nameMatch: true,
                address: "서울시 어딘가",
            },
            createdAt: "SERVER_TS",
            updatedAt: "SERVER_TS",
        });
    });

    it("토큰 다운로드 URL 은 기관 문서에 저장하지 않는다(직원도 읽는 문서)", async () => {
        await callOrgApp(validApplication());
        const saved = mockOrgSet.mock.calls[0][0];
        expect(saved).not.toHaveProperty("uniqueNumberImageUrl");
        expect(JSON.stringify(saved)).not.toMatch(/token=|firebasestorage/);
    });

    it("메시지가 없으면 빈 문자열로 저장한다", async () => {
        await callOrgApp(validApplication({ message: undefined }));
        expect(mockOrgSet.mock.calls[0][0].message).toBe("");
    });

    it("data: URI 접두어를 떼고 원본 바이트를 기관 경로에 올린다(다운로드 토큰 메타데이터 포함)", async () => {
        await callOrgApp(validApplication({ imageBase64: `data:image/jpeg;base64,${IMAGE_BYTES.toString("base64")}` }));

        expect(mockBucketFile).toHaveBeenCalledWith("organizations/org-new/uniqueNumberImage.jpg");
        const [buf, opts] = mockFileSave.mock.calls[0] as [Buffer, { metadata: { contentType: string; metadata: Record<string, string> } }];
        expect(buf.equals(IMAGE_BYTES)).toBe(true);
        expect(opts.metadata.contentType).toBe("image/jpeg");
        expect(typeof opts.metadata.metadata.firebaseStorageDownloadTokens).toBe("string");
        expect(opts.metadata.metadata.firebaseStorageDownloadTokens.length).toBeGreaterThan(0);
    });

    it("PDF 는 .pdf 경로로 올리고 그 경로를 저장한다", async () => {
        await callOrgApp(validApplication({ imageMimeType: "application/pdf" }));

        expect(mockBucketFile).toHaveBeenCalledWith("organizations/org-new/uniqueNumberImage.pdf");
        expect(mockOrgSet.mock.calls[0][0].uniqueNumberImagePath).toBe("organizations/org-new/uniqueNumberImage.pdf");
    });

    it("업로드가 실패하면 internal 이고 기관 문서를 만들지 않는다", async () => {
        mockFileSave.mockRejectedValue(new Error("storage down"));

        expect((await errorOf(callOrgApp(validApplication()))).code).toBe("internal");
        expect(mockOrgSet).not.toHaveBeenCalled();
    });

    it("문서 저장이 실패하면 internal 로 감싼다(내부 오류 원문을 노출하지 않는다)", async () => {
        mockOrgSet.mockRejectedValue(new Error("PERMISSION_DENIED: secret detail"));

        const err = await errorOf(callOrgApp(validApplication()));
        expect(err.code).toBe("internal");
        expect(err.message).not.toContain("secret detail");
    });
});
