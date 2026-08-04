/**
 * FCM 서비스워커 생성 가드 (`scripts/generate-sw-config.ts` 의 판정부).
 *
 * ## 왜 필요한가
 *
 * `public/firebase-messaging-sw.js` 는 **생성물이면서 git 에 추적되는 파일**이다.
 * prebuild 가 매 빌드마다 템플릿 + 환경변수로 덮어쓴다. 그래서 빌드하는 머신의
 * `VITE_FIREBASE_*` 가 이 프로젝트 것이 아니면, 추적 파일이 **조용히 남의 프로젝트
 * 설정으로 교체된 채 커밋 대기 상태가 된다**.
 *
 * 2026-08-04 에 실제로 발생했다 — 클라우드(웹) 세션 환경에 이 저장소의 분기 원본
 * 형제 프로젝트의 `VITE_FIREBASE_*` 가 환경 수준으로 주입되어 있었고, `npm run build`
 * 한 번에 추적 파일이 그 프로젝트 설정으로 바뀌었다. 그대로 배포되면 푸시 알림이
 * 엉뚱한 프로젝트로 초기화된다. (`src/__tests__/serviceIdentityHygiene.test.ts` 가
 * `public/` 을 훑어 사후 적발은 하지만, 그건 커밋 이후의 그물이다. prebuild 는
 * 테스트가 끝난 **뒤에** 다시 돌 수 있으므로 생성 시점에서 막아야 한다.)
 *
 * 또 하나: 환경변수가 아예 없으면 기존 코드는 빈 문자열을 써 넣어 추적 파일을
 * **백지로 만들었다**. 윈도우 재설치 등으로 `.env.local` 이 사라진 머신에서 빌드하면
 * 그대로 재현된다. 값이 없을 때는 덮어쓰지 않는 편이 옳다.
 *
 * 세 번째: 값이 **채워져 있지만 망가진** 경우다. 위 두 검사를 넣은 당일, 같은 클라우드
 * 환경의 `VITE_FIREBASE_API_KEY` 가 `AIza…CMs2SI...` — 콘솔 화면의 말줄임표까지 함께
 * 복사한 42자짜리 잘린 키로 주입되어 있는 것이 발견됐다. projectId 는 이 저장소 것이고
 * 필수 키 6개가 다 채워져 있으니 판정은 `write` 였고, 가드는 그 잘린 키를 추적 파일에
 * 그대로 써 넣었다. 남의 프로젝트도 백지도 아닌 "우리 프로젝트인데 값이 깨진" 세 번째
 * 문법으로 같은 사고가 재현된 것이다. 그래서 형태 검사를 한 겹 더 둔다.
 *
 * 그래서 판정은 둘 중 하나다: 정상 생성(`write`) / 보존(`skip`).
 * `adminApp.ts` 와 같은 이유로 판정만 순수 함수로 분리했다 — 빌드 스크립트를 직접
 * 실행해 검증하기 어렵기 때문이다.
 */

/**
 * 이 저장소의 운영 프로젝트 ID.
 *
 * `adminApp.DEFAULT_PROJECT_ID` 와 같은 값이어야 하지만 거기서 import 하지 않는다 —
 * adminApp 은 `firebase-admin/app` 을 끌어오고 이 파일은 매 빌드의 prebuild 에서 돈다.
 * 두 상수가 어긋나지 않는 것은 테스트로 고정한다(swConfigGuard.test.ts).
 */
export const EXPECTED_PROJECT_ID = 'disability-integrated-care';

/** SW 템플릿을 채우는 데 필요한 환경변수 키 (템플릿의 플레이스홀더와 1:1). */
export const REQUIRED_SW_ENV_KEYS = [
    'VITE_FIREBASE_API_KEY',
    'VITE_FIREBASE_AUTH_DOMAIN',
    'VITE_FIREBASE_PROJECT_ID',
    'VITE_FIREBASE_STORAGE_BUCKET',
    'VITE_FIREBASE_MESSAGING_SENDER_ID',
    'VITE_FIREBASE_APP_ID',
] as const;

export type SwConfigDecision =
    | { action: 'write' }
    | { action: 'skip'; reason: string };

export interface SwConfigInput {
    /** 해석된 환경변수 (process.env + .env / .env.local) */
    env: Record<string, string | undefined>;
    /** 이 저장소의 운영 프로젝트 ID */
    expectedProjectId: string;
}

/** 값이 없거나 공백뿐인 필수 키 목록. */
export function missingSwEnvKeys(env: Record<string, string | undefined>): string[] {
    return REQUIRED_SW_ENV_KEYS.filter(key => !env[key]?.trim());
}

/**
 * 값이 잘렸다는 신호 — 콘솔·문서의 말줄임표까지 함께 복사한 경우.
 * ASCII 마침표 셋과 유니코드 말줄임표 둘 다 본다(맥에서 자동 치환된다).
 * 어느 키에서든 나올 수 있으므로 키 종류와 무관하게 검사한다.
 */
const TRUNCATION_SUFFIXES = ['...', '…'] as const;

/**
 * Firebase 웹 API 키 형태: `AIza` + 35자, 총 39자.
 *
 * Google API 키가 오래 유지해 온 형태이고 이 저장소의 실제 키도 여기에 맞는다. 혹시
 * 정상 키를 잘못 걸러도 결과는 **보존(skip)** 이라 빌드는 계속되고 추적 파일은 그대로
 * 남는다 — 조용히 깨진 값을 써 넣는 쪽보다 안전한 실패 방향이다.
 */
const API_KEY_PATTERN = /^AIza[0-9A-Za-z_-]{35}$/;

/**
 * 채워져 있지만 형태가 깨진 필수 값들을, 사람이 읽을 사유 문장으로 돌려준다.
 * 값 자체는 담지 않는다 — 길이와 키 이름만으로 원인이 특정된다.
 */
export function malformedSwEnvValues(env: Record<string, string | undefined>): string[] {
    const problems: string[] = [];

    for (const key of REQUIRED_SW_ENV_KEYS) {
        const value = env[key]?.trim();
        if (!value) continue; // 누락은 missingSwEnvKeys 의 몫이다
        if (TRUNCATION_SUFFIXES.some(suffix => value.endsWith(suffix))) {
            problems.push(
                `${key}: 값이 말줄임표로 끝난다(${value.length}자) — 콘솔에서 잘린 표시까지 복사한 값이다`
            );
        }
    }

    const apiKey = env.VITE_FIREBASE_API_KEY?.trim();
    if (apiKey && !API_KEY_PATTERN.test(apiKey)) {
        problems.push(
            `VITE_FIREBASE_API_KEY: 형식이 Firebase 웹 API 키(AIza + 35자, 총 39자)와 다르다(${apiKey.length}자)`
        );
    }

    return problems;
}

/**
 * 생성할지(`write`) 기존 추적 파일을 보존할지(`skip`) 판정한다.
 *
 * 프로젝트 불일치를 먼저 본다 — 불일치일 때는 값이 다 채워져 있어도(오히려 그럴 때가
 * 위험하다) 덮어쓰면 안 되고, 사람에게 보여줄 사유도 다르다. 그다음 누락, 마지막으로
 * 형태 검사 순이다: 값이 아예 없는 것이 깨진 것보다 더 근본적인 원인이라, 둘이 겹칠 때
 * 누락을 먼저 알려주는 편이 고치는 순서와 맞는다.
 */
export function swConfigDecision(input: SwConfigInput): SwConfigDecision {
    const { env, expectedProjectId } = input;
    const projectId = env.VITE_FIREBASE_PROJECT_ID?.trim();

    if (projectId && projectId !== expectedProjectId) {
        return {
            action: 'skip',
            reason: [
                `환경변수의 Firebase 프로젝트가 이 저장소의 것이 아니다.`,
                `  이 저장소   : ${expectedProjectId}`,
                `  환경변수    : ${projectId}`,
                ``,
                `추적 파일 public/firebase-messaging-sw.js 를 남의 프로젝트 설정으로 덮어쓰지 않고`,
                `기존 내용을 그대로 보존한다(빌드는 계속 진행).`,
                ``,
                `⚠️ 이 빌드의 dist/ 에는 위 환경변수가 그대로 주입된다 — 배포에 쓰면 안 된다.`,
                `   해결: 이 환경의 VITE_FIREBASE_* 를 ${expectedProjectId} 값으로 바꾸거나 제거한다.`,
            ].join('\n'),
        };
    }

    const missing = missingSwEnvKeys(env);
    if (missing.length > 0) {
        return {
            action: 'skip',
            reason: [
                `Firebase 설정 환경변수가 비어 있어 SW 를 생성하지 않는다(기존 파일 보존).`,
                `  누락: ${missing.join(', ')}`,
                ``,
                `덮어쓰면 추적 파일이 빈 설정으로 백지가 된다. 배포용 빌드라면 .env.local 을`,
                `.env.local.example 기준으로 복원할 것 — Firebase 콘솔 › 프로젝트 설정 › 내 앱 › SDK 설정.`,
            ].join('\n'),
        };
    }

    const malformed = malformedSwEnvValues(env);
    if (malformed.length > 0) {
        return {
            action: 'skip',
            reason: [
                `Firebase 설정 환경변수의 값이 깨져 있어 SW 를 생성하지 않는다(기존 파일 보존).`,
                ...malformed.map(problem => `  ${problem}`),
                ``,
                `projectId 는 맞지만 값이 온전하지 않다 — 덮어쓰면 추적 파일이 동작하지 않는`,
                `설정으로 바뀐다. Firebase 콘솔 › 프로젝트 설정 › 내 앱 › SDK 설정에서 값을`,
                `복사할 때 화면에 잘려 보이는 부분까지 함께 가져오지 않았는지 확인할 것.`,
                ``,
                `⚠️ 이 빌드의 dist/ 에도 위 값이 그대로 주입된다 — 배포에 쓰면 안 된다.`,
            ].join('\n'),
        };
    }

    return { action: 'write' };
}
