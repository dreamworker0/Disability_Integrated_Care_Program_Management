# 🤝 장애인활동지원앱

사회복지기관·비영리단체를 위한 **장애인 활동 지원 기록 및 계획 관리 웹 애플리케이션 (PWA)**

> **서비스 URL**: [vehicle-drive-log.web.app](https://vehicle-drive-log.web.app) (추후 변경 예정)

---

## 주요 기능

| 기능 | 설명 |
|------|------|
| 📝 활동 일지 전산화 | 활동지원사가 모바일에서 간편하게 활동 기록 작성, 시간 및 내용 관리 |
| 📅 주간/월간 계획 | 달력 UI를 통한 대상자별 활동 계획 수립, 기관 설정 기반 타임슬롯 적용 |
| 📊 통계 & 리포트 | 활동 내역 기반 월간 기록지 자동 생성(A4 인쇄 최적화) 및 기관별 대시보드 통계 |
| 📱 앱처럼 설치 | iPhone/Android 홈 화면에 추가하여 네이티브 앱처럼 사용 (PWA) |
| 🤖 AI 기관 인증 | 고유번호증/사업자등록증 OCR → 자동 승인/거절 (영리 기업 자동 차단) |
| 📴 오프라인 지원 | Firestore 오프라인 캐시, 연결 복구 시 자동 동기화 |
| 🔔 푸시 알림 | 미승인 일지, 공지사항 알림 (FCM) |
| 📱 카카오 알림톡 | 기관 승인·리마인드 알림톡 자동 발송 (알리고 API) |
| 🌙 다크 모드 | 시스템/사용자 설정 기반 다크 모드, 글꼴 크기 3단계 조절 |

---

## 기술 스택

| 영역 | 기술 |
|------|------|
| 프론트엔드 | Vite 7 + React 19 + TypeScript |
| 상태 관리 | Zustand (글로벌 UI 상태) |
| 스타일링 | TailwindCSS v3 (반응형, 다크 모드) |
| 언어 | TypeScript (프론트엔드 + Cloud Functions) |
| 인증 | Firebase Auth (Google 로그인 전용) |
| 데이터베이스 | Cloud Firestore (실시간 구독 + 하이브리드 캐시) |
| 서버리스 | Cloud Functions for Firebase (TypeScript ESM, Node.js 22) |
| 호스팅 | Firebase Hosting |
| 알림톡 | 알리고 API + Cafe24 PHP 프록시 (카카오 알림톡) |

---

## 사용자 역할

| 역할 | 권한 |
|------|------|
| 시스템 관리자 | 기관 신청 승인/거절, 기관·사용자 관리, 서비스 대시보드 |
| 기관관리자 | 당사자·직원 관리, 활동 계획 조회, 일지 승인, 리포트 출력, 설정 |
| 기관직원(활동지원사) | 활동 계획 수립, 활동 일지 작성, 캘린더 조회, 내 기록 관리 |

---

## 시작하기

### 사전 요구사항

- **Node.js 22 LTS** (필수)
- Firebase CLI (`npm i -g firebase-tools`)
- `fnm use 22`로 Node 버전 전환 권장

### 설치

```bash
npm install
cd functions && npm install && cd ..
```

### 환경변수 설정

루트에 `.env` 파일 생성:

```env
# Firebase
VITE_FIREBASE_API_KEY=...
VITE_FIREBASE_AUTH_DOMAIN=...
VITE_FIREBASE_PROJECT_ID=...
VITE_FIREBASE_STORAGE_BUCKET=...
VITE_FIREBASE_MESSAGING_SENDER_ID=...
VITE_FIREBASE_APP_ID=...

# EmailJS (프론트 수동 이메일)
VITE_EMAILJS_SERVICE_ID=...
VITE_EMAILJS_TEMPLATE_ID=...
VITE_EMAILJS_PUBLIC_KEY=...

# 공휴일 API
VITE_HOLIDAY_API_KEY=...

# Sentry
VITE_SENTRY_DSN=...

# FCM
VITE_FIREBASE_VAPID_KEY=...
```

`functions/.env` 파일:

```env
EMAILJS_SERVICE_ID=...
EMAILJS_TEMPLATE_ID=...
EMAILJS_PUBLIC_KEY=...
EMAILJS_PRIVATE_KEY=...
HOLIDAY_API_KEY=...
ALIMTALK_PROXY_URL=...
ALIMTALK_PROXY_TOKEN=...
```

---

## npm 스크립트

| 명령어 | 설명 |
|--------|------|
| `npm run dev` | 개발 서버 실행 (Vite, localhost:5173) |
| `npm run build` | 프로덕션 빌드 |
| `npm run lint` | ESLint 실행 |
| `npm test` | 단위 테스트 (Vitest) |
| `npm run test:e2e` | E2E 테스트 (Playwright) |

---

## 배포

```bash
# 전체 배포 (프론트 + Functions + Rules)
fnm use 22
npm run build
firebase deploy

# Cloud Functions만 배포
firebase deploy --only functions

# 보안 규칙만 배포
firebase deploy --only firestore:rules,storage
```

---

## 프로젝트 구조

```
Disability_Weekly_Activity_Record_Management/
├── public/
│   ├── firebase-messaging-sw.js      FCM Service Worker
│   └── manifest.json                 PWA 매니페스트
├── src/
│   ├── components/
│   │   ├── auth/                     인증 로직
│   │   ├── superAdmin/               시스템 관리자 화면
│   │   ├── admin/                    기관관리자 화면 (대시보드, 당사자, 계획, 기록)
│   │   ├── employee/                 활동지원사 화면 (모바일 캘린더, 일지 등록)
│   │   └── common/                   공통 UI 컴포넌트
│   ├── store/                        Zustand 전역 상태
│   ├── hooks/                        커스텀 훅 (비즈니스 로직 분리)
│   ├── lib/                          유틸리티 (Firestore 등)
│   └── __tests__/                    단위 테스트 (Vitest)
├── functions/                        Cloud Functions (TypeScript ESM)
├── e2e/                              E2E 테스트 (Playwright)
└── .github/workflows/                CI/CD 파이프라인
```

---

## Cloud Functions

### 핵심 함수 목록

| 함수명 | 용도 |
|--------|------|
| `sendAdminNotice` | 관리자 공지 FCM 전송 |
| `sendApprovalEmail` | 기관 승인 이메일 발송 (서버사이드) |
| `sendManualApprovalAlimtalk` | 수동 승인 시 알림톡 발송 |
| `disableUser` | 사용자 비활성화 (Firebase Auth + Firestore) |
| `restoreUser` | 비활성화된 사용자 복원 |
| `joinOrganization` | 초대 코드로 기관 가입 (서버사이드 권한 처리) |
| `backupFirestore` | (스케줄) 매일 03:00 Firestore 백업 |
| `autoPurgeOrgs` | (스케줄) 매일 04:00 soft delete 30일 경과 기관 영구 삭제 |

---

## 라이선스

비공개 프로젝트

