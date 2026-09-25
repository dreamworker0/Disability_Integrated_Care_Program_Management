/**
 * 고유번호증 노출 차단 테스트.
 *
 * 예전에는 토큰 다운로드 URL 을 기관 문서(직원도 읽음)에 저장해, 직원이 그 URL 로 증빙서류를 열 수
 * 있었다. 이제 기관 문서에는 객체 경로만 두고, 과거 URL 필드는 정리 스케줄러가 지운다.
 * ocrDocument 의 경로 인가도 storage.rules 와 같은 범위(superAdmin·해당 기관 admin)로 좁혔다.
 */
import { FieldValue } from "firebase-admin/firestore";
import { certificatePathOf, extractStoragePath } from "../utils/certificatePath";
import { cleanupCertificateFor, type CertificateBucket } from "../scheduler/cleanupCertificateImages";
import { assertStoragePathAuthorized } from "../api/ocrDocument";

const ORG = "org-A";
const PATH = `organizations/${ORG}/uniqueNumberImage.jpg`;
const LEGACY_URL =
    `https://firebasestorage.googleapis.com/v0/b/b.firebasestorage.app/o/${encodeURIComponent(PATH)}?alt=media&token=secret`;

describe("certificatePathOf", () => {
    it("경로 필드를 우선한다", () => {
        expect(certificatePathOf({ uniqueNumberImagePath: PATH, uniqueNumberImageUrl: "x" })).toBe(PATH);
    });

    it("과거 문서는 토큰 URL 에서 경로를 추출한다(토큰은 버린다)", () => {
        expect(certificatePathOf({ uniqueNumberImageUrl: LEGACY_URL })).toBe(PATH);
        expect(extractStoragePath(LEGACY_URL)).not.toContain("token");
    });

    it("둘 다 없거나 빈 값이면 null", () => {
        expect(certificatePathOf({})).toBeNull();
        expect(certificatePathOf({ uniqueNumberImagePath: "", uniqueNumberImageUrl: "" })).toBeNull();
        expect(certificatePathOf(undefined)).toBeNull();
    });
});

function fakeBucket(existing: string[]) {
    const deleted: string[] = [];
    const bucket: CertificateBucket = {
        file: (path) => ({
            exists: async () => [existing.includes(path)] as [boolean],
            delete: async () => { deleted.push(path); },
        }),
    };
    return { bucket, deleted };
}

describe("cleanupCertificateFor", () => {
    it("파일을 지우고 경로·과거 URL 필드를 모두 삭제한다", async () => {
        const { bucket, deleted } = fakeBucket([PATH]);
        const update = jest.fn().mockResolvedValue(undefined);

        await expect(cleanupCertificateFor(ORG, { uniqueNumberImagePath: PATH }, bucket, { update })).resolves.toBe(true);

        expect(deleted).toEqual([PATH]);
        const written = update.mock.calls[0][0];
        expect(Object.keys(written).sort()).toEqual(["uniqueNumberImagePath", "uniqueNumberImageUrl"]);
        expect(written.uniqueNumberImageUrl.isEqual(FieldValue.delete())).toBe(true);
    });

    it("과거 URL 만 있는 문서도 정리한다(토큰 URL 노출 제거)", async () => {
        const { bucket, deleted } = fakeBucket([PATH]);
        const update = jest.fn().mockResolvedValue(undefined);

        await cleanupCertificateFor(ORG, { uniqueNumberImageUrl: LEGACY_URL }, bucket, { update });

        expect(deleted).toEqual([PATH]);
        expect(update).toHaveBeenCalledTimes(1);
    });

    it("파일이 이미 없어도 필드는 지운다", async () => {
        const { bucket, deleted } = fakeBucket([]);
        const update = jest.fn().mockResolvedValue(undefined);

        await expect(cleanupCertificateFor(ORG, { uniqueNumberImagePath: PATH }, bucket, { update })).resolves.toBe(true);

        expect(deleted).toEqual([]);
        expect(update).toHaveBeenCalledTimes(1);
    });

    it("지울 대상이 없으면 아무것도 하지 않는다", async () => {
        const { bucket } = fakeBucket([PATH]);
        const update = jest.fn();

        await expect(cleanupCertificateFor(ORG, {}, bucket, { update })).resolves.toBe(false);
        expect(update).not.toHaveBeenCalled();
    });

    it("필드가 다른 기관 경로를 가리켜도 그 파일은 지우지 않는다", async () => {
        const foreign = "organizations/org-B/uniqueNumberImage.jpg";
        const { bucket, deleted } = fakeBucket([foreign]);
        const update = jest.fn().mockResolvedValue(undefined);

        await cleanupCertificateFor(ORG, { uniqueNumberImagePath: foreign }, bucket, { update });

        expect(deleted).not.toContain(foreign);
    });
});

describe("ocrDocument assertStoragePathAuthorized", () => {
    it("superAdmin 은 모든 기관 경로를 허용", () => {
        expect(() => assertStoragePathAuthorized(PATH, "superAdmin", undefined)).not.toThrow();
    });

    it("해당 기관 admin 은 허용", () => {
        expect(() => assertStoragePathAuthorized(PATH, "admin", ORG)).not.toThrow();
    });

    it("같은 기관 직원은 거부 (예전에는 역할을 보지 않아 허용됐다)", () => {
        expect(() => assertStoragePathAuthorized(PATH, "employee", ORG)).toThrow("권한");
    });

    it("다른 기관 admin, 기관 없는 사용자는 거부", () => {
        expect(() => assertStoragePathAuthorized(PATH, "admin", "org-B")).toThrow();
        expect(() => assertStoragePathAuthorized(PATH, undefined, undefined)).toThrow();
    });

    it("경로 탈출·기관 경로 밖은 거부", () => {
        expect(() => assertStoragePathAuthorized("organizations/org-A/../org-B/x.jpg", "admin", ORG)).toThrow();
        expect(() => assertStoragePathAuthorized("/organizations/org-A/x.jpg", "admin", ORG)).toThrow();
        expect(() => assertStoragePathAuthorized("feedbacks/u/x.jpg", "superAdmin", undefined)).toThrow();
    });
});
