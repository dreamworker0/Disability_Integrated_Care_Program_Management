// Cloud Run invoker 바인딩 확인 — 배포 후 브라우저에서 CORS 에러가 나는 사고를 막는다.
//
// 2세대 함수는 Cloud Run 서비스이고, 브라우저에서 부르는 함수(callable·CORS HTTP)에는
// allUsers → roles/run.invoker 바인딩이 필요하다. 없으면 Cloud Run 이 컨테이너에 닿기도 전에
// 403 을 돌려주고 브라우저에는 CORS 에러로 나타난다 — 증상과 원인이 어긋나 진단이 오래 걸린다.
//
// 정책과 판정은 lib/publicInvokerPolicy.ts 에 있다(왜 양방향으로 보는지도 그 파일 주석 참고).
// 이 파일은 실제 IAM 을 읽어와 그 판정에 넘기는 껍데기다.
//
// 사용법:
//   npm run verify:invoker-bindings                    # 기본 프로젝트·리전
//   npm run verify:invoker-bindings -- --project <id> --region <region>
//
// 인증은 GOOGLE_APPLICATION_CREDENTIALS(서비스 계정 JSON) 또는 gcloud ADC 를 쓴다.
// 로컬에서 `--only functions` 배포 직후에 돌리는 것이 지금까지의 수동 확인을 대체한다.
import { GoogleAuth } from 'google-auth-library';
import { readFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import {
    PUBLIC_INVOKER_FUNCTIONS,
    deriveFunctions,
    invokerBindingProblems,
    policyDriftProblems,
    type ServiceBinding,
} from './lib/publicInvokerPolicy';
import { EXPECTED_PROJECT_ID } from './lib/swConfigGuard';

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = join(__dirname, '..');

/** functions 전역 옵션의 region 과 같아야 한다(functions/src/index.ts 의 setGlobalOptions). */
const DEFAULT_REGION = 'asia-northeast3';

function parseArg(flag: string): string | undefined {
    const argv = process.argv.slice(2);
    const index = argv.indexOf(flag);
    if (index === -1) return undefined;
    return argv[index + 1]?.trim() || undefined;
}

const projectId = parseArg('--project') ?? process.env.FIREBASE_PROJECT_ID ?? EXPECTED_PROJECT_ID;
const region = parseArg('--region') ?? DEFAULT_REGION;

const readModule = (modulePath: string): string =>
    readFileSync(join(rootDir, 'functions', 'src', `${modulePath}.ts`), 'utf-8');

// ── 1. 정책이 소스와 어긋나지 않는지 먼저 본다 ──
// IAM 을 조회하기 전에 확인한다 — 목록 자체가 낡았다면 조회 결과를 믿을 수 없다.
const derived = deriveFunctions(readFileSync(join(rootDir, 'functions', 'src', 'index.ts'), 'utf-8'), readModule);
const drift = policyDriftProblems(derived);
if (drift.length > 0) {
    console.error('\n❌ invoker 정책이 소스와 어긋납니다 — PUBLIC_INVOKER_FUNCTIONS 를 갱신하세요\n');
    for (const problem of drift) console.error(`::error::${problem}`);
    process.exit(1);
}

// ── 2. 실제 Cloud Run 바인딩을 읽는다 ──
interface RunService {
    name?: string;
}
interface RunListResponse {
    services?: RunService[];
}
interface IamBinding {
    role?: string;
    members?: string[];
}
interface IamPolicy {
    bindings?: IamBinding[];
}

const auth = new GoogleAuth({ scopes: ['https://www.googleapis.com/auth/cloud-platform'] });

async function main(): Promise<void> {
    const client = await auth.getClient();
    const parent = `projects/${projectId}/locations/${region}`;

    const list = await client.request<RunListResponse>({
        url: `https://run.googleapis.com/v2/${parent}/services?pageSize=200`,
    });

    const serviceNames = (list.data.services ?? [])
        .map(service => service.name?.split('/').pop())
        .filter((name): name is string => Boolean(name));

    if (serviceNames.length === 0) {
        console.error(
            `\n❌ ${parent} 에서 Cloud Run 서비스를 찾지 못했습니다 — 프로젝트·리전이 맞는지 확인하세요\n`
        );
        process.exit(1);
    }

    const bindings: ServiceBinding[] = [];
    for (const service of serviceNames) {
        const policy = await client.request<IamPolicy>({
            url: `https://run.googleapis.com/v2/${parent}/services/${service}:getIamPolicy`,
        });
        const publicInvoker = (policy.data.bindings ?? []).some(
            binding => binding.role === 'roles/run.invoker' && (binding.members ?? []).includes('allUsers')
        );
        bindings.push({ service, publicInvoker });
    }

    const problems = invokerBindingProblems(bindings, derived.map(fn => fn.name));

    if (problems.length > 0) {
        console.error('\n❌ Cloud Run invoker 바인딩 확인 실패\n');
        for (const problem of problems) console.error(`::error::${problem}`);
        console.error(
            [
                '',
                '누락을 고치려면(공개 대상 함수에 한해):',
                `  gcloud run services add-iam-policy-binding <서비스> --region ${region} \\`,
                `    --member=allUsers --role=roles/run.invoker --project ${projectId}`,
                '',
                '의도치 않은 공개가 잡혔다면 remove-iam-policy-binding 으로 제거할 것.',
                '',
            ].join('\n')
        );
        process.exit(1);
    }

    console.log(
        `✅ invoker 바인딩 정상 — 공개 ${PUBLIC_INVOKER_FUNCTIONS.length}개 / 검사한 Cloud Run 서비스 ${serviceNames.length}개 (${parent})`
    );
}

main().catch((error: unknown) => {
    console.error('\n❌ invoker 바인딩을 조회할 수 없습니다\n');
    console.error(error instanceof Error ? error.message : String(error));
    console.error(
        '\n인증을 확인하세요 — GOOGLE_APPLICATION_CREDENTIALS(서비스 계정 JSON) 또는 gcloud ADC 가 필요하고,' +
            '\n계정에 run.services.getIamPolicy 권한이 있어야 합니다.\n'
    );
    process.exit(1);
});
