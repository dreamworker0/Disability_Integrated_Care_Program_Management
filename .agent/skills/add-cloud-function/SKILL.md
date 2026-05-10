---
name: add-cloud-function
description: functions/src/ 디렉터리에 새 Cloud Function을 추가하고 index.ts에 등록하는 패턴 가이드
---

# Cloud Function 추가 스킬

## functions/src/ 디렉터리 구조

장애인활동지원앱의 백엔드 로직 처리를 위한 Cloud Functions 구조입니다.

```
functions/
├── src/
│   ├── index.ts                     ← 엔트리 (모든 함수를 re-export)
│   ├── helpers.ts                   ← 공통 유틸 (구조화 로깅, 에러 래퍼)
│   │
│   ├── createActivityPlanSafe.ts    ← onCall (서버사이드 활동계획 중복 검증 및 생성)
│   ├── autoVerifyClient.ts          ← Firestore 트리거 (당사자 자동 승인 로직)
│   ├── sendAdminNotice.ts           ← onCall (기관 공지 발송)
│   ├── sendNotification.ts          ← 헬퍼 (FCM 푸시 알림)
│   ├── notifyNewOrganization.ts     ← Firestore 트리거 (신규 기관 신청 시 슈퍼관리자 푸시)
│   │
│   ├── backupFirestore.ts           ← 스케줄 (Firestore 백업)
│   ├── autoPurgeRecords.ts          ← 스케줄 (오래된 활동기록 데이터 정리)
│   │
│   ├── disableUser.ts               ← onCall (사용자 비활성화)
│   ├── setCustomClaims.ts           ← Firestore 트리거 (Custom Claims 자동 동기화)
│   ├── joinOrganization.ts          ← onCall (초대 코드로 기관 가입)
│   ├── sendApprovalEmail.ts        ← 헬퍼 (기관 승인 이메일 발송)
│   │
│   └── __tests__/                   ← Cloud Functions 테스트
├── package.json                     ← Node 22, firebase-functions v6, TypeScript
└── tsconfig.json
```

## 함수 유형별 템플릿

### 1. onCall 함수

```ts
// newFunction.ts
import { onCall, HttpsError } from "firebase-functions/v2/https";
import { getFirestore } from "firebase-admin/firestore";

const db = getFirestore();

export const myFunction = onCall(
    {
        region: "asia-northeast3",
        // 필요 시: memory: "512MiB", timeoutSeconds: 60
    },
    async (request) => {
        // 인증 확인
        if (!request.auth) {
            throw new HttpsError("unauthenticated", "로그인이 필요합니다.");
        }

        const { param1, param2 } = request.data;

        try {
            // 비즈니스 로직
            return { success: true };
        } catch (err: unknown) {
            console.error("myFunction 실패:", (err as Error).message);
            throw new HttpsError("internal", "처리에 실패했습니다.");
        }
    }
);
```

### 2. HTTP 함수 (onRequest)

```ts
// newFunction.ts
import { onRequest } from "firebase-functions/v2/https";
import { wrapHttps } from "./helpers";

export const myFunction = onRequest(
    {
        region: "asia-northeast3",
        cors: true,
    },
    wrapHttps("myFunction", async (req, res) => {
        // 비즈니스 로직
        res.json({ success: true });
    })
);
```

### 3. 스케줄 함수 (onSchedule)

```ts
// 방법 A: 모듈에서 직접 onSchedule 래핑
import { onSchedule } from "firebase-functions/v2/scheduler";
import * as logger from "firebase-functions/logger";

export const myScheduledFn = onSchedule(
    {
        schedule: "every 1 hours", // 또는 "0 14 * * 1" (월요일 오후 2시)
        timeZone: "Asia/Seoul",
        retryCount: 0,
        timeoutSeconds: 300,
        memory: "512MiB",
    },
    async (event) => {
        try {
            logger.info("스케줄러 작업 시작");
            // 비즈니스 로직
        } catch (error) {
            logger.error("스케줄러 작업 실패", { error });
        }
    }
);

// 방법 B: 로직 함수만 export, index.ts에서 onSchedule 래핑
export async function myScheduledLogic(): Promise<void> {
    // 비즈니스 로직
}

> ⚠️ **스케줄러 작성 시 주의사항**
> - **멱등성(Idempotency)**: 타임아웃이나 재시도 시 동일한 작업이 중복 실행되어도 문제가 없도록(예: 발송 완료 상태 기록 확인 등) 설계하세요.
> - **공휴일/휴일 예외**: 비즈니스 데스크 업무와 연관된 알림은, 필요시 공휴일을 체크하는 로직을 추가하여 발송을 스킵하거나 익일로 미룹니다.
```

### 4. Firestore 트리거

```ts
import { onDocumentCreated } from "firebase-functions/v2/firestore";

export const onItemCreated = onDocumentCreated(
    "activityPlans/{docId}",
    async (event) => {
        const data = event.data?.data();
        const docId = event.params.docId;

        if (!data) return;

        try {
            // 비즈니스 로직
            console.log("처리 완료:", docId);
        } catch (err: unknown) {
            console.error("처리 실패:", docId, (err as Error).message);
        }
    }
);
```

## index.ts 등록 절차

새 파일을 만들었으면 `index.ts`에서 re-export합니다:

```ts
// 섹션 주석으로 그룹핑
// 새 기능 이름
export { myFunction } from "./newFunction";
```

> ⚠️ `index.ts`에서 export하지 않으면 배포되지 않는다.

## helpers.ts 활용

공통 유틸리티를 적극 활용한다:

```ts
import { log, wrapHttps, wrapHandler } from "./helpers";

// 구조화 로깅 (Cloud Logging severity 기반 필터링)
log("INFO", "myFunction", "처리 시작", { userId: "abc" });
log("ERROR", "myFunction", "실패", { stack: error.stack });

// HTTP 핸들러 에러 자동 래핑
wrapHttps("myFunction", async (req, res) => { ... });

// onCall/트리거 핸들러 에러 자동 래핑
wrapHandler("myFunction", async (...args) => { ... });
```

## 환경변수

API 키 등은 `functions/.env` 파일에 추가합니다:

```bash
# functions/.env
MY_API_KEY=abcdef123456
```

코드에서 사용:
```ts
const apiKey = process.env.MY_API_KEY;
```

## 주의사항

1. **TypeScript ESM**: `import/export` 사용 (CommonJS 아님)
2. **리전**: `asia-northeast3` (서울) 고정
3. **Node 버전**: 22 (package.json `engines.node`로 지정)
4. **Firebase Admin**: `index.ts`에서 한 번만 `initializeApp()`. 개별 모듈에서는 `getFirestore()`, `getAuth()` 등만 호출
5. **에러 타입**: `catch (err: unknown)` → `(err as Error).message` 패턴
6. **CORS**: HTTP 함수는 `cors: true` 옵션 사용

## 배포 및 검증

```bash
# Functions만 배포 (/deploy-functions 워크플로우 사용)
firebase deploy --only functions

# 로그 확인 (/logs 워크플로우 사용)
firebase functions:log --limit 50
```
