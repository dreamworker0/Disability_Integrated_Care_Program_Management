# Cloud Functions API 문서

> **최종 갱신일:** 2026-06-12
> **리전:** `asia-northeast3` (서울)
> **전역 설정:** `maxInstances: 50`, `memory: 256MiB`, `timeout: 120s`, `concurrency: 15`

---

## 목차

- [1. API (Callable / HTTP)](#1-api-callable--http) — 13개
- [2. Triggers (Firestore / Auth)](#2-triggers-firestore--auth) — 4개
- [3. Scheduler](#3-scheduler) — 6개
- [4. Utils (알림 및 공통 헬퍼)](#4-utils-알림-및-공통-헬퍼) — 5개
- [5. Caching](#5-caching) — 1개

**총 함수 수: 29개**

---

## 1. API (Callable / HTTP)

### 1.1 `ocrDocument`

| 항목 | 내용 |
|------|------|
| **타입** | `onCall` |
| **설명** | 비영리 증빙 서류를 AI(Claude Sonnet, 실패 시 Gemini)로 OCR 처리하여 기관 정보를 추출 |
| **필수 파라미터** | `storagePath` (string) 또는 `imageBase64` (string) 중 하나 필수. 선택: `mimeType` (string) |
| **응답 형식** | `{ orgName, bizNumber, repName, address, phone, isNonProfit, orgType, confidence, raw }` |
| **권한 요구사항** | 인증된 사용자 (로그인 필수) |
| **비고** | `memory: 512MiB`, `minInstances: 0`(상시 워밍 제거 — Cloud Run 비용 절감, 2026-07 재도입 금지), `concurrency: 5`, `enforceAppCheck: true`, secrets: `ANTHROPIC_API_KEY`·`GEMINI_API_KEY`. Rate Limit: 사용자당 분당 3회. 이미지 크기 최대 5MB |

---

### 1.2 `holidayProxy`

| 항목 | 내용 |
|------|------|
| **타입** | `onRequest` (HTTP, `createAuthenticatedProxy` 사용) |
| **설명** | 공공데이터 포털 공휴일 API 프록시 |
| **필수 파라미터** | Query: `solYear` (string, 필수), `numOfRows` (number, 선택, 기본값: 50) |
| **응답 형식** | 공공데이터 포털 API 원본 JSON 응답 |
| **권한 요구사항** | 인증된 사용자 (Firebase Auth 토큰 필수) |
| **비고** | CORS 허용 도메인 제한. IP 기반 Rate Limit 적용 (Remote Config에서 실시간 조회). params: `HOLIDAY_API_KEY` |

---

### 1.3 `disableUser`

| 항목 | 내용 |
|------|------|
| **타입** | `onCall` |
| **설명** | 직원 비활성화 (Soft Delete) — Auth 비활성화 없이 Firestore `users` 문서의 status를 `disabled`로 변경 |
| **필수 파라미터** | `uid` (string) — 비활성화할 대상 사용자 UID |
| **응답 형식** | `{ success: true }` |
| **권한 요구사항** | `admin` 또는 `superAdmin` (자기 자신 비활성화 불가, admin은 동일 기관 직원만 가능) |
| **비고** | `enforceAppCheck: true`. 교차 기관 검증 포함 |

---

### 1.4 `restoreUser`

| 항목 | 내용 |
|------|------|
| **타입** | `onCall` |
| **설명** | 비활성화된 계정을 복원 (Firebase Auth re-enable + Firestore 문서 재생성) |
| **필수 파라미터** | `email` (string), `organizationId` (string). 선택: `name` (string), `role` (string, `admin` 또는 `employee`만 허용) |
| **응답 형식** | `{ success: true, uid, name, email }` |
| **권한 요구사항** | `superAdmin` 전용 |
| **비고** | `enforceAppCheck: true`. 대상 기관이 `approved` 상태인지 검증. 권한 상승 방지 (superAdmin 역할로 복원 불가) |

---

### 1.5 `joinOrganization`

| 항목 | 내용 |
|------|------|
| **타입** | `onCall` |
| **설명** | 초대 코드로 기관 가입 — 트랜잭션으로 race condition 방지, Claims 즉시 설정 |
| **필수 파라미터** | `code` (string, 6자리 초대 코드) |
| **응답 형식** | `{ success: true, orgId, orgName, role }` |
| **권한 요구사항** | 인증된 사용자 (익명 사용자 차단, Google 계정 필수) |
| **비고** | `enforceAppCheck: true`. Rate Limit: 사용자당 시간당 5회 (브루트포스 방지). `preRegistered` 서브컬렉션 이메일 매칭. **멤버가 0명인 기관의 첫 가입자만** 자동으로 `admin` 역할 배정 — admin 이 없어진 기관에 가입하면 `employee` 로 넣고 WARNING + Sentry 경고를 남긴다(superAdmin 이 role 지정으로 복구, [role-based-access §2.1](../.agent/rules/role-based-access.md)) |

---

### 1.6 `askAI`

| 항목 | 내용 |
|------|------|
| **타입** | `onCall` |
| **설명** | AI 도우미 — FAQ + 사용 설명서 기반으로 Claude Haiku(실패 시 Gemini flash-lite)가 사용자 질문에 답변 |
| **필수 파라미터** | `question` (string, 최대 500자) |
| **응답 형식** | `{ answer: string }` |
| **권한 요구사항** | 인증된 사용자 (로그인 필수) |
| **비고** | `timeout: 30s`, `enforceAppCheck: true`, `cors: true`, secrets: `ANTHROPIC_API_KEY`·`GEMINI_API_KEY`. Rate Limit: 분당 5회 |

---

### 1.7 `submitOrgApplication`

| 항목 | 내용 |
|------|------|
| **타입** | `onCall` |
| **설명** | 기관 가입 신청서 및 비영리 증빙서류 업로드 (로그인 불요, 공개 엔드포인트) |
| **필수 파라미터** | `orgName` (string), `applicantName` (string), `applicantEmail` (string), `applicantPhone` (string), `imageBase64` (string), `imageMimeType` (string). 선택: `message` (string) |
| **응답 형식** | `{ success: true, orgId, uniqueNumberImageUrl }` |
| **권한 요구사항** | **인증 불요** (공개 엔드포인트) |
| **비고** | `memory: 512MiB`, `timeout: 120s`, `enforceAppCheck: true`, secrets: `ANTHROPIC_API_KEY`·`GEMINI_API_KEY`. Rate Limit: 동일 이메일로 시간당 6회 + OCR 전역 300회/일. 파일 크기 5MB 제한 |
| **접수 전 서류 검증** | 업로드·문서 생성 **이전에** OCR(`analyzeOrgDocument`) → 정책 판정(`utils/orgDocumentPolicy.evaluateOrgDocument`). `block`(판독 불가 · 인정되지 않는 서류 · 영리 사업자)이면 `failed-precondition` 으로 거부하고 Storage·Firestore에 **아무것도 남기지 않는다**. `pass`/`review` 면 종전대로 `pending` 문서를 생성하되 OCR 결과를 `aiVerifyDetail` 에 함께 저장해 `autoApproveOrgApplication` 이 재분석 없이 재사용한다. OCR 자체가 실패하면 차단하지 않고 접수한다 |
| **자동 승인(`pass`) 조건** | 비영리 판별 + 기관명 일치 + (고유번호 추출 **또는** 서류가 고유번호증 자체). 번호를 못 읽은 건은 `autoApproveOrgApplication` 이 기관명으로 중복 검사한다(`organizations` 에 `name`+`status` 복합 인덱스 필요) |

---

### 1.8 `submitPublicFeedback`

| 항목 | 내용 |
|------|------|
| **타입** | `onCall` |
| **설명** | 비로그인 사용자의 공개 문의/피드백 등록 |
| **필수 파라미터** | `userName` (string), `userEmail` (string), `message` (string) |
| **응답 형식** | `{ success: true }` |
| **권한 요구사항** | **인증 불요** (공개 엔드포인트) |
| **비고** | `timeout: 30s`, `enforceAppCheck: true`. Rate Limit: 동일 이메일로 시간당 5회. Firestore `feedbacks` 컬렉션에 `type: 'inquiry'`, `status: 'unread'`로 저장 |

---

### 1.9 `generateFeedbackDraft`

| 항목 | 내용 |
|------|------|
| **타입** | `onDocumentCreated` (Firestore 트리거) |
| **트리거 조건** | `feedbacks/{feedbackId}` 문서 생성 시 |
| **설명** | 의견 등록 시 AI 답변 초안 자동 생성 — FAQ 매칭 + 과거 답변 사례 참고. 디스코드 알림 동시 발송 |
| **필수 파라미터** | (트리거 — 파라미터 없음) |
| **응답 형식** | (반환값 없음, Firestore `feedbacks` 문서에 `aiDraft`, `aiMatchedFaqId`, `aiConfidence` 필드 업데이트) |
| **권한 요구사항** | (트리거 — 권한 검사 없음) |
| **비고** | `timeout: 90s`, `memory: 512MiB`, secrets: `ANTHROPIC_API_KEY`·`GEMINI_API_KEY`. 실패 시 기본 초안 저장. 첨부 이미지가 있으면 멀티모달 분석 |

---

### 1.10 `regenerateFeedbackDraft`

| 항목 | 내용 |
|------|------|
| **타입** | `onCall` |
| **설명** | 기존 피드백의 AI 답변 초안을 재생성 |
| **필수 파라미터** | `feedbackId` (string) |
| **응답 형식** | `{ success: true, faqId, confidence, draft }` |
| **권한 요구사항** | `superAdmin` 전용 |
| **비고** | `timeout: 60s`, `enforceAppCheck: true`, secrets: `ANTHROPIC_API_KEY`·`GEMINI_API_KEY`. 첨부 이미지 멀티모달 분석 포함 |

---

### 1.11 `createOrder`

| 항목 | 내용 |
|------|------|
| **타입** | `onCall` |
| **설명** | 결제 주문 사전 생성 — 서버에서 이용자 수 기반 금액 확정, `orders` 문서에 `PENDING` 상태로 기록 |
| **필수 파라미터** | (없음 — 서버에서 orgId 기반으로 자동 산정) |
| **응답 형식** | `{ orderId, amount, orderName, beneficiaryCount }` |
| **권한 요구사항** | `admin` 또는 `superAdmin` (기관 관리자만 결제 가능) |
| **비고** | `timeout: 30s`, `cors: true`. 금액은 서버에서만 산정 (클라이언트 입력 불신). orderId도 서버에서 생성 (위조 방지) |

---

### 1.12 `confirmPayment`

| 항목 | 내용 |
|------|------|
| **타입** | `onCall` |
| **설명** | 토스페이먼츠 결제 승인 — 주문 대조 + 금액 위변조 방지 + 중복 승인 방지 |
| **필수 파라미터** | `paymentKey` (string), `orderId` (string), `amount` (number, 0보다 큰 숫자) |
| **응답 형식** | `{ success: true, payment: { paymentKey, orderId, totalAmount, method, status } }` |
| **권한 요구사항** | 인증된 사용자 (본인 주문만 승인 가능) |
| **비고** | `timeout: 30s`, `cors: true`, secrets: `TOSS_SECRET_KEY`. 트랜잭션으로 `PENDING → PROCESSING → PAID` 상태 관리. 이미 PAID인 주문은 멱등 성공 응답. 만료 시간 검증 포함 |

---

### 1.13 `sendBulkReminder`

| 항목 | 내용 |
|------|------|
| **타입** | `onCall` |
| **설명** | 미활성 기관(멤버 없는 승인 기관)에 리마인더 알림톡 일괄 발송 |
| **필수 파라미터** | (없음) |
| **응답 형식** | `{ sentCount, failCount, noPhoneCount, results: [{ orgName, phone, success, message? }] }` |
| **권한 요구사항** | `superAdmin` 전용 |
| **비고** | `timeout: 120s`, `enforceAppCheck: true`, secrets: `ALIMTALK_PROXY_TOKEN` |

---

## 2. Triggers (Firestore / Auth)

### 2.1 `setCustomClaims`

| 항목 | 내용 |
|------|------|
| **타입** | `onDocumentWritten` |
| **트리거 조건** | `users/{uid}` 문서 생성/수정/삭제 시 |
| **설명** | 사용자 문서 변경 시 Firebase Auth Custom Claims (`role`, `orgId`) 자동 동기화 |
| **응답 형식** | (반환값 없음) |
| **권한 요구사항** | (트리거 — 권한 검사 없음) |
| **비고** | 변경 전후 `role`, `orgId`가 동일하면 불필요한 업데이트 스킵. 문서 삭제 시 Claims 초기화. Auth 계정 없는 UID는 안전하게 스킵 |

---

### 2.2 `trackFirstEmployee`

| 항목 | 내용 |
|------|------|
| **타입** | `onDocumentCreated` |
| **트리거 조건** | `users/{uid}` 문서 생성 시 |
| **설명** | 기관의 첫 직원 등록 시점 자동 기록 — `firstEmployeeRegisteredAt` 및 `timeToFirstEmployeeDays` 산출 |
| **응답 형식** | (반환값 없음) |
| **권한 요구사항** | (트리거 — 권한 검사 없음) |
| **비고** | `superAdmin` 역할은 스킵. 이미 첫 직원이 기록된 기관은 스킵. 승인일(approvedAt) 기준 소요일 계산 |

---

### 2.3 `anonymizeDeletedAuthUsers` (옛 `onUserDelete`)

| 항목 | 내용 |
|------|------|
| **타입** | `onSchedule` (v2) — 매일 03:30 KST |
| **트리거 조건** | 예약 실행. users 문서 중 Firebase Auth 계정이 없는 것을 찾는다 |
| **설명** | 계정이 지워진 사용자의 Firestore 문서를 익명화 처리 (개인정보 삭제) |
| **응답 형식** | (반환값 없음) |
| **권한 요구사항** | (스케줄러 — 권한 검사 없음) |
| **비고** | 이름, 이메일, 전화번호를 마스킹하고 `status: 'disabled'`, `role`·`organizationId: null`, `deletedAt` 기록. 2026-12-08 Node 24 전환 때 1세대 Auth 트리거 `onUserDelete`(nodejs24 미지원)를 대체했다 — 익명화가 최대 하루 늦어진다. 기관 영구 삭제는 users 문서를 직접 지우므로 이 함수와 무관하고, 실제 대상은 Firebase 콘솔에서 직접 지운 계정이다. 한 번에 50건을 넘으면 이상 상황으로 보고 아무것도 바꾸지 않는다(ERROR 알림) |

---

### 2.4 `notifyRoleChange`

| 항목 | 내용 |
|------|------|
| **타입** | `onDocumentWritten` (v2) |
| **트리거 조건** | `users/{uid}` 문서 변경 시 |
| **설명** | superAdmin 권한 부여 시 디스코드 보안 알림 발송 |
| **응답 형식** | (반환값 없음) |
| **권한 요구사항** | (트리거 — 권한 검사 없음) |
| **비고** | 기존 역할이 `superAdmin`이 아닌 사용자가 `superAdmin`으로 변경될 때만 알림 발송. 디스코드 웹훅으로 치명적 권한 변경 경고 전송 |

---

## 3. Scheduler

### 3.1 `syncHolidaysScheduled`

| 항목 | 내용 |
|------|------|
| **타입** | `onSchedule` |
| **스케줄** | `0 6 * * 1` — 매주 월요일 오전 6시 (KST) |
| **설명** | 공공데이터 포털 공휴일 정보를 가져와 Firestore `system/holidays` 문서에 캐싱 (현재 연도 + 내년) |
| **응답 형식** | (반환값 없음) |
| **권한 요구사항** | (스케줄러 — 권한 검사 없음) |
| **비고** | `retryCount: 3`, `timeout: 60s`. params: `HOLIDAY_API_KEY`. 임시공휴일 대응을 위해 매주 갱신 |

---

### 3.2 `backupFirestore`

| 항목 | 내용 |
|------|------|
| **타입** | `onSchedule` |
| **스케줄** | `0 18 * * 0` (UTC) = 매주 일요일 새벽 3시 (KST) |
| **설명** | Firestore 전체 컬렉션 자동 백업 — Cloud Storage에 날짜별 저장 |
| **응답 형식** | (반환값 없음) |
| **권한 요구사항** | (스케줄러 — 권한 검사 없음) |
| **비고** | `retryCount: 1`. `@google-cloud/firestore` FirestoreAdminClient 사용. 백업 경로: `gs://{FIREBASE_CONFIG.storageBucket}/backups/firestore/{yyyy-mm-dd}` (기본 버킷은 `.firebasestorage.app`). 실패 시 예외를 던진다 — [ADR-0008](decisions/0008-dashboard-batch-read-cost.md) |

---

### 3.3 `autoPurgeOrgs`

| 항목 | 내용 |
|------|------|
| **타입** | `onSchedule` |
| **스케줄** | `0 19 * * 0` (UTC) = 매주 일요일 새벽 4시 (KST) |
| **설명** | 삭제·탈퇴 후 30일 경과한 기관을 영구 삭제 — 업무 데이터 전부(하위 컬렉션 포함)·사용자 문서·로그인 계정·Storage 파일. 결제 기록(orders·payments)만 보존 |
| **응답 형식** | (반환값 없음) |
| **권한 요구사항** | (스케줄러 — 권한 검사 없음) |
| **비고** | `status ∈ {deleted, withdrawn}` + `deletedAt ≤ 30일 전`인 기관 대상. 삭제 본체는 `utils/purgeOrganization.ts`(`purgeOrganization` 콜러블과 공유). 기관 문서를 마지막에 지워 실패 시 다음 실행이 이어서 지우며, 실패는 ERROR 로그로 알린다 |

### 3.3.1 `purgeOrganization`

| 항목 | 내용 |
|------|------|
| **타입** | `onCall` (enforceAppCheck, 540초, 512MiB) |
| **설명** | superAdmin 이 삭제·탈퇴 상태 기관을 즉시 영구 삭제 — `autoPurgeOrgs` 와 같은 범위 |
| **요청** | `{ orgId: string }` |
| **응답 형식** | `{ success: true, orgId, deletedDocs, deletedAuthUsers, keptSuperAdmins }` |
| **권한 요구사항** | 호출자 users 문서의 `role === "superAdmin"`, 대상 기관 `status ∈ {deleted, withdrawn}` |

---

### 3.4 `cleanupCertificateImages`

| 항목 | 내용 |
|------|------|
| **타입** | `onSchedule` |
| **스케줄** | `0 19 * * *` (UTC) = 매일 새벽 4시 (KST) |
| **설명** | 승인 후 30일 경과한 기관의 고유번호증 사본을 Storage에서 삭제하고 Firestore URL 필드 초기화 |
| **응답 형식** | (반환값 없음) |
| **권한 요구사항** | (스케줄러 — 권한 검사 없음) |
| **비고** | `retryCount: 1`. jpg/pdf 확장자 모두 삭제 시도. 개인정보 보호 목적 (증빙서류 자동 파기) |

---

### 3.4.1 `cleanupOrphanFeedbackImages`

| 항목 | 내용 |
|------|------|
| **타입** | `onSchedule` |
| **스케줄** | `30 4 * * *` (Asia/Seoul) = 매일 새벽 4시 30분 (KST) |
| **설명** | 어떤 의견(`feedbacks`) 문서도 가리키지 않는 첨부 사진(`feedbacks/{uid}/…`)을 Storage 에서 삭제 |
| **응답 형식** | (반환값 없음) |
| **권한 요구사항** | (스케줄러 — 권한 검사 없음) |
| **비고** | `retryCount: 0`. 만든 지 24시간이 지난 파일만 본다(올리는 중인 사진 보호). storage.rules 가 업로드 개수를 셀 수 없어 생긴 저장 공간 남용을 회수한다(2026-12-13 보안 점검) |

---

### 3.5 `sendInactiveOrgAlimtalkScheduled`

| 항목 | 내용 |
|------|------|
| **타입** | `onSchedule` |
| **스케줄** | `0 14 * * 1-5` — 매주 월~금 오후 2시 (KST) |
| **설명** | 지난주 가입한 미활성 기관(멤버 없음)에 리마인더 알림톡 자동 발송 |
| **응답 형식** | (반환값 없음) |
| **권한 요구사항** | (스케줄러 — 권한 검사 없음) |
| **비고** | `retryCount: 0`, secrets: `ALIMTALK_PROXY_TOKEN`. 공휴일 자동 스킵 (`system/holidays` 참조). 주 1회만 발송 (이번 주 발송 이력 확인). 결과를 `system/alimtalkLogs/inactiveOrg/{주간키}` 문서에 기록. 디스코드 결과 알림 발송 |

---

### 3.6 `computeDashboardStats`

| 항목 | 내용 |
|------|------|
| **타입** | `onSchedule` |
| **스케줄** | `every 1 hours` — 매 1시간마다 |
| **설명** | 대시보드 통계 배치 계산 — `computeAllDashboardStats()` 로직 위임 |
| **응답 형식** | (반환값 없음) |
| **권한 요구사항** | (스케줄러 — 권한 검사 없음) |
| **비고** | `retryCount: 1`, `memory: 512MiB`, `timeout: 300s`. 실제 로직은 `caching/computeDashboardStats.ts`에 구현 |

---

## 4. Utils (알림 및 공통 헬퍼)

### 4.1 `sendAdminNotice`

| 항목 | 내용 |
|------|------|
| **타입** | `onCall` |
| **설명** | 기관 소속 사용자가 전체 소속원에게 공지사항 전송 (FCM 푸시 + 앱 내 알림) |
| **필수 파라미터** | `orgId` (string), `title` (string), `message` (string) |
| **응답 형식** | `{ success: true }` |
| **권한 요구사항** | `superAdmin`, `admin`, 또는 `employee` (기관 소속 사용자, 자기 기관에만 전송 가능) |
| **비고** | `enforceAppCheck: true`. Rate Limit: 사용자당 시간당 20회 |

---

### 4.2 `sendApprovalEmail`

| 항목 | 내용 |
|------|------|
| **타입** | `onCall` |
| **설명** | 기관 승인 시 신청자에게 초대 코드가 포함된 승인 이메일 발송 (Gmail SMTP) |
| **필수 파라미터** | `recipientEmail` (string), `orgName` (string), `inviteCode` (string). 선택: `applicantName` (string) |
| **응답 형식** | `{ success: true }` |
| **권한 요구사항** | `superAdmin` 전용 |
| **비고** | secrets: `GMAIL_APP_PASSWORD`. Rate Limit 적용. HTML 이메일 템플릿 포함 |

---

### 4.3 `sendManualApprovalAlimtalk`

| 항목 | 내용 |
|------|------|
| **타입** | `onCall` |
| **설명** | 수동 승인 시 신청자에게 알림톡 발송, 실패 시 이메일 폴백 |
| **필수 파라미터** | `orgId` (string) |
| **응답 형식** | `{ success: boolean, message: string, fallbackUsed?: "email" }` |
| **권한 요구사항** | `superAdmin` 전용 |
| **비고** | secrets: `ALIMTALK_PROXY_TOKEN`, `GMAIL_APP_PASSWORD`. 알림톡 실패 시 신청자 이메일로 폴백 발송. Sentry 경고 로깅 포함 |

---

### 4.3-1 `sendRejectionAlimtalk`

| 항목 | 내용 |
|------|------|
| **타입** | `onCall` |
| **설명** | 기관 신청 반려 시 신청자에게 반려 안내 알림톡 발송 (템플릿 `UJ_8528`) |
| **필수 파라미터** | `orgId` (string) |
| **응답 형식** | `{ success: boolean, message: string }` |
| **권한 요구사항** | `superAdmin` 전용 |
| **비고** | secrets: `ALIMTALK_PROXY_TOKEN`. 발송 문구는 클라이언트 입력이 아니라 문서의 `rejectionReasonCode`/`rejectionReasonDetail` 로 **서버가 조립**한다 — 호출 전에 `status:"rejected"` + 사유 쓰기가 끝나 있어야 하고, `status` 가 `rejected` 가 아니면 발송을 거부한다. 이메일 폴백 없음. 실패는 예외가 아니라 `{ success: false }` (거절을 되돌리지 않음) + Sentry 경고 |

---

### 4.4 `notifyNewApplication`

| 항목 | 내용 |
|------|------|
| **타입** | `onDocumentWritten` (Firestore 트리거) |
| **트리거 조건** | `organizations/{orgId}` 문서 생성/수정 시 |
| **설명** | 기관 상태 변경에 따른 알림 — 신규 신청(pending), 보류/거절(rejected), 승인(approved) |
| **응답 형식** | (반환값 없음) |
| **권한 요구사항** | (트리거 — 권한 검사 없음) |
| **비고** | secrets: `GMAIL_APP_PASSWORD`. 신규 신청 시: 슈퍼관리자에게 이메일 + 디스코드 알림. 거절/승인 시: 디스코드 알림만 발송. 수신 이메일은 환경변수 `NEW_ORG_ALERT_EMAIL`로 설정 |

---

### 4.5 `sendFeedbackReply`

| 항목 | 내용 |
|------|------|
| **타입** | `onCall` |
| **설명** | 슈퍼관리자가 피드백에 답변 발송 — Firestore 저장 후, 로그인 사용자 건의는 FCM 푸시 + 앱 내 알림, 비로그인 문의(`authorUid = "public-inquiry"`)는 문의 때 받은 `userEmail` 로 답변 메일(Gmail SMTP, `utils/sendInquiryReplyEmail.ts`) |
| **필수 파라미터** | `feedbackId` (string), `replyText` (string) |
| **응답 형식** | `{ success: true, channel: "email" \| "app" \| "none", emailSent?: boolean }` — 화면이 결과 토스트를 고른다(`src/lib/feedbackReplyResult.ts`) |
| **권한 요구사항** | `superAdmin` 전용 |
| **비고** | `timeout: 30s`, `enforceAppCheck: true`, secrets: `GMAIL_APP_PASSWORD`. 이미 답변 완료(resolved)된 의견은 중복 발송 차단. 답변 메일이 실패해도 답변 저장은 유지하고 Discord 로 알리며 `emailSent: false` 를 돌려준다 |

---

## 5. Caching

### 5.1 `refreshDashboardStats`

| 항목 | 내용 |
|------|------|
| **타입** | `onCall` |
| **설명** | 대시보드 통계 수동 즉시 갱신 — 배포 직후 초기 시딩 또는 대량 작업 후 즉시 반영 |
| **필수 파라미터** | (없음) |
| **응답 형식** | `{ success: true }` |
| **권한 요구사항** | `superAdmin` 전용 |
| **비고** | `timeout: 300s`, `memory: 512MiB`. 실제 로직은 `computeAllDashboardStats()` 호출 |

---

## 부록: Secrets 요약

| Secret 이름 | 사용 함수 |
|-------------|----------|
| `ANTHROPIC_API_KEY` | `ocrDocument`, `askAI`, `generateFeedbackDraft`, `regenerateFeedbackDraft`, `submitOrgApplication`, `autoApproveOrgApplication` — 기본 AI(Claude). `utils/aiText.ts` |
| `GEMINI_API_KEY` | 위와 같은 함수 — Claude 실패 시 예비 AI(Gemini) |
| `TOSS_SECRET_KEY` | `confirmPayment` |
| `ALIMTALK_PROXY_TOKEN` | `sendBulkReminder`, `sendManualApprovalAlimtalk`, `sendRejectionAlimtalk`, `sendInactiveOrgAlimtalkScheduled`, `autoApproveOrgApplication` |
| `GMAIL_APP_PASSWORD` | `sendApprovalEmail`, `sendManualApprovalAlimtalk`, `notifyNewApplication`, `sendFeedbackReply` |
| `HOLIDAY_API_KEY` (params) | `holidayProxy`, `syncHolidaysScheduled` |

## 부록: 권한 요구사항 요약

| 권한 | 함수 |
|------|------|
| **인증 불요** (공개) | `submitOrgApplication`, `submitPublicFeedback` |
| **인증 필수** (로그인만) | `ocrDocument`, `holidayProxy`, `joinOrganization`, `askAI`, `confirmPayment` |
| **admin / superAdmin** | `disableUser`, `createOrder` |
| **superAdmin 전용** | `restoreUser`, `regenerateFeedbackDraft`, `sendBulkReminder`, `sendApprovalEmail`, `sendManualApprovalAlimtalk`, `sendRejectionAlimtalk`, `sendFeedbackReply`, `refreshDashboardStats` |
| **기관 소속 사용자** | `sendAdminNotice` |
| **트리거 (권한 없음)** | `setCustomClaims`, `trackFirstEmployee`, `notifyRoleChange`, `generateFeedbackDraft`, `notifyNewApplication` |
| **스케줄러 (권한 없음)** | `syncHolidaysScheduled`, `backupFirestore`, `autoPurgeOrgs`, `anonymizeDeletedAuthUsers`, `cleanupCertificateImages`, `cleanupOrphanFeedbackImages`, `sendInactiveOrgAlimtalkScheduled`, `computeDashboardStats` |
