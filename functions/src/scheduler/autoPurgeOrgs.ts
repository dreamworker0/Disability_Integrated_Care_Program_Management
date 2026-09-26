/**
 * autoPurgeOrgs — 매주 일요일 새벽 4시(KST) soft-deleted/탈퇴 기관 30일 후 영구 삭제
 * 대상: status === 'deleted'(슈퍼관리자 삭제) 또는 'withdrawn'(기관 자진 탈퇴).
 * 두 경우 모두 deletedAt 을 설정하므로 deletedAt <= 30일전 기준으로 함께 purge 한다.
 *
 * 삭제 범위: organizations/{orgId} 문서 + users(organizationId == orgId) 문서, 그리고 그
 * 사용자들의 Custom Claims 초기화·refresh token 폐기(Auth 계정 자체는 지우지 않는다).
 * orgId 로 격리된 업무 컬렉션(activityRecords, beneficiaries 등)·Storage 파일은 이 함수가
 * 건드리지 않는다 — 범위는 `__tests__/autoPurgeOrgs.test.ts` 가 고정한다.
 */
import { getFirestore, type Firestore } from "firebase-admin/firestore";
import { onSchedule } from "firebase-functions/v2/scheduler";
import { revokeManyUserAccess } from "../utils/authRevocation";

/** 영구 삭제 유예 기간(일). soft-delete/탈퇴 시각(deletedAt)부터 이 일수가 지나면 purge 대상. */
export const PURGE_GRACE_DAYS = 30;

export interface AutoPurgeDeps {
    db: Firestore;
    /** 기준 시각 — 테스트에서 경계값을 고정하기 위해 주입한다. 기본값은 실행 시각. */
    now?: Date;
    revokeMany?: (uids: string[]) => Promise<void>;
}

/**
 * purge 본체 — 스케줄 래퍼와 분리해 의존성을 주입받는다
 * (테스트용, backupFirestore 의 resolveBackupBucket 패턴). 동작은 분리 전 onSchedule 인라인 본문과 동일하다.
 */
export async function runAutoPurgeOrgs(deps: AutoPurgeDeps): Promise<void> {
    const { db, revokeMany = revokeManyUserAccess } = deps;
    const thirtyDaysAgo = deps.now ? new Date(deps.now.getTime()) : new Date();
    thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - PURGE_GRACE_DAYS);

    try {
        // status === 'deleted'(운영자 삭제) + 'withdrawn'(자진 탈퇴) 모두 대상
        const [deletedSnap, withdrawnSnap] = await Promise.all([
            db
                .collection("organizations")
                .where("status", "==", "deleted")
                .where("deletedAt", "<=", thirtyDaysAgo)
                .get(),
            db
                .collection("organizations")
                .where("status", "==", "withdrawn")
                .where("deletedAt", "<=", thirtyDaysAgo)
                .get(),
        ]);

        const purgeTargets = [...deletedSnap.docs, ...withdrawnSnap.docs];

        if (purgeTargets.length === 0) {
            console.log("No organizations to purge.");
            return;
        }

        let totalPurged = 0;

        for (const orgDoc of purgeTargets) {
            const orgId = orgDoc.id;
            const orgName = (orgDoc.data().name as string) || orgId;

            try {
                const usersSnap = await db
                    .collection("users")
                    .where("organizationId", "==", orgId)
                    .get();

                const memberUids = usersSnap.docs.map((userDoc) => userDoc.id);

                const batch = db.batch();
                usersSnap.docs.forEach((userDoc) => {
                    batch.delete(userDoc.ref);
                });
                batch.delete(orgDoc.ref);
                await batch.commit();

                // 영구삭제 확정 후 잔존 세션 토큰까지 폐기 (탈퇴 시 미회수됐을 경우 대비)
                await revokeMany(memberUids);

                totalPurged++;
                console.log(`Purged org "${orgName}" (${orgId}) with ${usersSnap.size} users`);
            } catch (err: unknown) {
                console.error(`Failed to purge org "${orgName}" (${orgId}):`, (err as Error).message);
            }
        }

        console.log(`Auto-purge complete: ${totalPurged} organizations permanently deleted.`);
    } catch (err: unknown) {
        console.error("Auto-purge failed:", (err as Error).message);
    }
}

export const autoPurgeOrgs = onSchedule(
    {
        schedule: "0 4 * * 0", // 매주 일요일 04:00 KST (timeZone 이 Asia/Seoul 이므로 KST 기준)
        timeZone: "Asia/Seoul",
        retryCount: 1,
    },
    async function () {
        await runAutoPurgeOrgs({ db: getFirestore() });
    }
);
