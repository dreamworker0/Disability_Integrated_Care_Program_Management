// E2E 에뮬레이터 테스트 공용 상수.
// demo- 접두사 프로젝트는 Firebase CLI가 오프라인 전용으로 취급하므로
// 어떤 경우에도 운영 백엔드에 닿지 않는다.
export const E2E_PROJECT_ID = 'demo-e2e-disability';

// `emulators:exec` 가 넣어 준 주소를 따른다 — CI 는 같은 PC 의 다른 에뮬레이터와 부딪히지 않게
// 기본 포트가 아닌 번호로 띄운다(scripts/lib/ciEmulatorConfig.ts). 없으면 firebase.json 기본 포트.
export const AUTH_EMULATOR_HOST = process.env.FIREBASE_AUTH_EMULATOR_HOST || '127.0.0.1:9099';
export const FIRESTORE_EMULATOR_HOST = process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8080';
export const STORAGE_EMULATOR_HOST = process.env.FIREBASE_STORAGE_EMULATOR_HOST || '127.0.0.1:9199';

/** 에뮬레이터 전용 dev 서버 포트 (기존 mock E2E의 5173과 분리) */
export const DEV_SERVER_PORT = 5180;

export const ORG_ID = 'e2e-org';
export const ORG_NAME = 'E2E 테스트기관';
export const GROUP_NAME = 'A반';

export const E2E_USERS = {
    admin: {
        uid: 'e2e-admin',
        email: 'admin@e2e.test',
        password: 'e2e-Admin!234',
        name: '김관리',
        role: 'admin',
    },
    employee: {
        uid: 'e2e-employee',
        email: 'employee@e2e.test',
        password: 'e2e-Employee!234',
        name: '박지원',
        role: 'employee',
    },
    // ↓ 아래 계정들은 **상태를 바꾸는 스펙 전용**이다. 공유 계정(admin/employee)을 바꾸면
    //   fullyParallel 로 함께 도는 다른 스펙이 바뀐 상태를 보게 된다.
    /** staff-handover.spec.ts 가 퇴사 처리하는 직원. 다른 스펙은 쓰지 말 것. */
    resignee: {
        uid: 'e2e-resignee',
        email: 'resignee@e2e.test',
        password: 'e2e-Resignee!234',
        name: '최퇴사',
        role: 'employee',
    },
    /** theme-toggle.spec.ts 전용 관리자 — 테마는 users/{uid}.theme 로 DB 에 동기화되어 다음 로그인에 따라온다. */
    themeAdmin: {
        uid: 'e2e-theme-admin',
        email: 'theme-admin@e2e.test',
        password: 'e2e-Theme!234',
        name: '윤테마',
        role: 'admin',
    },
} as const;

export const BENEFICIARIES = [
    { id: 'e2e-ben-1', name: '홍길동', gender: '남' },
    { id: 'e2e-ben-2', name: '김이음', gender: '여' },
] as const;

/**
 * 공유 시드(A반·홍길동/김이음)와 분리된, 상태를 바꾸는 스펙 전용 반·이용자.
 * 각 반은 당월 반편성에 이용자 1명이 묶여 있다(달력·결석 모달의 activeClients 는 반편성 기준).
 */
export const DEDICATED_GROUPS = {
    /** staff-handover.spec.ts — resignee 가 담당. 퇴사 처리 후 재배정 대상이 된다. */
    handover: {
        group: 'B반',
        staffUid: E2E_USERS.resignee.uid,
        beneficiary: { id: 'e2e-ben-handover', name: '서인계', gender: '여' },
    },
    /** bulk-absence.spec.ts — 결석을 일괄 등록했다가 되돌린다. */
    bulkAbsence: {
        group: 'C반',
        staffUid: E2E_USERS.admin.uid,
        beneficiary: { id: 'e2e-ben-absence', name: '나결석', gender: '남' },
    },
} as const;
