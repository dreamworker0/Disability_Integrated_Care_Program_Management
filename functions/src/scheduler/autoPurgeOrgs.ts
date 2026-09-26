/**
 * autoPurgeOrgs — 매주 일요일 새벽 4시(KST) soft-deleted/탈퇴 기관 30일 후 영구 삭제
 * 대상: status === 'deleted'(슈퍼관리자 삭제) 또는 'withdrawn'(기관 자진 탈퇴).
 * 두 경우 모두 deletedAt 을 설정하므로 deletedAt <= 30일전 기준으로 함께 purge 한다.
 *
 * 삭제 범위는 utils/purgeOrganization.ts 의 purgeOrganizationData 가 정한다 — 기관의 업무 데이터·
 * 사용자 문서·로그인 계정·Storage 파일을 모두 지우고 결제 기록(orders·payments)만 남긴다.
 * (2026-09-26 이전에는 기관 문서와 users 문서만 지워 이용자 개인정보가 남았다.)
 * superAdmin 화면의 즉시 영구 삭제(api/purgeOrganization)도 같은 함수를 쓴다.
 */
import { getFirestore, type Firestore } from "firebase-admin/firestore";
import { onSchedule } from "firebase-functions/v2/scheduler";
import { defaultPurgeDeps, purgeOrganizationData, type PurgeReport } from "../utils/purgeOrganization";
import { log } from "../utils/helpers";

/** 영구 삭제 유예 기간(일). soft-delete/탈퇴 시각(deletedAt)부터 이 일수가 지나면 purge 대상. */
export const PURGE_GRACE_DAYS = 30;

export interface AutoPurgeDeps {
    db: Firestore;
    /** 기준 시각 — 테스트에서 경계값을 고정하기 위해 주입한다. 기본값은 실행 시각. */
    now?: Date;
    /** 기관 하나를 영구 삭제한다. 기본값은 purgeOrganizationData(운영 의존성). */
    purgeOrg?: (orgId: string) => Promise<PurgeReport>;
}

/**
 * purge 본체 — 스케줄 래퍼와 분리해 의존성을 주입받는다
 * (테스트용, backupFirestore 의 resolveBackupBucket 패턴). 동작은 분리 전 onSchedule 인라인 본문과 동일하다.
 */
export async function runAutoPurgeOrgs(deps: AutoPurgeDeps): Promise<void> {
    const { db } = deps;
    const purgeOrg = deps.purgeOrg ?? ((orgId: string) => purgeOrganizationData(orgId, defaultPurgeDeps()));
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
                const report = await purgeOrg(orgId);
                totalPurged++;
                log("INFO", "autoPurgeOrgs", "기관 영구 삭제 완료", {
                    orgId,
                    orgName,
                    deletedDocs: report.deletedDocs,
                    deletedAuthUsers: report.deletedAuthUsers,
                });
            } catch (err: unknown) {
                // 기관 문서는 purge 의 마지막 단계에서 지우므로, 실패해도 다음 주 실행이 이어서 지운다.
                // 반복 실패가 조용히 묻히지 않도록 ERROR(→ Sentry + Discord)로 남긴다.
                log("ERROR", "autoPurgeOrgs", "기관 영구 삭제 실패 — 다음 실행에서 재시도", {
                    orgId,
                    orgName,
                    error: err instanceof Error ? err.message : String(err),
                });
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
