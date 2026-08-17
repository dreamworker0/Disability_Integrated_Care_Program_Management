/**
 * 배포 전 .env 검증 판정 테스트.
 *
 * 이 가드는 **프로덕션으로 가는 마지막 자동 관문**이다(그 뒤로는 사람이 로그를 읽는 것뿐).
 * 워크플로를 직접 실행해 검증할 수 없으므로 adminApp·swConfigGuard 와 같은 방식으로
 * 판정만 순수 함수로 떼어 검증한다.
 */
import { describe, it, expect } from 'vitest';
import {
    REQUIRED_DEPLOY_ENV_KEYS,
    WATCHED_VALUE_KEYS,
    conflictingEnvValues,
    deployEnvProblems,
    parseGeneratedSwConfig,
    type EnvSource,
} from '../deployEnvGuard';
import { EXPECTED_PROJECT_ID, REQUIRED_SW_ENV_KEYS } from '../swConfigGuard';
import { readFileSync } from 'fs';
import path from 'path';

/** 형태 검사를 통과하는 가짜 웹 API 키 — `AIza` + 35자 = 39자. */
const FAKE_API_KEY = `AIza${'0'.repeat(35)}`;

/** 모든 필수 값이 이 저장소 것으로 채워진 정상 `.env`. */
function validEnv(): Record<string, string> {
    return {
        VITE_FIREBASE_API_KEY: FAKE_API_KEY,
        VITE_FIREBASE_AUTH_DOMAIN: `${EXPECTED_PROJECT_ID}.firebaseapp.com`,
        VITE_FIREBASE_PROJECT_ID: EXPECTED_PROJECT_ID,
        VITE_FIREBASE_STORAGE_BUCKET: `${EXPECTED_PROJECT_ID}.firebasestorage.app`,
        VITE_FIREBASE_MESSAGING_SENDER_ID: '000000000000',
        VITE_FIREBASE_APP_ID: '1:000000000000:web:0000000000000000000000',
        ALIMTALK_PROXY_URL: 'https://example.invalid/alimtalk',
        HOLIDAY_API_KEY: 'holiday-key-placeholder',
    };
}

/** 주어진 env 와 일치하는 SW 파일 원문을 만든다(generate-sw-config 의 출력 형태). */
function swSourceFor(env: Record<string, string>): string {
    return `firebase.initializeApp({
    apiKey: '${env.VITE_FIREBASE_API_KEY}',
    authDomain: '${env.VITE_FIREBASE_AUTH_DOMAIN}',
    projectId: '${env.VITE_FIREBASE_PROJECT_ID}',
    storageBucket: '${env.VITE_FIREBASE_STORAGE_BUCKET}',
    messagingSenderId: '${env.VITE_FIREBASE_MESSAGING_SENDER_ID}',
    appId: '${env.VITE_FIREBASE_APP_ID}',
});`;
}

describe('parseGeneratedSwConfig', () => {
    it('생성된 형태에서 6개 필드를 모두 뽑는다', () => {
        const env = validEnv();
        expect(parseGeneratedSwConfig(swSourceFor(env))).toEqual({
            apiKey: env.VITE_FIREBASE_API_KEY,
            authDomain: env.VITE_FIREBASE_AUTH_DOMAIN,
            projectId: env.VITE_FIREBASE_PROJECT_ID,
            storageBucket: env.VITE_FIREBASE_STORAGE_BUCKET,
            messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID,
            appId: env.VITE_FIREBASE_APP_ID,
        });
    });

    it('형태가 다르면 빈 객체를 돌려준다(조용히 맞다고 하지 않는다)', () => {
        expect(parseGeneratedSwConfig('firebase.initializeApp(CONFIG);')).toEqual({});
    });
});

describe('커밋된 public/firebase-messaging-sw.js', () => {
    // 생성 형식이 바뀌면 파서가 조용히 빈 객체를 돌려주고 일치 검사가 무력화된다.
    // 실제 추적 파일로 파서를 고정해 그 경로를 막는다.
    const source = readFileSync(
        path.resolve(__dirname, '..', '..', '..', 'public', 'firebase-messaging-sw.js'),
        'utf-8'
    );

    it('파서가 6개 필드를 모두 찾는다', () => {
        const parsed = parseGeneratedSwConfig(source);
        expect(Object.keys(parsed).sort()).toEqual(
            ['apiKey', 'appId', 'authDomain', 'messagingSenderId', 'projectId', 'storageBucket'].sort()
        );
    });

    it('이 저장소의 운영 프로젝트를 가리킨다', () => {
        expect(parseGeneratedSwConfig(source).projectId).toBe(EXPECTED_PROJECT_ID);
    });
});

describe('conflictingEnvValues', () => {
    it('파일이 갈라져 있어도 값이 겹치지 않으면 문제없다 — 이게 이 저장소의 정상 상태다', () => {
        // 로컬은 프런트엔드용 루트 .env 와 백엔드용 functions/.env 로 나뉘어 있다.
        const sources: EnvSource[] = [
            { file: '.env', values: { VITE_FIREBASE_PROJECT_ID: EXPECTED_PROJECT_ID } },
            { file: 'functions/.env', values: { ALIMTALK_PROXY_URL: 'https://example.invalid/a' } },
        ];
        expect(conflictingEnvValues(sources, WATCHED_VALUE_KEYS)).toEqual([]);
    });

    it('같은 키를 다른 값으로 정의하면 알린다', () => {
        const sources = [
            { file: '.env', values: { ALIMTALK_PROXY_URL: 'https://a.invalid' } },
            { file: 'functions/.env', values: { ALIMTALK_PROXY_URL: 'https://b.invalid' } },
        ];
        const problems = conflictingEnvValues(sources, WATCHED_VALUE_KEYS);
        expect(problems).toHaveLength(1);
        expect(problems[0]).toContain('ALIMTALK_PROXY_URL');
        expect(problems[0]).toContain('.env');
        expect(problems[0]).toContain('functions/.env');
        expect(problems[0]).toContain('ENV_FILE');
    });

    it('같은 키를 같은 값으로 정의하는 것은 문제가 아니다', () => {
        const sources = [
            { file: '.env', values: { ALIMTALK_PROXY_URL: 'https://same.invalid' } },
            { file: 'functions/.env', values: { ALIMTALK_PROXY_URL: 'https://same.invalid' } },
        ];
        expect(conflictingEnvValues(sources, WATCHED_VALUE_KEYS)).toEqual([]);
    });

    it('사유에 값 자체는 담지 않는다', () => {
        const secretish = 'https://MUST-NOT-APPEAR.invalid';
        const problems = conflictingEnvValues(
            [
                { file: '.env', values: { ALIMTALK_PROXY_URL: secretish } },
                { file: 'functions/.env', values: { ALIMTALK_PROXY_URL: 'https://other.invalid' } },
            ],
            WATCHED_VALUE_KEYS
        );
        expect(problems).not.toEqual([]);
        expect(problems.join('\n')).not.toContain(secretish);
    });
});

describe('deployEnvProblems', () => {
    // ── 실제로 있었던 오진 ──
    it('루트 .env 와 functions/.env 를 합쳐 넘기면 통과한다', () => {
        // 초기 버전은 루트 .env 만 읽어, ALIMTALK_PROXY_URL 이 functions/.env 에 정상적으로
        // 있는 상태에서도 "값이 없다"고 실패했다. 합집합이 ENV_FILE 의 내용이다.
        const frontend: Record<string, string> = { ...validEnv() };
        delete frontend.ALIMTALK_PROXY_URL;
        const backend: Record<string, string> = { ALIMTALK_PROXY_URL: 'https://example.invalid/alimtalk' };

        // 루트만 보면 실패한다
        expect(deployEnvProblems({ env: frontend }).join('\n')).toContain('ALIMTALK_PROXY_URL');

        // 합치면 통과한다
        const merged = { ...frontend, ...backend };
        expect(
            deployEnvProblems({
                env: merged,
                sources: [
                    { file: '.env', values: frontend },
                    { file: 'functions/.env', values: backend },
                ],
                swFileSource: swSourceFor(validEnv()),
            })
        ).toEqual([]);
    });

    it('파일 간 값 충돌은 sources 를 넘겼을 때만 본다', () => {
        const env = validEnv();
        const problems = deployEnvProblems({
            env,
            sources: [
                { file: '.env', values: { ...env, ALIMTALK_PROXY_URL: 'https://a.invalid' } },
                { file: 'functions/.env', values: { ALIMTALK_PROXY_URL: 'https://b.invalid' } },
            ],
            swFileSource: swSourceFor(env),
        });
        expect(problems.join('\n')).toContain('동시에 만족');
    });

    it('정상 설정이면 통과한다(문제 없음)', () => {
        const env = validEnv();
        expect(deployEnvProblems({ env, swFileSource: swSourceFor(env) })).toEqual([]);
    });

    it('배포 대상까지 일치하면 통과한다', () => {
        const env = validEnv();
        expect(
            deployEnvProblems({
                env,
                swFileSource: swSourceFor(env),
                deployTargetProjectId: EXPECTED_PROJECT_ID,
            })
        ).toEqual([]);
    });

    // ── 회귀 방지의 핵심 ──
    it('잘린 API 키를 막는다 — 이전 인라인 검사가 통과시킨 바로 그 값', () => {
        // 2026-08-04 클라우드 환경의 실제 값 형태: 정상 키 + 리터럴 '...' = 42자.
        // 비어 있지 않으므로 `grep -q "^KEY=.\+"` 는 통과한다.
        const env = { ...validEnv(), VITE_FIREBASE_API_KEY: `${FAKE_API_KEY}...` };
        const problems = deployEnvProblems({ env, swFileSource: swSourceFor(validEnv()) });

        expect(problems).not.toEqual([]);
        expect(problems.join('\n')).toContain('VITE_FIREBASE_API_KEY');
        expect(problems.join('\n')).toContain('말줄임표');
    });

    it('어느 키든 말줄임표로 끝나면 막는다', () => {
        const env = { ...validEnv(), ALIMTALK_PROXY_URL: 'https://example.invalid/ali...' };
        const problems = deployEnvProblems({ env, swFileSource: swSourceFor(validEnv()) });
        expect(problems.join('\n')).toContain('ALIMTALK_PROXY_URL');
    });

    it('필수 키가 비면 막고, 어느 키인지 알려준다', () => {
        const env: Record<string, string | undefined> = { ...validEnv() };
        delete env.ALIMTALK_PROXY_URL;
        const problems = deployEnvProblems({ env });
        expect(problems.join('\n')).toContain('ALIMTALK_PROXY_URL');
        expect(problems.join('\n')).toContain('ENV_FILE');
    });

    it('필수 키가 비어 있으면 추적 파일 일치 검사는 하지 않는다(먼저 채우는 게 순서)', () => {
        const env: Record<string, string | undefined> = { ...validEnv() };
        delete env.VITE_FIREBASE_API_KEY;
        // 일부러 어긋난 SW 파일을 줘도 일치 관련 사유는 나오지 않아야 한다
        const problems = deployEnvProblems({
            env,
            swFileSource: swSourceFor({ ...validEnv(), VITE_FIREBASE_APP_ID: 'different' }),
        });
        expect(problems.join('\n')).not.toContain('firebase-messaging-sw.js');
    });

    it('다른 프로젝트의 설정이면 막는다', () => {
        const other = 'some-other-project';
        const env = { ...validEnv(), VITE_FIREBASE_PROJECT_ID: other };
        const problems = deployEnvProblems({ env, swFileSource: swSourceFor(env) });
        expect(problems.join('\n')).toContain(EXPECTED_PROJECT_ID);
        expect(problems.join('\n')).toContain(other);
    });

    it('배포 대상과 번들 프로젝트가 다르면 막는다', () => {
        const env = validEnv();
        const problems = deployEnvProblems({
            env,
            swFileSource: swSourceFor(env),
            deployTargetProjectId: 'some-other-project',
        });
        expect(problems.join('\n')).toContain('배포 대상');
    });

    // ── prebuild 가드로는 잡히지 않는 경로 ──
    it('커밋된 SW 파일과 .env 가 어긋나면 막는다', () => {
        const env = validEnv();
        const staleSw = swSourceFor({ ...env, VITE_FIREBASE_API_KEY: `AIza${'1'.repeat(35)}` });
        const problems = deployEnvProblems({ env, swFileSource: staleSw });

        expect(problems.join('\n')).toContain('VITE_FIREBASE_API_KEY');
        expect(problems.join('\n')).toContain('firebase-messaging-sw.js');
        // 왜 위험한지가 사유에 있어야 한다
        expect(problems.join('\n')).toContain('FCM 서비스워커');
    });

    // ── 실제로 통과시켰던 누락 ──
    it('필수 목록에 없는 키라도 커밋된 SW 파일에 값이 있으면 비어 있는 것을 막는다', () => {
        // 2026-08-05: 로컬 env 3개 파일에 VITE_FIREBASE_STORAGE_BUCKET 이 없었는데
        // 필수 4개에 들지 않아 초기 버전이 그대로 통과시켰다. 그 상태로 배포하면 번들의
        // firebaseConfig.storageBucket 이 undefined 가 되어 Storage 기능이 죽는다.
        const env: Record<string, string | undefined> = { ...validEnv() };
        delete env.VITE_FIREBASE_STORAGE_BUCKET;
        // 필수 검사로는 안 걸린다 — ADR-0001 의 4개에 들지 않는다
        expect(REQUIRED_DEPLOY_ENV_KEYS).not.toContain('VITE_FIREBASE_STORAGE_BUCKET');

        const problems = deployEnvProblems({ env, swFileSource: swSourceFor(validEnv()) });
        expect(problems.join('\n')).toContain('VITE_FIREBASE_STORAGE_BUCKET');
        expect(problems.join('\n')).toContain('storageBucket');
        expect(problems.join('\n')).toContain('빠진 채 배포된다');
    });

    it('SW 파일 형식이 깨져 필드를 못 찾으면 막는다(빈 파싱을 통과로 오해하지 않는다)', () => {
        const problems = deployEnvProblems({
            env: validEnv(),
            swFileSource: 'firebase.initializeApp(SOMETHING_ELSE);',
        });
        expect(problems.join('\n')).toContain('찾지 못했다');
    });

    it('SW 원문이 없으면 일치 검사만 건너뛰고 나머지는 본다', () => {
        expect(deployEnvProblems({ env: validEnv() })).toEqual([]);

        const env = { ...validEnv(), VITE_FIREBASE_API_KEY: 'not-a-key' };
        expect(deployEnvProblems({ env }).join('\n')).toContain('VITE_FIREBASE_API_KEY');
    });

    it('사유에 값 자체는 담지 않는다 — 로그에 보존되는 문장이다', () => {
        const secretish = 'AIzaSyTHIS_MUST_NOT_APPEAR_IN_LOGS_00';
        const problems = deployEnvProblems({
            env: { ...validEnv(), VITE_FIREBASE_API_KEY: secretish },
        });
        expect(problems).not.toEqual([]);
        expect(problems.join('\n')).not.toContain(secretish);
    });
});

describe('누락 안내 문구', () => {
    // 키마다 출처가 다르다. HOLIDAY_API_KEY 는 ENV_FILE 이 아니라 별도 시크릿에서 오는데
    // 모두 "ENV_FILE 을 확인하라"고 안내하면 엉뚱한 곳을 뒤지게 된다.
    it('ENV_FILE 에서 오는 키는 ENV_FILE 을 가리킨다', () => {
        const env = validEnv();
        delete env.ALIMTALK_PROXY_URL;
        const problems = deployEnvProblems({ env });
        expect(problems.some(p => p.includes('ALIMTALK_PROXY_URL') && p.includes('ENV_FILE'))).toBe(true);
    });

    it('별도 시크릿에서 오는 키는 그 사실을 알린다', () => {
        const env = validEnv();
        delete env.HOLIDAY_API_KEY;
        const problems = deployEnvProblems({ env });
        const hit = problems.find(p => p.startsWith('HOLIDAY_API_KEY'));
        expect(hit).toBeDefined();
        expect(hit).toContain('secrets.HOLIDAY_API_KEY');
    });
});

describe('키 목록', () => {
    // ADR-0001 이 정한 4개 + 이후 사고로 추가된 것. 여기에 키를 더하는 것은 새로운 배포
    // 실패 모드를 만드는 일이라, 의도적으로 바꿀 때만 이 테스트를 함께 고치도록 고정한다.
    it('필수 키 목록이 의도대로다', () => {
        expect([...REQUIRED_DEPLOY_ENV_KEYS]).toEqual([
            'VITE_FIREBASE_API_KEY',
            'VITE_FIREBASE_PROJECT_ID',
            'VITE_FIREBASE_APP_ID',
            'ALIMTALK_PROXY_URL',
            // 2026-08-17: 값이 비어도 배포가 통과해, 주 1회 도는 syncHolidays 가
            // 실패할 때에야 드러났다. 그 사이 임시공휴일이 반영되지 않는다.
            'HOLIDAY_API_KEY',
        ]);
    });

    it('형태 검사 대상은 SW 필수 키 전부를 포함한다 — prebuild 와 같은 기준', () => {
        for (const key of REQUIRED_SW_ENV_KEYS) {
            expect(WATCHED_VALUE_KEYS).toContain(key);
        }
    });
});
