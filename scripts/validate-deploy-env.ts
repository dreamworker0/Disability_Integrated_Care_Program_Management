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
import { existsSync, readFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import { config, parse } from 'dotenv';
import { deployEnvProblems, type EnvSource } from './lib/deployEnvGuard';
import { EXPECTED_PROJECT_ID } from './lib/swConfigGuard';

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = join(__dirname, '..');

/**
 * 읽을 env 파일 — 우선순위 순(먼저 온 것이 이긴다. dotenv 는 기존 값을 덮지 않는다).
 *
 * **`functions/` 를 함께 읽는 이유**: CI 에서는 `ENV_FILE` 시크릿 하나로 루트 `.env` 와
 * `functions/.env` 를 둘 다 만들지만, 로컬에서는 프런트엔드용(`.env`)과 백엔드용
 * (`functions/.env`)으로 나뉘어 있다. `ENV_FILE` 은 그 둘의 합집합이므로 검증도 합쳐서 봐야
 * 한다. 루트만 읽던 초기 버전은 `ALIMTALK_PROXY_URL` 이 `functions/.env` 에 정상적으로 있는
 * 상태에서도 "값이 없다"고 실패했다 — 로컬에서 못 쓰는 검사는 반쪽이고, 거짓 경보는 경고를
 * 무시하는 습관을 만든다.
 */
const ENV_FILES = [
    '.env.local',
    '.env',
    join('functions', '.env.local'),
    join('functions', '.env'),
] as const;

const sources: EnvSource[] = [];
for (const relative of ENV_FILES) {
    const path = join(rootDir, relative);
    if (!existsSync(path)) continue;
    config({ path, quiet: true });
    // 파일별 값도 따로 보관한다 — 파일 간 값 충돌을 판정부가 볼 수 있게.
    sources.push({ file: relative.replace(/\\/g, '/'), values: parse(readFileSync(path)) });
}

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
    sources,
    swFileSource,
    expectedProjectId: EXPECTED_PROJECT_ID,
    deployTargetProjectId,
});

// 어떤 파일을 봤는지 항상 밝힌다 — 실패했을 때 "그 파일을 안 읽었나?"를 되묻지 않게.
const checked = sources.length > 0 ? sources.map(source => source.file).join(', ') : '(env 파일 없음 — process.env 만)';
console.log(`읽은 env 파일: ${checked}`);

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
