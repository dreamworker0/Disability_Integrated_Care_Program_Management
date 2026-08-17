/**
 * 배포 전 `.env` 검증 판정부 (`scripts/validate-deploy-env.ts` 의 두뇌).
 *
 * ## 왜 필요한가
 *
 * ADR-0001 이 기록한 2026-06-10 장애 — 훼손된 `ENV_FILE` 시크릿이 그대로 라이브에 배포되어
 * 프런트 번들이 Firebase 설정 없이 빌드됐고 `auth/invalid-api-key` 로 전체 로그인이 막혔다.
 * 그 대응으로 `deploy.yml` 에 넣은 검증은 **필수 키가 비었는지만** 본다.
 *
 * 2026-08-04 에 그 검증의 구멍이 드러났다. 클라우드 환경의 `VITE_FIREBASE_API_KEY` 가 콘솔
 * 화면의 말줄임표까지 복사한 42자 잘린 키(정상 39자)였는데, **비어 있지 않으므로 통과한다.**
 * 같은 장애가 "비지 않았지만 망가진" 문법으로 재현될 수 있다는 뜻이다.
 *
 * 여기서는 세 가지를 본다:
 *
 * 1. **누락** — ADR-0001 의 필수 키 목록(동작 변경 없음).
 * 2. **형태** — `firebaseEnvChecks.ts` 의 공유 기준(말줄임표·API 키 형태). prebuild 와 같은 기준.
 * 3. **추적 파일과의 일치** — `.env` 와 커밋된 `public/firebase-messaging-sw.js` 가 어긋나면
 *    번들과 FCM 서비스워커가 **서로 다른 프로젝트를 가리킨 채** 배포된다. 이건 prebuild 쪽
 *    가드로는 잡히지 않는다 — CI 러너는 일회용이라 SW 파일을 새로 만들어 쓰고 버리기 때문에,
 *    저장소에 커밋된 파일이 낡아 있어도 빌드는 조용히 성공한다.
 *
 * prebuild 가드(`swConfigGuard.ts`)와 정책이 다르다는 점이 핵심이다. 저쪽은 *보존(skip)* 하고
 * 빌드를 계속하지만, 이쪽은 **배포를 중단**해야 한다. 이미 라이브로 나가는 길목이기 때문이다.
 *
 * `adminApp.ts`·`swConfigGuard.ts` 와 같은 이유로 판정만 순수 함수로 분리했다 — 워크플로를
 * 직접 실행해 검증하기 어렵기 때문이다.
 */
import { malformedEnvValues, missingEnvKeys } from './firebaseEnvChecks';
import { EXPECTED_PROJECT_ID, REQUIRED_SW_ENV_KEYS } from './swConfigGuard';

/**
 * 배포 전 반드시 채워져 있어야 하는 키 — ADR-0001 의 목록 그대로다.
 *
 * 여기에 키를 **추가하는 것은 새로운 배포 실패 모드를 만드는 일**이므로 신중해야 한다.
 * 형태 검사(아래 `WATCHED_VALUE_KEYS`)는 값이 있을 때만 동작하므로 그런 위험이 없다.
 */
export const REQUIRED_DEPLOY_ENV_KEYS = [
    'VITE_FIREBASE_API_KEY',
    'VITE_FIREBASE_PROJECT_ID',
    'VITE_FIREBASE_APP_ID',
    'ALIMTALK_PROXY_URL',
    // 값이 비어도 배포는 통과하고, 주 1회 도는 syncHolidays 스케줄이 실패할 때에야
    // 드러난다 — 그 사이 임시공휴일이 반영되지 않는다. (2026-08-17)
    'HOLIDAY_API_KEY',
] as const;

/**
 * 누락 사유 문구에 덧붙일 키별 힌트.
 *
 * 대부분의 키는 `ENV_FILE` 시크릿 하나에서 오지만 전부 그런 것은 아니다. 출처가 다른 키까지
 * "ENV_FILE 을 확인하라"고 안내하면 엉뚱한 곳을 뒤지게 된다 (deploy.yml 의 `.env` 생성 단계 참고).
 */
const MISSING_KEY_HINTS: Record<string, string> = {
    HOLIDAY_API_KEY: 'ENV_FILE 이 아니라 별도 시크릿(secrets.HOLIDAY_API_KEY)에서 온다',
};

const DEFAULT_MISSING_HINT = 'ENV_FILE 시크릿을 확인할 것';

/**
 * 형태 검사 대상 — Firebase 웹 설정 6개(= SW 템플릿이 쓰는 키)와 알림톡 프록시 URL.
 * 값이 없는 키는 형태 검사에서 조용히 건너뛰므로, 목록을 넓게 잡아도 안전하다.
 */
export const WATCHED_VALUE_KEYS = [
    ...REQUIRED_SW_ENV_KEYS,
    'ALIMTALK_PROXY_URL',
] as const;

/** `.env` 키 → 생성된 SW 파일의 설정 필드명. */
const SW_FIELD_BY_ENV_KEY: Record<string, string> = {
    VITE_FIREBASE_API_KEY: 'apiKey',
    VITE_FIREBASE_AUTH_DOMAIN: 'authDomain',
    VITE_FIREBASE_PROJECT_ID: 'projectId',
    VITE_FIREBASE_STORAGE_BUCKET: 'storageBucket',
    VITE_FIREBASE_MESSAGING_SENDER_ID: 'messagingSenderId',
    VITE_FIREBASE_APP_ID: 'appId',
};

/**
 * 생성된 SW 파일에서 `firebase.initializeApp({...})` 의 설정 값을 뽑는다.
 *
 * 정규식으로 읽는다 — 이 파일은 `generate-sw-config.ts` 가 템플릿 치환으로 만드는 고정된
 * 형태(`key: 'value',`)이고, 서비스워커라서 import 해 평가할 수도 없다. 형태가 바뀌면
 * 값을 못 찾아 빈 객체가 되고, 그때는 아래 `deployEnvProblems` 가 "필드를 찾지 못했다"로
 * 보고한다 — 조용히 통과하지는 않는다.
 */
export function parseGeneratedSwConfig(source: string): Record<string, string> {
    const found: Record<string, string> = {};
    for (const field of Object.values(SW_FIELD_BY_ENV_KEY)) {
        const match = new RegExp(`\\b${field}\\s*:\\s*'([^']*)'`).exec(source);
        if (match) found[field] = match[1];
    }
    return found;
}

export interface EnvSource {
    /** 표시용 경로 (예: `functions/.env`) */
    file: string;
    /** 그 파일만 파싱한 값 */
    values: Record<string, string>;
}

/**
 * 같은 키를 두 파일이 **다른 값으로** 정의하는 경우를 찾는다.
 *
 * `deploy.yml` 은 `ENV_FILE` 시크릿 **하나**로 루트 `.env` 와 `functions/.env` 를 둘 다
 * 만든다. 그래서 로컬에서 두 파일이 같은 키에 다른 값을 갖고 있으면, `ENV_FILE` 로는 그
 * 상태를 재현할 수 없다 — 한쪽 값이 조용히 사라진다. 로컬에선 잘 되는데 CI 배포만 이상해지는
 * 종류의 사고라, 값을 합치기 전에 드러내야 한다.
 *
 * 값 자체는 담지 않는다(로그에 남는 문장이다).
 */
export function conflictingEnvValues(sources: readonly EnvSource[], keys: readonly string[]): string[] {
    const problems: string[] = [];

    for (const key of keys) {
        const defining = sources
            .map(source => ({ file: source.file, value: source.values[key]?.trim() }))
            .filter((entry): entry is { file: string; value: string } => Boolean(entry.value));

        const distinct = new Set(defining.map(entry => entry.value));
        if (distinct.size > 1) {
            problems.push(
                `${key}: ${defining.map(e => e.file).join(' 와 ')} 가 서로 다른 값을 갖고 있다 ` +
                    `— ENV_FILE 하나로는 둘을 동시에 만족시킬 수 없으니 값을 먼저 일치시킬 것`
            );
        }
    }

    return problems;
}

export interface DeployEnvInput {
    /**
     * 해석된 환경변수.
     *
     * CI 에서는 `ENV_FILE` 로 만든 `.env` 하나지만, **로컬에서는 프런트엔드용 루트 `.env` 와
     * 백엔드용 `functions/.env` 로 나뉘어 있다.** `ENV_FILE` 은 그 둘의 합집합이므로, 로컬에서
     * 검증할 때도 합쳐서 넘겨야 한다 — 루트 `.env` 만 보면 `ALIMTALK_PROXY_URL` 같은 백엔드
     * 변수가 없다고 잘못 실패한다(실제로 그랬다).
     */
    env: Record<string, string | undefined>;
    /** 파일별 파싱 결과. 주어지면 파일 간 값 충돌을 함께 본다. */
    sources?: readonly EnvSource[];
    /** 커밋된 `public/firebase-messaging-sw.js` 원문. 없으면 일치 검사를 건너뛴다. */
    swFileSource?: string;
    /** 이 저장소의 운영 프로젝트 ID */
    expectedProjectId?: string;
    /** 배포 대상 프로젝트(워크플로의 `vars.FIREBASE_PROJECT_ID`). 주어지면 일치를 요구한다. */
    deployTargetProjectId?: string;
}

/**
 * 배포를 막아야 할 사유 목록. **빈 배열이면 통과**다.
 *
 * 순서는 누락 → 프로젝트 → 형태 → 추적 파일 일치. 앞의 것이 더 근본적인 원인이라, 겹칠 때
 * 고쳐야 할 순서대로 읽힌다.
 */
export function deployEnvProblems(input: DeployEnvInput): string[] {
    const { env, sources, swFileSource, expectedProjectId = EXPECTED_PROJECT_ID, deployTargetProjectId } = input;
    const problems: string[] = [];

    if (sources) {
        problems.push(...conflictingEnvValues(sources, WATCHED_VALUE_KEYS));
    }

    const missing = missingEnvKeys(env, REQUIRED_DEPLOY_ENV_KEYS);
    for (const key of missing) {
        problems.push(`${key}: .env 에 값이 없다 — ${MISSING_KEY_HINTS[key] ?? DEFAULT_MISSING_HINT}`);
    }

    const projectId = env.VITE_FIREBASE_PROJECT_ID?.trim();
    if (projectId && projectId !== expectedProjectId) {
        problems.push(
            `VITE_FIREBASE_PROJECT_ID: 이 저장소의 프로젝트가 아니다 (기대 ${expectedProjectId} / 실제 ${projectId})`
        );
    }
    if (projectId && deployTargetProjectId && projectId !== deployTargetProjectId) {
        problems.push(
            `VITE_FIREBASE_PROJECT_ID(${projectId}) 가 배포 대상(${deployTargetProjectId})과 다르다 — 번들과 배포처가 어긋난다`
        );
    }

    problems.push(...malformedEnvValues(env, WATCHED_VALUE_KEYS));

    // 누락이 있으면 일치 검사는 의미가 없다 — 먼저 채우는 게 순서다.
    if (swFileSource !== undefined && missing.length === 0) {
        const swConfig = parseGeneratedSwConfig(swFileSource);
        for (const [envKey, field] of Object.entries(SW_FIELD_BY_ENV_KEY)) {
            const envValue = env[envKey]?.trim();
            const swValue = swConfig[field];
            if (swValue === undefined) {
                problems.push(
                    `public/firebase-messaging-sw.js 에서 ${field} 필드를 찾지 못했다 — 생성 형식이 바뀌었는지 확인할 것`
                );
            } else if (!envValue) {
                // 커밋된 파일에는 값이 있는데 env 에 없다 → ENV_FILE 로는 그 파일을 재현할 수 없고,
                // 번들에도 그 설정이 빠진 채 배포된다. 초기 버전은 이 경우를 그냥 넘겼는데
                // (필수 키 목록에 없으면 조용히 skip), 2026-08-05 에 로컬 env 에서
                // VITE_FIREBASE_STORAGE_BUCKET 이 빠진 것을 그대로 통과시켰다.
                problems.push(
                    `${envKey} 가 비어 있는데 커밋된 public/firebase-messaging-sw.js 의 ${field} 에는 값이 있다 ` +
                        `— 번들과 서비스워커에서 이 설정이 빠진 채 배포된다. ENV_FILE 에 이 키를 넣을 것`
                );
            } else if (swValue !== envValue) {
                problems.push(
                    `${envKey} 가 커밋된 public/firebase-messaging-sw.js 의 ${field} 와 다르다 ` +
                        `— 번들과 FCM 서비스워커가 서로 다른 설정으로 배포된다. ` +
                        `설정이 맞는 머신에서 npm run build 후 그 파일을 커밋할 것`
                );
            }
        }
    }

    return problems;
}
