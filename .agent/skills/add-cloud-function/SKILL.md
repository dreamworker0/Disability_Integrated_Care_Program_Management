---
name: add-cloud-function
description: functions/src/ 디렉터리에 새 Cloud Function을 추가하고 index.ts에 등록하는 패턴 가이드
---

# Cloud Function 추가 스킬

## functions/src/ 디렉터리 구조

```
functions/
├── src/
│   ├── index.ts                     ← 엔트리 (모든 함수를 re-export, initializeApp)
│   │
│   ├── api/                         ← onCall / onRequest 함수
│   │   ├── askAI.ts                 ← AI 답변 생성
│   │   ├── confirmPayment.ts        ← TossPayments 결제 확인
│   │   ├── createOrder.ts           ← 결제 주문 생성
│   │   ├── disableUser.ts           ← 사용자 비활성화 (admin)
│   │   ├── generateFeedbackDraft.ts ← AI 피드백 초안 (Firestore 트리거)
│   │   ├── holidayProxy.ts          ← 공휴일 API 프록시
│   │   ├── joinOrganization.ts      ← 초대 코드로 기관 가입
│   │   ├── ocrDocument.ts           ← OCR 문서 분석
│   │   ├── regenerateFeedbackDraft.ts ← AI 초안 재생성
│   │   ├── restoreUser.ts           ← 사용자 복원 (superAdmin)
│   │   ├── sendBulkReminder.ts      ← 일괄 알림톡 발송
│   │   ├── submitOrgApplication.ts  ← 기관 사용 신청
│   │   ├── submitPublicFeedback.ts  ← 공개 피드백 제출
│   │   └── withdrawOrganization.ts  ← 기관 자진 탈퇴
│   │
│   ├── triggers/                    ← Firestore/Auth 트리거
│   │   ├── setCustomClaims.ts       ← Custom Claims 자동 동기화
│   │   ├── trackFirstEmployee.ts    ← 첫 직원 가입 추적
│   │   ├── notifyRoleChange.ts      ← 역할 변경 알림
│   │   └── onUserDelete.ts          ← 사용자 삭제 후속 처리
│   │
│   ├── scheduler/                   ← 스케줄 함수
│   │   ├── syncHolidays.ts          ← 공휴일 동기화 (주 1회)
│   │   ├── backupFirestore.ts       ← Firestore 백업
│   │   ├── autoPurgeOrgs.ts         ← 미승인/탈퇴 기관 정리
│   │   ├── cleanupCertificateImages.ts ← 만료 이미지 정리
│   │   ├── computeDashboardStatsScheduler.ts ← 대시보드 통계 캐싱
│   │   └── sendInactiveOrgAlimtalkScheduled.ts ← 미활성 기관 알림톡
│   │
│   ├── caching/                     ← 대시보드 통계 캐싱 로직
│   │
│   ├── utils/                       ← 공통 유틸리티
│   │   ├── constants.ts             ← 공유 상수 (Rate Limit 한도 포함)
│   │   ├── rateLimit.ts             ← Rate Limiting (uid/ip 기반)
│   │   ├── secretParams.ts          ← Secret Manager 키 정의
│   │   ├── helpers.ts               ← 구조화 로깅, 에러 래퍼
│   │   ├── sendAlimtalk.ts          ← 카카오 알림톡 발송
│   │   ├── sendApprovalEmail.ts     ← 기관 승인 이메일
│   │   ├── sendNotification.ts      ← FCM 푸시 알림
│   │   ├── sendAdminNotice.ts       ← 기관 공지 발송
│   │   ├── sendFeedbackReply.ts     ← 피드백 답변
│   │   ├── sendManualApprovalAlimtalk.ts ← 수동 승인 알림톡
│   │   ├── notifyNewApplication.ts  ← 신규 신청 알림
│   │   ├── sentry.ts                ← Sentry 초기화
│   │   ├── discord.ts               ← Discord 웹훅
│   │   ├── fetchWithRetry.ts        ← 재시도 fetch
│   │   ├── createAuthenticatedProxy.ts ← 인증 프록시
│   │   └── payment.ts               ← 결제 유틸
│   │
│   └── __tests__/                   ← Cloud Functions 테스트
├── package.json                     ← Node 22, firebase-functions v6
└── tsconfig.json
```

## 함수 유형별 템플릿

### 1. onCall 함수 (사용자 호출)

> ⚠️ 사용자 호출 가능 함수에는 **반드시** `enforceAppCheck`와 `Rate Limiting`을 적용한다.

```ts
// api/newFunction.ts
import { onCall, HttpsError } from "firebase-functions/v2/https";
import { getFirestore } from "firebase-admin/firestore";
import { checkRateLimitByUid } from "../utils/rateLimit";
import { RATE_LIMITS } from "../utils/constants";

export const myFunction = onCall(
    {
        region: "asia-northeast3",
        enforceAppCheck: true,
        // 필요 시: memory: "512MiB", timeoutSeconds: 60
        // Secret 사용 시: secrets: [GEMINI_API_KEY]
    },
    async (request) => {
        // 1. 인증 확인
        if (!request.auth) {
            throw new HttpsError("unauthenticated", "로그인이 필요합니다.");
        }

        // 2. Rate Limiting (인증 직후, 로직 직전)
        await checkRateLimitByUid(
            "myFunction",
            request.auth.uid,
            RATE_LIMITS.myFunction.max,
            RATE_LIMITS.myFunction.windowSec
        );

        // 3. 비즈니스 로직
        const { param1, param2 } = request.data;
        try {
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
// api/newFunction.ts
import { onRequest } from "firebase-functions/v2/https";
import { wrapHttps } from "../utils/helpers";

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
// scheduler/newScheduler.ts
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
    async () => {
        try {
            logger.info("스케줄러 작업 시작");
            // 비즈니스 로직
        } catch (error) {
            logger.error("스케줄러 작업 실패", { error });
        }
    }
);
```

> ⚠️ **스케줄러 작성 시 주의사항**
> - **멱등성(Idempotency)**: 타임아웃이나 재시도 시 중복 실행되어도 문제 없도록 설계
> - **공휴일 예외**: 비즈니스 관련 알림은 공휴일 체크 로직 추가 고려

### 4. Firestore 트리거

```ts
// triggers/newTrigger.ts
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

## Rate Limiting 설정 추가 절차

새 onCall 함수에 Rate Limiting을 적용할 때:

1. **한도 정의**: `utils/constants.ts`의 `DEFAULT_RATE_LIMITS`에 항목 추가
```ts
functionName: { max: 5, windowSec: 60 },  // 분당 5회
```

2. **import 및 호출**: 위 onCall 템플릿 참조

> 상세한 Rate Limiting 아키텍처는 [add-rate-limiting 스킬](../add-rate-limiting/SKILL.md) 참고.

## Secret Manager 사용

API 키 등 민감한 값은 `utils/secretParams.ts`에 정의하고 함수 옵션에서 바인딩:

```ts
import { GEMINI_API_KEY } from "../utils/secretParams";

export const myFunction = onCall(
    { region: "asia-northeast3", enforceAppCheck: true, secrets: [GEMINI_API_KEY] },
    async (request) => {
        const key = GEMINI_API_KEY.value();
    }
);
```

> ⚠️ Secret으로 바인딩된 키는 `functions/.env`에 중복으로 넣지 않는다 (400 에러 발생).
> 에뮬레이터용 값은 `functions/.secret.local`에 보관.

## index.ts 등록 절차

새 파일을 만들었으면 `index.ts`에서 re-export한다:

```ts
// 섹션 주석으로 그룹핑
// 새 기능 이름
export { myFunction } from "./api/newFunction";
```

> ⚠️ `index.ts`에서 export하지 않으면 배포되지 않는다.

## 주의사항

1. **TypeScript ESM**: `import/export` 사용 (CommonJS 아님)
2. **리전**: `asia-northeast3` (서울) 고정
3. **Node 버전**: 22 (package.json `engines.node`로 지정)
4. **Firebase Admin**: `index.ts`에서 한 번만 `initializeApp()`. 개별 모듈에서는 `getFirestore()`, `getAuth()` 등만 호출
5. **에러 타입**: `catch (err: unknown)` → `(err as Error).message` 패턴
6. **CORS**: HTTP 함수는 `cors: true` 옵션 사용
7. **App Check**: 사용자 호출 함수에 `enforceAppCheck: true` 필수
8. **Rate Limiting**: 사용자 호출 함수에 `checkRateLimitByUid` 필수

## 배포 및 검증

```bash
# Functions만 배포 (/deploy 워크플로우 사용)
firebase deploy --only functions

# 로그 확인 (/logs 워크플로우 사용)
firebase functions:log --limit 50
```
