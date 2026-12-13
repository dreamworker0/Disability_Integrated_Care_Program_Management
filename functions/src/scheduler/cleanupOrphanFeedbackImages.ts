/**
 * cleanupOrphanFeedbackImages — 매일 KST 04:30 실행
 *
 * 어떤 의견(feedbacks) 문서도 가리키지 않는 첨부 사진(`feedbacks/{uid}/…`)을 지운다.
 *
 * ## 왜 필요한가
 *
 * storage.rules 는 로그인 사용자의 본인 폴더 업로드를 허용하지만, 규칙으로는 **개수**를 셀 수 없다.
 * 의견을 보내지 않고 사진만 반복해서 올리면 저장 공간(요금)이 끝없이 늘어날 수 있었다
 * (2026-12-13 보안 점검). 정상 흐름에서도 업로드 뒤 의견 저장이 실패하면 사진만 남는다.
 * 의견이 가리키는 사진만 남기고 나머지를 지워 이 공간을 회수한다.
 *
 * 올리는 중인 사진을 지우지 않도록 만든 지 하루가 지난 파일만 본다.
 */
import { getFirestore } from "firebase-admin/firestore";
import { getStorage } from "firebase-admin/storage";
import { onSchedule } from "firebase-functions/v2/scheduler";
import { allowedFeedbackBuckets, parseFeedbackImagePath } from "../utils/feedbackImage";

/** 만든 지 이 시간이 지나야 정리 대상이 된다 — 업로드와 의견 저장 사이의 여유. */
export const ORPHAN_GRACE_MS = 24 * 60 * 60 * 1000;

export interface StoredImage {
    name: string;
    /** ISO 시각. 없거나 읽을 수 없으면 지우지 않는다. */
    timeCreated?: string;
}

/**
 * 지울 사진 경로를 고른다.
 *
 * @param images `feedbacks/` 아래 파일 목록
 * @param referenced 의견 문서가 가리키는 경로 집합
 */
export function selectOrphanImages(
    images: readonly StoredImage[],
    referenced: ReadonlySet<string>,
    nowMs: number,
    graceMs: number = ORPHAN_GRACE_MS,
): string[] {
    return images
        .filter((img) => img.name.startsWith("feedbacks/") && !referenced.has(img.name))
        .filter((img) => {
            const created = img.timeCreated ? Date.parse(img.timeCreated) : NaN;
            return Number.isFinite(created) && nowMs - created >= graceMs;
        })
        .map((img) => img.name);
}

/** 의견 문서들이 가리키는 사진 경로 집합. 남의 폴더·다른 버킷을 가리키는 값은 무시한다. */
export function referencedImagePaths(
    docs: ReadonlyArray<Record<string, unknown>>,
    buckets: Set<string>,
): Set<string> {
    const paths = new Set<string>();
    for (const d of docs) {
        const authorUid = typeof d.authorUid === "string" ? d.authorUid : "";
        const urls = Array.isArray(d.imageUrls) ? d.imageUrls : [];
        for (const url of urls) {
            const path = parseFeedbackImagePath(url, authorUid, buckets);
            if (path) paths.add(path);
        }
    }
    return paths;
}

export const cleanupOrphanFeedbackImages = onSchedule(
    {
        schedule: "30 4 * * *", // 매일 04:30 KST
        region: "asia-northeast3",
        timeZone: "Asia/Seoul",
        retryCount: 0,
    },
    async function () {
        const bucket = getStorage().bucket();
        try {
            const [files] = await bucket.getFiles({ prefix: "feedbacks/" });
            if (files.length === 0) {
                console.log("[cleanupOrphanFeedbackImages] 첨부 사진 없음");
                return;
            }

            const snap = await getFirestore().collection("feedbacks").select("authorUid", "imageUrls").get();
            const referenced = referencedImagePaths(snap.docs.map((doc) => doc.data()), allowedFeedbackBuckets());

            const orphans = selectOrphanImages(
                files.map((f) => ({ name: f.name, timeCreated: f.metadata.timeCreated })),
                referenced,
                Date.now(),
            );

            let deleted = 0;
            for (const name of orphans) {
                try {
                    await bucket.file(name).delete({ ignoreNotFound: true });
                    deleted++;
                } catch (err: unknown) {
                    console.error(`[cleanupOrphanFeedbackImages] 삭제 실패: ${name}`, (err as Error).message);
                }
            }
            console.log(
                `[cleanupOrphanFeedbackImages] 파일 ${files.length}개 중 의견이 가리키지 않는 ${orphans.length}개, 삭제 ${deleted}개`,
            );
        } catch (err: unknown) {
            console.error("[cleanupOrphanFeedbackImages] 정리 실패:", (err as Error).message);
        }
    },
);
