/**
 * FCM 서비스워커 생성 가드 테스트.
 *
 * 이 가드가 지키는 대상(`public/firebase-messaging-sw.js`)은 git 에 추적되는 생성물이라,
 * 잘못 덮어쓰면 그대로 커밋·배포 경로에 실린다. 빌드 스크립트를 직접 돌려 검증하기는
 * 어려우므로 adminApp 과 같은 방식으로 판정만 순수 함수로 떼어 검증한다.
 */
import { describe, it, expect } from 'vitest';
import {
    EXPECTED_PROJECT_ID,
    REQUIRED_SW_ENV_KEYS,
    malformedSwEnvValues,
    missingSwEnvKeys,
    swConfigDecision,
} from '../swConfigGuard';
import { DEFAULT_PROJECT_ID } from '../adminApp';
import { readFileSync } from 'fs';
import path from 'path';

/**
 * 형태 검사를 통과하는 가짜 웹 API 키 — `AIza` + 35자 = 39자.
 * 실제 키를 픽스처에 두지 않으려고 뒤를 전부 0 으로 채운다.
 */
const FAKE_API_KEY = `AIza${'0'.repeat(35)}`;

/** 모든 필수 키가 이 저장소 값으로 채워진 정상 환경. */
function validEnv(): Record<string, string> {
    return {
        VITE_FIREBASE_API_KEY: FAKE_API_KEY,
        VITE_FIREBASE_AUTH_DOMAIN: `${EXPECTED_PROJECT_ID}.firebaseapp.com`,
        VITE_FIREBASE_PROJECT_ID: EXPECTED_PROJECT_ID,
        VITE_FIREBASE_STORAGE_BUCKET: `${EXPECTED_PROJECT_ID}.firebasestorage.app`,
        VITE_FIREBASE_MESSAGING_SENDER_ID: '000000000000',
        VITE_FIREBASE_APP_ID: '1:000000000000:web:0000000000000000000000',
    };
}

describe('EXPECTED_PROJECT_ID', () => {
    // 두 곳에 상수를 두는 대신(prebuild 가 firebase-admin 을 끌어오지 않게 하려고)
    // 어긋남을 여기서 막는다.
    it('adminApp 의 기본 프로젝트와 같은 값이다', () => {
        expect(EXPECTED_PROJECT_ID).toBe(DEFAULT_PROJECT_ID);
    });
});

describe('missingSwEnvKeys', () => {
    it('정상 환경에서는 누락이 없다', () => {
        expect(missingSwEnvKeys(validEnv())).toEqual([]);
    });

    it('빈 문자열·공백만 있는 값도 누락으로 본다', () => {
        const env: Record<string, string | undefined> = {
            ...validEnv(),
            VITE_FIREBASE_API_KEY: '',
            VITE_FIREBASE_APP_ID: '   ',
        };
        expect(missingSwEnvKeys(env)).toEqual(['VITE_FIREBASE_API_KEY', 'VITE_FIREBASE_APP_ID']);
    });

    it('환경변수가 아예 없으면 필수 키 전부를 누락으로 본다', () => {
        expect(missingSwEnvKeys({})).toEqual([...REQUIRED_SW_ENV_KEYS]);
    });
});

describe('malformedSwEnvValues', () => {
    it('정상 환경에서는 문제가 없다', () => {
        expect(malformedSwEnvValues(validEnv())).toEqual([]);
    });

    it('말줄임표로 끝나는 값을 잡는다 — 어느 키에서든', () => {
        // 2026-08-04 클라우드 환경에서 실제로 이 형태로 주입돼 있었다.
        const problems = malformedSwEnvValues({
            ...validEnv(),
            VITE_FIREBASE_APP_ID: '1:000000000000:web:0000000000000000000000...',
        });
        expect(problems).toHaveLength(1);
        expect(problems[0]).toContain('VITE_FIREBASE_APP_ID');
        expect(problems[0]).toContain('말줄임표');
    });

    it('유니코드 말줄임표도 잡는다(맥에서 자동 치환된다)', () => {
        const problems = malformedSwEnvValues({
            ...validEnv(),
            VITE_FIREBASE_STORAGE_BUCKET: `${EXPECTED_PROJECT_ID}.firebase…`,
        });
        expect(problems).toHaveLength(1);
        expect(problems[0]).toContain('VITE_FIREBASE_STORAGE_BUCKET');
    });

    it('AIza + 35자 형태가 아닌 API 키를 잡는다', () => {
        for (const badKey of [
            'test-api-key', // 아예 다른 형태
            `AIza${'0'.repeat(34)}`, // 한 자 짧다
            `AIza${'0'.repeat(36)}`, // 한 자 길다
            `BIza${'0'.repeat(35)}`, // 접두사가 다르다
            `AIza${'0'.repeat(34)}!`, // 허용되지 않는 문자
        ]) {
            const problems = malformedSwEnvValues({ ...validEnv(), VITE_FIREBASE_API_KEY: badKey });
            expect(problems.join('\n')).toContain('VITE_FIREBASE_API_KEY');
        }
    });

    it('잘린 API 키는 두 검사 모두에 걸린다 — 실제 사고 값의 형태', () => {
        const problems = malformedSwEnvValues({
            ...validEnv(),
            VITE_FIREBASE_API_KEY: `${FAKE_API_KEY}...`,
        });
        expect(problems).toHaveLength(2);
        expect(problems.join('\n')).toContain('말줄임표');
        expect(problems.join('\n')).toContain('형식');
        // 39자 키에 말줄임표 셋이 붙어 42자 — 사고 당시와 같은 길이다
        expect(problems.join('\n')).toContain('42자');
    });

    it('누락은 여기서 보고하지 않는다 — missingSwEnvKeys 의 몫이다', () => {
        const env: Record<string, string | undefined> = { ...validEnv() };
        env.VITE_FIREBASE_API_KEY = '';
        delete env.VITE_FIREBASE_APP_ID;
        expect(malformedSwEnvValues(env)).toEqual([]);
    });

    it('사유에 값 자체는 담지 않는다 — 키 이름과 길이만으로 원인이 특정된다', () => {
        const secretish = 'AIzaSyTHIS_MUST_NOT_APPEAR_IN_LOGS_00';
        const problems = malformedSwEnvValues({
            ...validEnv(),
            VITE_FIREBASE_API_KEY: secretish,
        });
        expect(problems).not.toEqual([]);
        expect(problems.join('\n')).not.toContain(secretish);
    });
});

describe('swConfigDecision', () => {
    // 픽스처의 타 프로젝트명은 중립적인 가짜 이름을 쓴다 —
    // serviceIdentityHygiene 테스트가 scripts/ 로 유입되는 타 도메인 용어를 막기 때문이다.
    const OTHER_PROJECT = 'some-other-project';

    it('이 저장소 설정이 온전하면 생성한다', () => {
        expect(swConfigDecision({ env: validEnv(), expectedProjectId: EXPECTED_PROJECT_ID })).toEqual({
            action: 'write',
        });
    });

    it('다른 프로젝트의 설정이면 덮어쓰지 않고 건너뛴다', () => {
        const decision = swConfigDecision({
            env: { ...validEnv(), VITE_FIREBASE_PROJECT_ID: OTHER_PROJECT },
            expectedProjectId: EXPECTED_PROJECT_ID,
        });
        expect(decision.action).toBe('skip');
        // 사유에 두 프로젝트가 모두 드러나야 사람이 원인을 바로 안다
        if (decision.action !== 'skip') throw new Error('unreachable');
        expect(decision.reason).toContain(EXPECTED_PROJECT_ID);
        expect(decision.reason).toContain(OTHER_PROJECT);
    });

    it('프로젝트 불일치는 값이 모두 채워져 있어도 막는다(그 경우가 더 위험하다)', () => {
        // 키도 형태가 온전한 값을 쓴다 — 그래야 skip 이 형태 검사가 아니라
        // 프로젝트 불일치에서 나왔다는 것이 이 테스트로 고정된다.
        const env = {
            VITE_FIREBASE_API_KEY: `AIza${'1'.repeat(35)}`,
            VITE_FIREBASE_AUTH_DOMAIN: `${OTHER_PROJECT}.firebaseapp.com`,
            VITE_FIREBASE_PROJECT_ID: OTHER_PROJECT,
            VITE_FIREBASE_STORAGE_BUCKET: `${OTHER_PROJECT}.firebasestorage.app`,
            VITE_FIREBASE_MESSAGING_SENDER_ID: '111111111111',
            VITE_FIREBASE_APP_ID: '1:111111111111:web:1111111111111111111111',
        };
        expect(missingSwEnvKeys(env)).toEqual([]);
        expect(
            swConfigDecision({ env, expectedProjectId: EXPECTED_PROJECT_ID }).action
        ).toBe('skip');
    });

    it('설정이 비어 있으면 백지로 덮어쓰지 않고 건너뛴다', () => {
        const decision = swConfigDecision({ env: {}, expectedProjectId: EXPECTED_PROJECT_ID });
        expect(decision.action).toBe('skip');
        if (decision.action !== 'skip') throw new Error('unreachable');
        // 복구 방법을 사유에 담아, 빌드 로그만 보고도 해결되게 한다
        expect(decision.reason).toContain('.env.local');
    });

    it('일부만 누락돼도 건너뛴다 — 부분 생성은 더 나쁘다', () => {
        const env: Record<string, string | undefined> = { ...validEnv() };
        delete env.VITE_FIREBASE_MESSAGING_SENDER_ID;
        const decision = swConfigDecision({ env, expectedProjectId: EXPECTED_PROJECT_ID });
        expect(decision.action).toBe('skip');
        if (decision.action !== 'skip') throw new Error('unreachable');
        expect(decision.reason).toContain('VITE_FIREBASE_MESSAGING_SENDER_ID');
    });

    it('projectId 가 맞고 키가 다 채워져 있어도 잘린 값이면 막는다', () => {
        // 이 케이스가 2026-08-04 에 가드를 그냥 통과했다 — 회귀 방지의 핵심이다.
        const env: Record<string, string> = {
            ...validEnv(),
            VITE_FIREBASE_API_KEY: `${FAKE_API_KEY}...`,
        };
        expect(env.VITE_FIREBASE_PROJECT_ID).toBe(EXPECTED_PROJECT_ID);
        expect(missingSwEnvKeys(env)).toEqual([]);

        const decision = swConfigDecision({ env, expectedProjectId: EXPECTED_PROJECT_ID });
        expect(decision.action).toBe('skip');
        if (decision.action !== 'skip') throw new Error('unreachable');
        expect(decision.reason).toContain('VITE_FIREBASE_API_KEY');
        // 빌드는 계속되므로, 이 dist 를 배포하면 안 된다는 경고가 사유에 있어야 한다
        expect(decision.reason).toContain('배포에 쓰면 안 된다');
    });

    it('누락과 형태 문제가 겹치면 누락을 먼저 알린다', () => {
        const env: Record<string, string | undefined> = {
            ...validEnv(),
            VITE_FIREBASE_API_KEY: 'not-a-real-key',
        };
        delete env.VITE_FIREBASE_APP_ID;

        const decision = swConfigDecision({ env, expectedProjectId: EXPECTED_PROJECT_ID });
        expect(decision.action).toBe('skip');
        if (decision.action !== 'skip') throw new Error('unreachable');
        expect(decision.reason).toContain('VITE_FIREBASE_APP_ID');
        expect(decision.reason).toContain('.env.local');
    });

    it('프로젝트 불일치가 형태 문제보다 앞선다 — 더 위험한 원인을 먼저 보여준다', () => {
        const decision = swConfigDecision({
            env: {
                ...validEnv(),
                VITE_FIREBASE_PROJECT_ID: OTHER_PROJECT,
                VITE_FIREBASE_API_KEY: `${FAKE_API_KEY}...`,
            },
            expectedProjectId: EXPECTED_PROJECT_ID,
        });
        expect(decision.action).toBe('skip');
        if (decision.action !== 'skip') throw new Error('unreachable');
        expect(decision.reason).toContain(OTHER_PROJECT);
    });
});

describe('필수 키 목록 ↔ 템플릿 플레이스홀더', () => {
    // 템플릿에 플레이스홀더를 추가하고 REQUIRED_SW_ENV_KEYS 를 잊으면, 그 값은 검사 없이
    // 빈 문자열로 치환된다 — 가드가 조용히 새는 경로라 양방향으로 고정한다.
    it('템플릿의 플레이스홀더와 1:1로 대응한다', () => {
        const templatePath = path.resolve(
            __dirname,
            '..',
            '..',
            '..',
            'public',
            'firebase-messaging-sw.template.js'
        );
        const template = readFileSync(templatePath, 'utf-8');
        const placeholders = [...template.matchAll(/__FIREBASE_([A-Z_]+)__/g)].map(m => m[1]);

        const fromKeys = REQUIRED_SW_ENV_KEYS.map(k => k.replace('VITE_FIREBASE_', ''));

        expect([...placeholders].sort()).toEqual([...fromKeys].sort());
    });
});
