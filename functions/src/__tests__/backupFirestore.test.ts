/**
 * 백업 대상 버킷 해석 회귀 테스트.
 *
 * `<project>.appspot.com` 하드코딩 때문에 내보내기가 조용히 실패하던 것을 고쳤다(ADR-0008).
 * 2024년 이후 생성된 Firebase 프로젝트의 기본 버킷은 `.firebasestorage.app` 이다.
 */
import { resolveBackupBucket } from "../scheduler/backupFirestore";

const PROJECT = "disability-integrated-care";

describe("resolveBackupBucket", () => {
    it("FIREBASE_CONFIG 의 storageBucket 을 그대로 쓴다", () => {
        const config = JSON.stringify({
            projectId: PROJECT,
            storageBucket: `${PROJECT}.firebasestorage.app`,
        });
        expect(resolveBackupBucket(config, PROJECT))
            .toBe(`${PROJECT}.firebasestorage.app`);
    });

    it("gs:// 접두사가 붙어 와도 버킷 이름만 남긴다", () => {
        const config = JSON.stringify({ storageBucket: `gs://${PROJECT}.firebasestorage.app` });
        expect(resolveBackupBucket(config, PROJECT))
            .toBe(`${PROJECT}.firebasestorage.app`);
    });

    it("FIREBASE_CONFIG 가 없으면 .firebasestorage.app 으로 폴백한다 (.appspot.com 금지)", () => {
        const bucket = resolveBackupBucket(undefined, PROJECT);
        expect(bucket).toBe(`${PROJECT}.firebasestorage.app`);
        expect(bucket).not.toContain("appspot.com");
    });

    it("깨진 JSON·빈 storageBucket 도 폴백으로 처리한다", () => {
        expect(resolveBackupBucket("{not json", PROJECT))
            .toBe(`${PROJECT}.firebasestorage.app`);
        expect(resolveBackupBucket(JSON.stringify({ storageBucket: "" }), PROJECT))
            .toBe(`${PROJECT}.firebasestorage.app`);
        expect(resolveBackupBucket(JSON.stringify({ storageBucket: 42 }), PROJECT))
            .toBe(`${PROJECT}.firebasestorage.app`);
    });
});
