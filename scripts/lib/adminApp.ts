/**
 * 관리 스크립트용 firebase-admin 초기화 가드.
 *
 * ## 왜 필요한가
 *
 * `applicationDefault()` 와 `cert(GOOGLE_APPLICATION_CREDENTIALS)` 는 **자격증명이 속한
 * 프로젝트를 그대로 따라간다**. 따라서 `projectId` 를 고정하지 않은 스크립트는 그 머신의
 * `GOOGLE_APPLICATION_CREDENTIALS` 가 가리키는 아무 프로젝트나 향할 수 있다.
 *
 * 2026-08-02 에 실제로 이 상황이 발견됐다 — 개발 머신의 `GOOGLE_APPLICATION_CREDENTIALS`
 * 가 **이 저장소와 무관한 다른 서비스**의 서비스 계정을 가리키고 있었다. `db-export`,
 * `migrateCustomClaims`, `deleteWrongVoucherPayments`, `migrateLegacyData` 등이
 * `projectId` 없이 초기화하고 있어, 그대로 실행했다면 엉뚱한 운영 프로젝트를 읽거나
 * 쓰거나 지울 수 있었다. (구체적인 프로젝트명은 커밋 이력 참고 — 이 저장소의
 * serviceIdentityHygiene 테스트가 타 도메인 용어의 소스 유입을 막는다)
 *
 * 그래서 이 헬퍼는 두 가지를 강제한다:
 *   1. `projectId` 를 **항상 명시**해 자격증명의 프로젝트를 따라가지 않게 한다.
 *   2. 자격증명 파일의 `project_id` 가 대상과 다르면 **시작 전에 중단**한다.
 *      (조용히 성공하는 것보다 시끄럽게 멈추는 편이 낫다)
 *
 * ## 사용법
 *
 * ```ts
 * import { initAdminApp } from './lib/adminApp';
 * import { getFirestore } from 'firebase-admin/firestore';
 *
 * const app = initAdminApp();          // 기본 대상: disability-integrated-care
 * const db = getFirestore(app);
 * ```
 *
 * 다른 프로젝트를 의도적으로 대상으로 삼으려면 `FIREBASE_PROJECT_ID` 를 설정하거나
 * `initAdminApp({ projectId })` 로 명시한다. 에뮬레이터(`FIRESTORE_EMULATOR_HOST` 설정)
 * 에서는 자격증명 검사를 건너뛴다.
 */
import { initializeApp, applicationDefault, type App } from 'firebase-admin/app';
import * as fs from 'fs';

/** 이 저장소의 운영 프로젝트. 대상을 명시하지 않으면 여기로 간다. */
export const DEFAULT_PROJECT_ID = 'disability-integrated-care';

export interface ProjectCheckInput {
    /** 스크립트가 향하려는 프로젝트 */
    targetProjectId: string;
    /** 자격증명 파일에서 읽은 프로젝트 (판정 불가면 undefined) */
    credentialProjectId?: string;
    /** 에뮬레이터 모드 여부 */
    emulator: boolean;
}

/**
 * 순수 판정 함수 — 중단해야 하면 사유 문자열, 진행해도 되면 null.
 * (스크립트는 프로덕션을 건드려서 직접 실행 테스트가 어렵기 때문에 판정만 따로 뺐다)
 */
export function projectMismatchReason(input: ProjectCheckInput): string | null {
    if (input.emulator) return null;
    if (!input.credentialProjectId) return null;
    if (input.credentialProjectId === input.targetProjectId) return null;

    return [
        `자격증명의 프로젝트가 대상과 다르다.`,
        `  대상 프로젝트 : ${input.targetProjectId}`,
        `  자격증명      : ${input.credentialProjectId}`,
        ``,
        `이대로 진행하면 의도하지 않은 프로젝트의 데이터를 읽거나 변경할 수 있어 중단한다.`,
        `해결 방법 중 하나를 택한다:`,
        `  - GOOGLE_APPLICATION_CREDENTIALS 를 해제하고 gcloud ADC 를 쓴다`,
        `  - 대상 프로젝트의 서비스 계정 키를 GOOGLE_APPLICATION_CREDENTIALS 에 설정한다`,
        `  - 정말 ${input.credentialProjectId} 를 대상으로 하려면 FIREBASE_PROJECT_ID 로 명시한다`,
    ].join('\n');
}

/** 서비스 계정 JSON 에서 project_id 를 읽는다. 읽을 수 없으면 undefined. */
export function readCredentialProjectId(credPath?: string): string | undefined {
    if (!credPath) return undefined;
    try {
        const parsed: unknown = JSON.parse(fs.readFileSync(credPath, 'utf-8'));
        if (typeof parsed !== 'object' || parsed === null) return undefined;
        const record = parsed as Record<string, unknown>;
        // 서비스 계정 키는 project_id, gcloud ADC(authorized_user)는 quota_project_id 를 갖는다
        const id = record.project_id ?? record.quota_project_id;
        return typeof id === 'string' ? id : undefined;
    } catch {
        // 파일이 없거나 JSON 이 아니면 판정하지 않는다 — 여기서 막을 근거가 없다
        return undefined;
    }
}

export interface InitOptions {
    /** 대상 프로젝트를 코드에서 고정하고 싶을 때 */
    projectId?: string;
}

/**
 * 프로젝트를 고정하고 자격증명 불일치를 검사한 뒤 firebase-admin 을 초기화한다.
 * 불일치면 사유를 출력하고 **프로세스를 종료한다**(exit 1).
 */
export function initAdminApp(options: InitOptions = {}): App {
    const targetProjectId =
        options.projectId ?? process.env.FIREBASE_PROJECT_ID ?? DEFAULT_PROJECT_ID;
    const emulator = Boolean(process.env.FIRESTORE_EMULATOR_HOST);
    const credentialProjectId = readCredentialProjectId(process.env.GOOGLE_APPLICATION_CREDENTIALS);

    const reason = projectMismatchReason({ targetProjectId, credentialProjectId, emulator });
    if (reason) {
        console.error('\n🛑 프로젝트 불일치로 중단합니다\n');
        console.error(reason);
        console.error('');
        process.exit(1);
    }

    if (emulator) {
        console.log(`🧪 에뮬레이터 모드 — 프로젝트: ${targetProjectId} (${process.env.FIRESTORE_EMULATOR_HOST})`);
        return initializeApp({ projectId: targetProjectId });
    }

    console.log(`🔗 대상 프로젝트: ${targetProjectId}`);
    return initializeApp({ projectId: targetProjectId, credential: applicationDefault() });
}
