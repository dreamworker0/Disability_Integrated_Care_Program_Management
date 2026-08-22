/**
 * backupFirestore — 매주 일요일 새벽 3시(KST) Firestore 자동 백업
 *
 * 주 1회인 이유: 관리형 내보내기는 **내보낸 문서마다 1 read 로 과금**된다.
 * 매일 돌리면 대시보드 배치(하루 1회 풀스캔)와 합쳐 Firestore 무료 읽기
 * 한도(5만/일)를 넘긴다(ADR-0008). 하루 단위 복구가 필요해지면 내보내기 빈도를
 * 올리는 대신 PITR(Point-in-time recovery)이나 관리형 백업 일정을 검토한다.
 *
 * 백업 대상 버킷: FIREBASE_CONFIG 의 storageBucket. 2024년 이후 생성된 Firebase
 * 프로젝트의 기본 버킷은 `<project>.appspot.com` 이 **아니라**
 * `<project>.firebasestorage.app` 이다 — 하드코딩된 `.appspot.com` 때문에
 * 내보내기가 조용히 실패하던 것을 고쳤다(2026-08-22).
 * 이 버킷의 `backups/` 접두사에는 수명 주기 규칙이 필요하다
 * (`storage-lifecycle.json` · `.agent/workflows/storage-lifecycle.md`).
 */
import { onSchedule } from "firebase-functions/v2/scheduler";

// eslint-disable-next-line @typescript-eslint/no-require-imports
const firestoreAdmin = require("@google-cloud/firestore");

/** 기본 스토리지 버킷 이름을 런타임 설정에서 읽는다(하드코딩 금지). */
export function resolveBackupBucket(
    firebaseConfig: string | undefined,
    projectId: string,
): string {
    if (firebaseConfig) {
        try {
            const parsed: unknown = JSON.parse(firebaseConfig);
            const bucket = (parsed as { storageBucket?: unknown })?.storageBucket;
            if (typeof bucket === "string" && bucket.length > 0) {
                return bucket.replace(/^gs:\/\//, "");
            }
        } catch {
            // 파싱 실패는 아래 폴백으로
        }
    }
    return `${projectId}.firebasestorage.app`;
}

export const backupFirestore = onSchedule(
    {
        schedule: "0 3 * * 0", // 매주 일요일 03:00 KST (timeZone 이 Asia/Seoul 이므로 KST 기준)
        timeZone: "Asia/Seoul",
        retryCount: 1,
    },
    async function () {
        const projectId = process.env.GCLOUD_PROJECT || process.env.GCP_PROJECT;
        if (!projectId) {
            throw new Error("projectId를 확인할 수 없어 백업을 중단한다.");
        }

        const bucket = resolveBackupBucket(process.env.FIREBASE_CONFIG, projectId);
        const dateStr = new Date().toISOString().split("T")[0];
        const outputUri = `gs://${bucket}/backups/firestore/${dateStr}`;

        try {
            const client = new firestoreAdmin.v1.FirestoreAdminClient();
            const databaseName = client.databasePath(projectId, "(default)");

            const [response] = await client.exportDocuments({
                name: databaseName,
                outputUriPrefix: outputUri,
                collectionIds: [],
            });

            console.log(`Firestore backup started: ${outputUri}`);
            console.log(`Operation: ${response.name}`);
        } catch (err: unknown) {
            // 삼키지 않는다 — 조용히 실패하는 백업은 없는 백업보다 위험하다.
            // throw 하면 스케줄러 실행이 실패로 기록되고(retryCount: 1) 알림 대상이 된다.
            console.error(`Firestore backup failed (${outputUri}):`, (err as Error).message);
            throw err;
        }
    }
);
