/**
 * cleanupOrphanFeedbackImages — 어떤 의견도 가리키지 않는 첨부 사진만 지운다.
 *
 * storage.rules 는 업로드 개수를 셀 수 없어, 의견 없이 사진만 반복해 올리면 저장 공간이 계속
 * 늘었다(2026-12-13 보안 점검). 지우면 안 되는 것(의견이 가리키는 사진, 올리는 중인 사진)과
 * 지워야 하는 것을 고정한다.
 */
jest.mock("firebase-admin/firestore", () => ({ getFirestore: jest.fn() }));
jest.mock("firebase-admin/storage", () => ({ getStorage: jest.fn() }));
jest.mock("firebase-functions/v2/scheduler", () => ({ onSchedule: (_opts: unknown, fn: unknown) => fn }));

import {
    ORPHAN_GRACE_MS,
    referencedImagePaths,
    selectOrphanImages,
} from "../scheduler/cleanupOrphanFeedbackImages";

const BUCKET = "disability-integrated-care.firebasestorage.app";
const BUCKETS = new Set([BUCKET]);
const NOW = Date.parse("2026-12-13T00:00:00Z");
const OLD = new Date(NOW - ORPHAN_GRACE_MS - 1000).toISOString();
const FRESH = new Date(NOW - 60 * 1000).toISOString();

const url = (path: string, bucket = BUCKET) =>
    `https://firebasestorage.googleapis.com/v0/b/${bucket}/o/${encodeURIComponent(path)}?alt=media&token=t`;

describe("referencedImagePaths", () => {
    it("의견이 가리키는 본인 폴더 사진 경로를 모은다", () => {
        const paths = referencedImagePaths(
            [{ authorUid: "u1", imageUrls: [url("feedbacks/u1/1727000000000_0.jpg")] }],
            BUCKETS,
        );
        expect([...paths]).toEqual(["feedbacks/u1/1727000000000_0.jpg"]);
    });

    it("남의 폴더·다른 버킷·문자열이 아닌 값은 무시한다 (남의 사진을 살려 두는 데 쓸 수 없다)", () => {
        const paths = referencedImagePaths(
            [
                { authorUid: "attacker", imageUrls: [url("feedbacks/victim/1727000000000_0.jpg")] },
                { authorUid: "u1", imageUrls: [url("feedbacks/u1/1727000000000_1.jpg", "other-bucket")] },
                { authorUid: "u1", imageUrls: [42, null] },
                { authorUid: "u1", imageUrls: "not-a-list" },
                { imageUrls: [url("feedbacks/u1/1727000000000_2.jpg")] },
            ],
            BUCKETS,
        );
        expect(paths.size).toBe(0);
    });
});

describe("selectOrphanImages", () => {
    const referenced = new Set(["feedbacks/u1/keep.jpg"]);

    it("하루 지난, 의견이 가리키지 않는 사진만 고른다", () => {
        expect(
            selectOrphanImages(
                [
                    { name: "feedbacks/u1/keep.jpg", timeCreated: OLD },
                    { name: "feedbacks/u1/orphan.jpg", timeCreated: OLD },
                    { name: "feedbacks/u2/fresh.jpg", timeCreated: FRESH },
                ],
                referenced,
                NOW,
            ),
        ).toEqual(["feedbacks/u1/orphan.jpg"]);
    });

    it("만든 시각을 모르면 지우지 않는다", () => {
        expect(
            selectOrphanImages(
                [
                    { name: "feedbacks/u1/a.jpg" },
                    { name: "feedbacks/u1/b.jpg", timeCreated: "not-a-date" },
                ],
                referenced,
                NOW,
            ),
        ).toEqual([]);
    });

    it("feedbacks/ 밖의 파일은 절대 고르지 않는다", () => {
        expect(
            selectOrphanImages(
                [{ name: "organizations/o1/uniqueNumberImage.jpg", timeCreated: OLD }],
                referenced,
                NOW,
            ),
        ).toEqual([]);
    });
});
