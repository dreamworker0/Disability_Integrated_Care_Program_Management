/**
 * cleanupCertificateImages — 매일 KST 새벽 4시 실행
 * 승인(또는 거절) 후 30일 경과한 기관의 고유번호증 사본을 Storage에서 삭제하고
 * Firestore 의 경로 필드(uniqueNumberImagePath)와 과거 토큰 URL 필드(uniqueNumberImageUrl)를 지운다.
 */
import { getFirestore, FieldValue } from "firebase-admin/firestore";
import { getStorage } from "firebase-admin/storage";
import { onSchedule } from "firebase-functions/v2/scheduler";
import { certificatePathOf } from "../utils/certificatePath";

/** 삭제에 필요한 버킷의 최소 모양 — 테스트에서 가짜로 대체한다. */
export interface CertificateBucket {
    file(path: string): { exists(): Promise<[boolean]>; delete(): Promise<unknown> };
}

/** 문서 갱신의 최소 모양 — 테스트에서 가짜로 대체한다. */
export interface CertificateOrgRef {
    update(data: Record<string, unknown>): Promise<unknown>;
}

/**
 * 한 기관의 고유번호증 사본을 지운다. 지울 대상이 없으면 false.
 *
 * 저장된 경로(또는 과거 URL 에서 추출한 경로)의 파일과 함께, 확장자가 바뀌었을 가능성에 대비해
 * 표준 경로(jpg·pdf)도 확인한다. 두 필드는 모두 삭제한다 — 과거 문서의 토큰 URL 이 남아 있으면
 * 기관 멤버가 그 URL 로 파일을 열 수 있었기 때문이다(파일이 지워져도 필드는 지운다).
 */
export async function cleanupCertificateFor(
    orgId: string,
    data: Record<string, unknown>,
    bucket: CertificateBucket,
    orgRef: CertificateOrgRef,
): Promise<boolean> {
    const storedPath = certificatePathOf(data);
    if (!storedPath) return false;

    const candidates = new Set([
        storedPath,
        `organizations/${orgId}/uniqueNumberImage.jpg`,
        `organizations/${orgId}/uniqueNumberImage.pdf`,
    ]);
    for (const path of candidates) {
        // 다른 기관 경로는 절대 지우지 않는다(필드가 오염돼 있더라도).
        if (!path.startsWith(`organizations/${orgId}/`)) continue;
        const file = bucket.file(path);
        const [exists] = await file.exists();
        if (exists) {
            await file.delete();
            console.log(`Deleted: ${path}`);
        }
    }

    await orgRef.update({
        uniqueNumberImagePath: FieldValue.delete(),
        uniqueNumberImageUrl: FieldValue.delete(),
    });
    return true;
}

export const cleanupCertificateImages = onSchedule(
    {
        schedule: "0 4 * * *", // 매일 04:00 KST (timeZone 이 Asia/Seoul 이므로 KST 기준)
        timeZone: "Asia/Seoul",
        retryCount: 1,
    },
    async function () {
        const db = getFirestore();
        const bucket = getStorage().bucket();
        const thirtyDaysAgo = new Date();
        thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);

        try {
            // 승인된 기관 중 approvedAt이 30일 이전인 기관
            const [approvedSnap, rejectedSnap] = await Promise.all([
                db.collection("organizations")
                    .where("status", "==", "approved")
                    .where("approvedAt", "<=", thirtyDaysAgo)
                    .get(),
                // 거절된 신청(수동 거절 + 접수 단계 자동 거부)의 증빙 사본도 30일 뒤 함께 지운다.
                // 남겨두면 승인되지도 않은 기관의 개인/기관 서류가 계속 쌓인다.
                db.collection("organizations")
                    .where("status", "==", "rejected")
                    .where("rejectedAt", "<=", thirtyDaysAgo)
                    .get(),
            ]);
            const targetDocs = [...approvedSnap.docs, ...rejectedSnap.docs];

            if (targetDocs.length === 0) {
                console.log("No certificate images to clean up.");
                return;
            }

            let totalCleaned = 0;

            for (const orgDoc of targetDocs) {
                const orgId = orgDoc.id;
                const data = orgDoc.data();
                const orgName = (data.name as string) || orgId;

                try {
                    if (await cleanupCertificateFor(orgId, data, bucket, orgDoc.ref)) {
                        totalCleaned++;
                        console.log(`Cleaned certificate for "${orgName}" (${orgId})`);
                    }
                } catch (err: unknown) {
                    console.error(
                        `Failed to clean certificate for "${orgName}" (${orgId}):`,
                        (err as Error).message
                    );
                }
            }

            console.log(`Certificate cleanup complete: ${totalCleaned} images deleted.`);
        } catch (err: unknown) {
            console.error("Certificate cleanup failed:", (err as Error).message);
        }
    }
);
