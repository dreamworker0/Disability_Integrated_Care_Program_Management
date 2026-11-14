/**
 * CI·pre-push 에뮬레이터 전용 포트.
 *
 * 셀프호스티드 CI 러너가 이 PC(WSL)에서 돌고, WSL 은 Windows 와 localhost 포트를 공유한다.
 * 그래서 같은 PC 에서 다른 프로젝트가 기본 포트(8080·9099·9199)로 에뮬레이터를 띄워 두면 CI 의
 * 에뮬레이터 단계가 "port taken" 으로 깨졌다(2026-11-11·11-14 반복 — 하루에 네 번). CI 와 pre-push 는
 * 기본 포트 + 10000 을 쓰고, 로컬에서 손으로 띄우는 에뮬레이터(firebase.json)는 기본 포트를 그대로 쓴다.
 *
 * 포트를 직접 읽는 쪽(Rules 테스트·Functions 에뮬레이터 테스트·인증 E2E)은 모두 `emulators:exec` 가
 * 넘겨 주는 `*_EMULATOR_HOST` 환경변수를 따르므로, 여기 숫자만 바꾸면 된다.
 */

/** 생성되는 설정 파일 이름(.gitignore 대상). `firebase --config <이 파일> emulators:exec ...` 로 쓴다. */
export const CI_EMULATOR_CONFIG_FILE = 'firebase.ci-emulators.json';

export const CI_EMULATOR_PORTS = {
    auth: 19099,
    firestore: 18080,
    /** Firestore 에뮬레이터의 웹소켓(기본 9150) — 기본값이면 로컬 에뮬레이터와 부딪힌다. */
    firestoreWebsocket: 19150,
    storage: 19199,
    functions: 15001,
    hub: 14400,
    logging: 14500,
} as const;

type FirebaseJson = Record<string, unknown> & { emulators?: Record<string, unknown> };

/**
 * firebase.json 을 받아 에뮬레이터 포트만 CI 전용으로 바꾼 설정을 돌려준다.
 * 규칙 파일 경로 등 나머지는 원본 그대로 두어야 에뮬레이터가 같은 firestore.rules·storage.rules 를 읽는다
 * (설정을 손으로 복사해 두면 원본과 어긋나므로 매번 원본에서 만든다).
 */
export function buildCiEmulatorConfig(firebaseJson: FirebaseJson): FirebaseJson {
    const p = CI_EMULATOR_PORTS;
    return {
        ...firebaseJson,
        emulators: {
            ...(firebaseJson.emulators ?? {}),
            auth: { port: p.auth },
            firestore: { port: p.firestore, websocketPort: p.firestoreWebsocket },
            storage: { port: p.storage },
            functions: { port: p.functions },
            hub: { port: p.hub },
            logging: { port: p.logging },
            // CI 에는 UI 가 필요 없고, 켜 두면 UI 포트(4000)가 또 하나의 충돌 지점이 된다.
            ui: { enabled: false },
        },
    };
}
