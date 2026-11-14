/**
 * CI 에뮬레이터 설정 생성 테스트.
 * 이 설정이 지키는 것: CI·pre-push 의 에뮬레이터가 로컬에서 기본 포트로 떠 있는 에뮬레이터와 부딪히지 않는 것.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { buildCiEmulatorConfig, CI_EMULATOR_PORTS } from '../ciEmulatorConfig';

const firebaseJson = JSON.parse(readFileSync(resolve(__dirname, '../../../firebase.json'), 'utf8'));
const ci = buildCiEmulatorConfig(firebaseJson);
const ciEmulators = ci.emulators as Record<string, { port?: number; websocketPort?: number; enabled?: boolean }>;

/** firebase-tools 의 에뮬레이터 기본 포트 — firebase.json 에 적지 않아도 이 번호로 뜬다. */
const FIREBASE_DEFAULT_PORTS = [4000, 4400, 4500, 5001, 8080, 8085, 9000, 9099, 9150, 9199, 9299];

describe('buildCiEmulatorConfig', () => {
    it('firebase.json 에 있는 에뮬레이터는 모두 CI 전용 포트로 바뀐다(새 에뮬레이터를 추가하면 여기도 손봐야 한다)', () => {
        for (const [name, conf] of Object.entries(firebaseJson.emulators ?? {})) {
            if (name === 'ui' || name === 'singleProjectMode') continue;
            const local = (conf as { port?: number }).port;
            expect(ciEmulators[name]?.port, `${name} 에뮬레이터의 CI 포트가 없다`).toBeTypeOf('number');
            expect(ciEmulators[name]?.port, `${name} 이 로컬 포트를 그대로 쓴다`).not.toBe(local);
        }
    });

    it('CI 포트는 firebase-tools 기본 포트와 겹치지 않고 서로도 겹치지 않는다', () => {
        const ports = Object.values(CI_EMULATOR_PORTS);
        expect(new Set(ports).size).toBe(ports.length);
        for (const port of ports) expect(FIREBASE_DEFAULT_PORTS).not.toContain(port);
        expect(ciEmulators.firestore?.websocketPort).toBe(CI_EMULATOR_PORTS.firestoreWebsocket);
    });

    it('에뮬레이터 UI 는 끄고, 규칙 파일 경로 등 나머지 설정은 원본 그대로 둔다', () => {
        expect(ciEmulators.ui).toEqual({ enabled: false });
        expect(ci.firestore).toEqual(firebaseJson.firestore);
        expect(ci.storage).toEqual(firebaseJson.storage);
        expect(ci.hosting).toEqual(firebaseJson.hosting);
    });

    it('원본 객체를 바꾸지 않는다', () => {
        const source = { emulators: { firestore: { port: 8080 } } };
        buildCiEmulatorConfig(source);
        expect(source.emulators.firestore.port).toBe(8080);
    });
});
