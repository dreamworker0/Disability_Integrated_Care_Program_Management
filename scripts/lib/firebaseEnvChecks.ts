/**
 * Firebase 설정 환경변수의 **값 위생 검사** — prebuild 와 배포 파이프라인이 공유한다.
 *
 * ## 왜 공유해야 하는가
 *
 * 같은 사고가 두 경로로 들어온다:
 *
 * 1. **prebuild** (`scripts/generate-sw-config.ts` → `swConfigGuard.ts`) — 잘못된 값이
 *    추적 생성물 `public/firebase-messaging-sw.js` 에 써진다. 결과는 *보존(skip)*.
 * 2. **배포** (`.github/workflows/deploy.yml` → `validate-deploy-env.ts`) — 잘못된 값이
 *    번들에 구워져 라이브로 나간다. 결과는 *즉시 실패(exit 1)*.
 *
 * 정책은 다르지만 **"무엇이 잘못된 값인가"는 같아야 한다.** 실제로 어긋난 적이 있다:
 * ADR-0001 이 2026-06-10 장애(훼손된 `ENV_FILE` 이 라이브에 배포되어
 * `auth/invalid-api-key` 로 전체 로그인 불가) 대응으로 deploy.yml 에 넣은 검증은
 * **값이 비었는지만** 봤다. 2026-08-04 에 클라우드 환경의 `VITE_FIREBASE_API_KEY` 가
 * 콘솔 화면의 말줄임표까지 복사한 42자 잘린 키(정상 39자)로 발견됐는데, 비어 있지 않으므로
 * 그 검증을 그대로 통과한다. 같은 날 prebuild 쪽에만 형태 검사를 넣었더니 두 경로의
 * 기준이 갈라졌다. 그래서 기준을 이 파일 하나로 모은다.
 *
 * 판정만 순수 함수로 두는 이유는 `adminApp.ts`·`swConfigGuard.ts` 와 같다 — 빌드 스크립트나
 * 워크플로를 직접 실행해 검증하기 어렵기 때문이다.
 */

/**
 * 값이 잘렸다는 신호 — 콘솔·문서의 말줄임표까지 함께 복사한 경우.
 * ASCII 마침표 셋과 유니코드 말줄임표 둘 다 본다(맥에서 자동 치환된다).
 * 어느 키에서든 나올 수 있으므로 키 종류와 무관하게 검사한다.
 */
export const TRUNCATION_SUFFIXES = ['...', '…'] as const;

/**
 * Firebase 웹 API 키 형태: `AIza` + 35자, 총 39자.
 *
 * Google API 키가 오래 유지해 온 형태이고 이 저장소의 실제 키도 여기에 맞는다. 정상 키를
 * 잘못 걸러도 각 호출자의 실패 방향이 안전한 쪽이다 — prebuild 는 보존, 배포는 중단.
 * 둘 다 "조용히 깨진 값을 통과시키는 것"보다 낫다.
 */
export const FIREBASE_API_KEY_PATTERN = /^AIza[0-9A-Za-z_-]{35}$/;

/** 값이 없거나 공백뿐인 키 목록. */
export function missingEnvKeys(
    env: Record<string, string | undefined>,
    keys: readonly string[]
): string[] {
    return keys.filter(key => !env[key]?.trim());
}

/**
 * 채워져 있지만 형태가 깨진 값들을, 사람이 읽을 사유 문장으로 돌려준다.
 *
 * 값 자체는 담지 않는다 — 키 이름과 길이만으로 원인이 특정되고, 사유는 빌드 로그나
 * Actions 로그처럼 보존되는 곳에 찍히기 때문이다.
 *
 * 누락은 여기서 보고하지 않는다(`missingEnvKeys` 의 몫). 두 검사의 책임을 겹치지 않게
 * 두면 호출자가 "누락 먼저, 형태 나중" 처럼 순서를 정할 수 있다.
 */
export function malformedEnvValues(
    env: Record<string, string | undefined>,
    keys: readonly string[]
): string[] {
    const problems: string[] = [];

    for (const key of keys) {
        const value = env[key]?.trim();
        if (!value) continue;
        if (TRUNCATION_SUFFIXES.some(suffix => value.endsWith(suffix))) {
            problems.push(
                `${key}: 값이 말줄임표로 끝난다(${value.length}자) — 콘솔에서 잘린 표시까지 복사한 값이다`
            );
        }
    }

    const apiKey = env.VITE_FIREBASE_API_KEY?.trim();
    if (keys.includes('VITE_FIREBASE_API_KEY') && apiKey && !FIREBASE_API_KEY_PATTERN.test(apiKey)) {
        problems.push(
            `VITE_FIREBASE_API_KEY: 형식이 Firebase 웹 API 키(AIza + 35자, 총 39자)와 다르다(${apiKey.length}자)`
        );
    }

    return problems;
}
