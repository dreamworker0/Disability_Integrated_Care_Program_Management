// 배포 전 .env 검증 — 잘못된 설정이 라이브로 나가는 것을 빌드 전에 막는다.
//
// `.github/workflows/deploy.yml` 의 "Validate .env" 스텝이 이 스크립트를 호출한다.
// 판정은 lib/deployEnvGuard.ts 로 분리했다(사유·배경은 그 파일 주석 참고).
//
// 사용법:
//   npm run validate:deploy-env
//   npm run validate:deploy-env -- --project disability-integrated-care
//
// prebuild 가드(generate-sw-config.ts)와 달리 **문제가 있으면 exit 1 로 죽는다.**
// 저쪽은 추적 파일을 보존하고 빌드를 계속해도 되지만, 이쪽은 이미 프로덕션으로 가는 길목이다.
import { readFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import { config } from 'dotenv';
import { deployEnvProblems } from './lib/deployEnvGuard';
import { EXPECTED_PROJECT_ID } from './lib/swConfigGuard';

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = join(__dirname, '..');

// generate-sw-config.ts 와 같은 우선순위: 이미 설정된 process.env > .env.local > .env.
// (CI 에서는 deploy.yml 이 ENV_FILE 시크릿으로 .env 를 만들어 둔 상태로 호출된다)
config({ path: join(rootDir, '.env.local'), quiet: true });
config({ path: join(rootDir, '.env'), quiet: true });

/** `--project <id>` 를 읽는다. 없으면 undefined. */
function parseProjectArg(argv: string[]): string | undefined {
    const index = argv.indexOf('--project');
    if (index === -1) return undefined;
    return argv[index + 1]?.trim() || undefined;
}

const deployTargetProjectId = parseProjectArg(process.argv.slice(2));

// 커밋된 SW 파일이 없으면(있을 수 없는 상황이지만) 일치 검사만 건너뛰고 나머지는 진행한다.
let swFileSource: string | undefined;
const swFilePath = join(rootDir, 'public', 'firebase-messaging-sw.js');
try {
    swFileSource = readFileSync(swFilePath, 'utf-8');
} catch {
    console.warn(`⚠️  ${swFilePath} 를 읽지 못해 추적 파일 일치 검사를 건너뜁니다.`);
}

const problems = deployEnvProblems({
    env: process.env,
    swFileSource,
    expectedProjectId: EXPECTED_PROJECT_ID,
    deployTargetProjectId,
});

if (problems.length > 0) {
    console.error('\n❌ 배포 전 .env 검증 실패 — 배포를 중단합니다\n');
    for (const problem of problems) {
        // GitHub Actions 로그에서 눈에 띄게(로컬에서는 평범한 한 줄로 보인다)
        console.error(`::error::${problem}`);
    }
    console.error(
        [
            '',
            'Firebase 콘솔 › 프로젝트 설정 › 내 앱 › SDK 설정 에서 값을 다시 복사하고,',
            '화면에 잘려 보이는 부분까지 함께 가져오지 않았는지 확인할 것.',
            'ENV_FILE 시크릿을 고쳤다면 이 워크플로를 다시 실행하면 된다.',
            '',
        ].join('\n')
    );
    process.exit(1);
}

console.log(
    `✅ 배포 전 .env 검증 통과 (${EXPECTED_PROJECT_ID}` +
        `${deployTargetProjectId ? ` → 배포 대상 ${deployTargetProjectId}` : ''})`
);
