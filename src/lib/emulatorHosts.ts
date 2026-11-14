/**
 * E2E 에뮬레이터 모드(VITE_USE_EMULATORS)에서 앱이 붙을 에뮬레이터 주소.
 *
 * playwright.emulator.config.ts 가 `emulators:exec` 이 넘겨 준 주소를 VITE_EMULATOR_*_HOST 로 dev 서버에
 * 전달한다. CI 는 같은 PC 의 다른 에뮬레이터와 부딪히지 않게 기본 포트가 아닌 번호를 쓰기 때문이다
 * (scripts/lib/ciEmulatorConfig.ts). 값이 없거나 'host:port' 꼴이 아니면 firebase.json 기본 포트로 붙는다.
 * 에뮬레이터 모드가 아닌 빌드에서는 쓰이지 않는다.
 */
function hostOr(value: string | undefined, fallback: string): string {
    return value && /^[\w.-]+:\d+$/.test(value) ? value : fallback;
}

export const EMULATOR_AUTH_HOST = hostOr(import.meta.env.VITE_EMULATOR_AUTH_HOST, '127.0.0.1:9099');
export const EMULATOR_FIRESTORE_HOST = hostOr(import.meta.env.VITE_EMULATOR_FIRESTORE_HOST, '127.0.0.1:8080');
export const EMULATOR_STORAGE_HOST = hostOr(import.meta.env.VITE_EMULATOR_STORAGE_HOST, '127.0.0.1:9199');

/** 'host:port' → connectFirestoreEmulator·connectStorageEmulator 가 받는 [host, port] */
export function splitHost(hostPort: string): [string, number] {
    const i = hostPort.lastIndexOf(':');
    return [hostPort.slice(0, i), Number(hostPort.slice(i + 1))];
}
