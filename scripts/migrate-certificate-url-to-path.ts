/**
 * 고유번호증 토큰 URL → 객체 경로 마이그레이션 (일회성)
 *
 * 배경: 예전 submitOrgApplication 은 토큰이 붙은 다운로드 URL(uniqueNumberImageUrl)을 기관 문서에
 * 저장했다. 기관 문서는 기관 멤버(직원 포함)가 읽을 수 있어, 그 URL 로 Storage 규칙과 무관하게
 * 증빙서류가 열렸다. 이제는 객체 경로(uniqueNumberImagePath)만 저장하고 열람 시 getDownloadURL 을 쓴다.
 * 이 스크립트는 남아 있는 과거 문서에서 URL 필드를 지우고 경로 필드로 옮긴다.
 *
 * 스크립트를 돌리지 않아도 정리 스케줄러(cleanupCertificateImages)가 승인·반려 30일 뒤 두 필드를
 * 지우므로 노출은 결국 사라진다. 이 스크립트는 그 30일을 기다리지 않고 즉시 닫기 위한 것이다.
 *
 * 안전장치는 migrate-template.ts 의 runMigration 엔진을 그대로 쓴다(에뮬레이터 기본·드라이런 기본·
 * 프로덕션 2중 컨펌). 멱등하다 — URL 필드가 없는 문서는 건너뛴다.
 *
 *   npx tsx scripts/migrate-certificate-url-to-path.ts            # 에뮬레이터 드라이런
 *   npx tsx scripts/migrate-certificate-url-to-path.ts --run      # 에뮬레이터 실제 쓰기
 *   # 프로덕션 (백업 먼저: npm run db-export)
 *   GOOGLE_APPLICATION_CREDENTIALS=<sa.json> FIREBASE_MIGRATION_PROD_CONFIRM=YES \
 *     npx tsx scripts/migrate-certificate-url-to-path.ts --run
 */
import { FieldValue } from 'firebase-admin/firestore';
import { runMigration } from './migrate-template';

/** 다운로드 URL → 객체 경로 (functions/src/utils/certificatePath.ts 와 같은 규칙). */
export function extractStoragePath(urlOrPath: string): string {
    const marker = '/o/';
    const idx = urlOrPath.indexOf(marker);
    if (idx < 0) return urlOrPath;
    return decodeURIComponent(urlOrPath.slice(idx + marker.length).split('?')[0]);
}

async function main() {
    const dryRun = !process.argv.slice(2).includes('--run');

    await runMigration<
        { uniqueNumberImageUrl?: unknown; uniqueNumberImagePath?: unknown },
        { uniqueNumberImagePath?: string; uniqueNumberImageUrl: FieldValue }
    >({
        collectionName: 'organizations',
        dryRun,
        batchSize: 450,
        transform: (_docId, data) => {
            // 멱등성 가드: URL 필드가 없으면(이미 옮겼거나 원래 없음) 건너뛴다.
            // 빈 문자열("")은 예전 정리 스케줄러가 남긴 값이라 경로 없이 필드만 지운다.
            if (data.uniqueNumberImageUrl === undefined) return null;
            const url = typeof data.uniqueNumberImageUrl === 'string' ? data.uniqueNumberImageUrl : '';
            const hasPath = typeof data.uniqueNumberImagePath === 'string' && data.uniqueNumberImagePath.length > 0;
            return {
                ...(url && !hasPath ? { uniqueNumberImagePath: extractStoragePath(url) } : {}),
                uniqueNumberImageUrl: FieldValue.delete(),
            };
        },
    });
}

main().catch((error) => {
    console.error('❌ 고유번호증 URL 마이그레이션 실패:', error);
    process.exit(1);
});
