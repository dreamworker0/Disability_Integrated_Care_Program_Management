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
    missingSwEnvKeys,
    swConfigDecision,
} from '../swConfigGuard';
import { DEFAULT_PROJECT_ID } from '../adminApp';
import { readFileSync } from 'fs';
import path from 'path';

/** 모든 필수 키가 이 저장소 값으로 채워진 정상 환경. */
function validEnv(): Record<string, string> {
    return {
        VITE_FIREBASE_API_KEY: 'test-api-key',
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
        const env = {
            VITE_FIREBASE_API_KEY: 'other-key',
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
