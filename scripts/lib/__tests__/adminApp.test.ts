/**
 * 관리 스크립트 프로젝트 가드 테스트.
 *
 * 이 가드가 지키는 스크립트들(db-export·migrateCustomClaims·deleteWrongVoucherPayments 등)은
 * 운영 데이터를 읽고 쓰고 지우므로 직접 실행해서 검증할 수 없다. 그래서 판정 로직을
 * 순수 함수로 분리하고 여기서 검증한다.
 */
import { describe, it, expect } from 'vitest';
import { projectMismatchReason, readCredentialProjectId, DEFAULT_PROJECT_ID } from '../adminApp';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

describe('projectMismatchReason', () => {
    // 픽스처의 타 프로젝트명은 일부러 중립적인 가짜 이름을 쓴다 —
    // serviceIdentityHygiene 테스트가 scripts/ 에 유입되는 타 도메인 용어를 막기 때문이다.
    const OTHER_PROJECT = 'some-other-project';

    it('자격증명 프로젝트가 대상과 다르면 중단 사유를 반환한다', () => {
        const reason = projectMismatchReason({
            targetProjectId: 'disability-integrated-care',
            credentialProjectId: OTHER_PROJECT,
            emulator: false,
        });
        expect(reason).not.toBeNull();
        // 사유에 두 프로젝트가 모두 드러나야 사람이 원인을 바로 안다
        expect(reason).toContain('disability-integrated-care');
        expect(reason).toContain(OTHER_PROJECT);
    });

    it('일치하면 통과시킨다', () => {
        expect(
            projectMismatchReason({
                targetProjectId: 'disability-integrated-care',
                credentialProjectId: 'disability-integrated-care',
                emulator: false,
            })
        ).toBeNull();
    });

    it('에뮬레이터 모드에서는 불일치여도 통과시킨다', () => {
        expect(
            projectMismatchReason({
                targetProjectId: 'demo-project',
                credentialProjectId: OTHER_PROJECT,
                emulator: true,
            })
        ).toBeNull();
    });

    it('자격증명 프로젝트를 알 수 없으면 막지 않는다 (판정 근거 없음)', () => {
        expect(
            projectMismatchReason({
                targetProjectId: 'disability-integrated-care',
                credentialProjectId: undefined,
                emulator: false,
            })
        ).toBeNull();
    });
});

describe('readCredentialProjectId', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'adminapp-'));
    const write = (name: string, body: string): string => {
        const p = path.join(tmp, name);
        fs.writeFileSync(p, body);
        return p;
    };

    it('서비스 계정 키의 project_id 를 읽는다', () => {
        const p = write('sa.json', JSON.stringify({ type: 'service_account', project_id: 'proj-a' }));
        expect(readCredentialProjectId(p)).toBe('proj-a');
    });

    it('gcloud ADC 의 quota_project_id 를 읽는다', () => {
        const p = write('adc.json', JSON.stringify({ type: 'authorized_user', quota_project_id: 'proj-b' }));
        expect(readCredentialProjectId(p)).toBe('proj-b');
    });

    it('경로가 없으면 undefined', () => {
        expect(readCredentialProjectId(undefined)).toBeUndefined();
    });

    it('파일이 존재하지 않아도 예외를 던지지 않는다', () => {
        expect(readCredentialProjectId(path.join(tmp, 'nope.json'))).toBeUndefined();
    });

    it('JSON 이 아니어도 예외를 던지지 않는다', () => {
        const p = write('bad.json', 'not json at all');
        expect(readCredentialProjectId(p)).toBeUndefined();
    });

    it('project_id 가 문자열이 아니면 undefined', () => {
        const p = write('weird.json', JSON.stringify({ project_id: 12345 }));
        expect(readCredentialProjectId(p)).toBeUndefined();
    });
});

describe('DEFAULT_PROJECT_ID', () => {
    it('이 저장소의 운영 프로젝트를 가리킨다', () => {
        expect(DEFAULT_PROJECT_ID).toBe('disability-integrated-care');
    });
});

// 가드를 만들어도 스크립트가 그것을 경유하지 않으면 의미가 없다. 2026-08-02 에 실제로
// 6개가 우회하고 있었고 — 그중 셋이 ADR-0002 마이그레이션 3종(쓰기·롤백 포함) 이었다 —
// projectId 를 FIREBASE_PROJECT_ID 환경변수만으로 정하고 자격증명이 어느 프로젝트인지는
// 보지 않았다. 손으로 찾아야 하는 검사는 다시 새므로 테스트로 고정한다.
describe('scripts/ 초기화 경로 위생', () => {
    const scriptsDir = path.resolve(__dirname, '..', '..');

    it('firebase-admin 을 초기화하는 스크립트는 가드를 경유하거나 에뮬레이터로 고정한다', () => {
        const offenders: string[] = [];

        for (const name of fs.readdirSync(scriptsDir)) {
            if (!name.endsWith('.ts')) continue;
            const source = fs.readFileSync(path.join(scriptsDir, name), 'utf-8');
            if (!source.includes('firebase-admin/app')) continue;

            const usesGuard = source.includes('initAdminApp');
            // seed-db 처럼 스스로 FIRESTORE_EMULATOR_HOST 를 설정해 프로덕션에 닿을 수 없는
            // 스크립트는 예외다 — 대입(=)까지 확인해 단순 참조와 구분한다.
            const pinsEmulator = /process\.env\.FIRESTORE_EMULATOR_HOST\s*=/.test(source);

            if (!usesGuard && !pinsEmulator) offenders.push(name);
        }

        expect(offenders).toEqual([]);
    });
});
