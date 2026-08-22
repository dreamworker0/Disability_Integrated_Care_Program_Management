/**
 * cleanupCertificateImages — 매일 KST 새벽 4시 실행
 * 승인 후 30일 경과한 기관의 고유번호증 사본을 Storage에서 삭제하고
 * Firestore uniqueNumberImageUrl 필드를 초기화한다.
 */
import { getFirestore } from "firebase-admin/firestore";
import { getStorage } from "firebase-admin/storage";
import { onSchedule } from "firebase-functions/v2/scheduler";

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
            // 승인된 기관 중 approvedAt이 30일 이전이고 uniqueNumberImageUrl이 존재하는 기관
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
                const imageUrl = data.uniqueNumberImageUrl as string;

                // 이미 삭제되었거나 비어있으면 스킵
                if (!imageUrl) continue;

                const orgName = (data.name as string) || orgId;

                try {
                    // Storage에서 파일 삭제 (jpg, pdf 모두 시도)
                    const extensions = ["jpg", "pdf"];
                    for (const ext of extensions) {
                        const filePath = `organizations/${orgId}/uniqueNumberImage.${ext}`;
                        const file = bucket.file(filePath);
                        const [exists] = await file.exists();
                        if (exists) {
                            await file.delete();
                            console.log(`Deleted: ${filePath}`);
                        }
                    }

                    // Firestore URL 필드 초기화
                    await orgDoc.ref.update({ uniqueNumberImageUrl: "" });
                    totalCleaned++;
                    console.log(`Cleaned certificate for "${orgName}" (${orgId})`);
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
