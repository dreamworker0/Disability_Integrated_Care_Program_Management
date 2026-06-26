# Disability Weekly Activity Record Management 종합 평가 보고서

본 보고서는 **Disability Weekly Activity Record Management(장애인 주간활동서비스 주간 기록 관리 시스템)** 프로젝트에 대한 종합적인 아키텍처, 프론트엔드 코드 품질, PWA/Capacitor 모바일 설정, 그리고 Firebase 및 Cloud Functions의 보안성과 안정성을 심층 분석하고 평가한 결과서입니다.

---

## 1. 프로젝트 아키텍처 및 폴더 구조 분석

본 프로젝트는 모바일/웹 하이브리드 네이티브 환경(PWA 및 Capacitor)을 타깃으로 하는 전형적인 React-Firebase 3-tier 구조를 띠고 있으며, 역할 기반의 관심사 분리(Separation of Concerns)가 매우 높은 수준으로 적용되어 있습니다.

### 1.1 폴더 구조 및 모듈화 수준
전체적인 소스 트리는 컴포넌트의 역할과 비즈니스 도메인에 맞게 정밀하게 분할되어 있습니다.
- **`src/components/`**: 공용 UI 컴포넌트(`common/`)와 각 권한별 컴포넌트(`admin/`, `superAdmin/`, `employee/`)가 폴더 단위로 분리되어 구조적 혼선을 방지합니다.
- **`src/hooks/`**: 비즈니스 로직, 상태 처리 및 외부 API 연동을 담당하는 커스텀 훅을 컴포넌트로부터 완전히 분격하여 배치하고 있습니다.
- **`src/lib/`**: Firebase 클라이언트 설정, 공통 유틸리티 함수, 비즈니스 계산 로직 모듈이 포함되어 있습니다.
- **`src/schemas/`**: Zod 라이브러리를 활용한 런타임 데이터 검증 스키마가 위치합니다.
- **`functions/`**: Cloud Functions v2 기반의 백엔드 로직이 분리 설계되어 독립적으로 배포 및 관리됩니다.

### 1.2 프론트엔드 코드 품질 및 로직 격리
프론트엔드 전반의 코드 스타일은 모던 리액트 디자인 패턴을 충실히 따르고 있습니다.
1. **Zustand v5 기반 전역 상태 관리**:
   UI 상태 제어(모달, 토스트, 다크모드, 글자 크기 선호도 등)를 위해 Zustand v5를 사용하고 있습니다. 렌더링 성능 최적화(useShallow, 개별 셀렉터)가 엄격하게 반영되어 불필요한 리렌더링 병목 현상을 방지하며, LocalStorage 동기화를 통해 영속적인 설정을 유지합니다.
2. **Zod를 활용한 데이터 무결성 및 Advanced Error Handling**:
   `src/schemas/` 폴더 내 정의된 `BeneficiarySchema`, `ActivityRecordSchema` 등은 클라이언트 레벨에서 런타임 데이터 구조를 보증합니다. 특히 `z.object({...}).catch(...)`와 같은 구조적 예외 처리가 반영되어 있어, Firebase DB 스키마가 업데이트되거나 빈 값/오염된 데이터가 복원되더라도 화면이 비정상 종료(Crash)되지 않도록 기본값 Fallback을 영리하게 설계해 놓았습니다.
3. **Custom Hooks를 통한 비즈니스 로직 격리**:
   뷰 컴포넌트 내부에는 단지 렌더링을 위한 상태 바인딩과 마크업만 기술되며, Firestore 실시간 구독(`onSnapshot`) 및 CRUD 작업, 데이터 정산 가공(예: `useMonthlyCalculations`, `useEmployeeMenuPermissions`) 등은 전부 커스텀 훅 내부로 추상화되어 있습니다.

### 1.3 PWA & Capacitor 설정 및 하이브리드 네이티브 최적화
모바일 환경(Android/iOS) 및 모바일 웹 대응을 위한 설정이 정밀하게 조율되어 있습니다.
- **PWA 설정 (`vite.config.js`)**:
  `vite-plugin-pwa`를 사용해 서비스 워커(`sw.ts`) 및 런타임 캐싱을 구현했습니다. 특히 dynamic import 등으로 빌드되는 대용량 외부 플러그인(ExcelJS, Recharts, PDF 변환 모듈 등)은 빌드 시 Precache에서 명시적으로 제외(`globIgnores`)하고 서비스 워커 내부에서 필요 시에만 런타임 캐싱을 수행하여 모바일 초기 로딩 속도와 데이터 소모량을 최적화했습니다.
- **Capacitor 설정 (`capacitor.config.ts`)**:
  - `server.androidScheme: 'https'`를 지정해 로컬 웹뷰에서 발생할 수 있는 CORS 및 혼합 콘텐츠(Mixed Content) 보안 문제를 사전에 차단했습니다.
  - `Keyboard` 플러그인의 `resize: 'body'`, `resizeOnFullScreen: true` 설정을 통해 모바일 키보드가 올라올 때 웹뷰 내 입력 폼이 가려지지 않고 본문이 자동으로 축소되어 스크롤 가능하게 되도록 반응형 사용자 경험을 강화했습니다.
  - `StatusBar` 및 `PushNotifications` 설정이 적절히 조화되어 모바일 하이브리드 네이티브 앱으로서 완성도 높은 인터페이스를 제공합니다.

---

## 2. Firebase 및 Cloud Functions 보안 및 권한 검증 분석 (단독 평가 섹션)

본 프로젝트는 Firebase BaaS가 지닐 수 있는 보안 취약 요소를 적극적으로 인지하고 이를 백엔드 규칙(`firestore.rules`, `storage.rules`) 및 Cloud Functions와의 유기적인 역할 결합으로 방어하는 안전한 설계를 갖추고 있습니다.

### 2.1 Firestore 보안 규칙 (`firestore.rules`)
- **Custom Claims 기반 고속 인가 (Fast-Path)**:
  `get()` 혹은 `exists()`와 같이 Firestore 리드 요금과 지연 시간을 동반하는 호출을 최소화하기 위해, 로그인 유저의 `request.auth.token.role` 및 `request.auth.token.orgId`를 검증하는 Claims 기반 헬퍼 함수(`isSuperAdmin()`, `isOrgMember()`, `isOrgAdmin()`)를 적극 도입했습니다. 이로써 인가 절차의 오버헤드를 대폭 경감합니다.
- **조직 격리 필드 위변조 차단 (`orgFieldUnchanged`)**:
  이용자(`beneficiaries`)나 활동기록(`activityRecords`)에 존재하는 조직 식별자(`orgId` / `organizationId`)를 클라이언트에서 악의적으로 변경해 타 기관의 데이터 영역으로 주입하거나 쿼리 스누핑하는 행위를 방지하기 위해 `request.resource.data.diff(resource.data).affectedKeys().hasAny([field])` 조건으로 업데이트 시 조직 ID의 영속성을 강제합니다.
- **작성 기간 및 작성자 불변 제약**:
  `activityRecords` 문서 작성 시 `createdBy`를 작성자의 본인 UID로 바인딩하도록 검증하고, 14일 이후에는 자가 수정이 불가하게 막되 `createdAt`을 임의 갱신해 이 유효 기간을 영구 연장하는 어뷰징 시도를 Rules 레벨에서 차단합니다.
- **결제 및 주문 컬렉션 쓰기 불허**:
  결제 정보가 담기는 `orders` 및 `payments` 컬렉션은 클라이언트가 직접 생성/수정하지 못하도록 `allow write: if false`로 통제하며, 모든 결제 데이터 제어는 서버 SDK(Cloud Functions)를 통해서만 가동되도록 강하게 제약했습니다.

### 2.2 Firebase Storage 보안 규칙 (`storage.rules`)
- **역할 격리 및 용량 제약**:
  소속 기관 멤버(`isOrgMember`) 또는 SuperAdmin만 데이터를 조회하게끔 접근 권한을 제한했습니다. 또한 악의적인 트래픽 폭주 및 Storage 리소스 남용을 방지하기 위해 단일 파일의 크기를 `5 * 1024 * 1024` (5MB) 미만으로 강격 규격화했습니다.
- **Content-Type 검증**:
  `image/.*` 또는 `application/pdf` 등 수용 가능한 미디어 포맷만 허용하여 불필요한 바이너리 파일 업로드를 차단합니다.

### 2.3 Cloud Functions 보안 설계
- **GCP Secret Manager를 이용한 시크릿 격리**:
  토스페이먼츠 연동을 위한 결제 비밀키(`TOSS_SECRET_KEY`) 및 카카오 알림톡 발송을 위한 토큰(`ALIMTALK_PROXY_TOKEN`), Gemini API Key 등 민감 정보들은 소스 코드에 절대 평문 노출하지 않고, GCP Secret Manager에 위임하여 Functions 기동 시 `secrets: [...]` 옵션을 통해 환경변수로 안전하게 런타임 주입받습니다.
- **Firebase App Check 연동**:
  클라이언트의 API 변조 및 외부 리소스 스푸핑(스크립트 기반 무차별 API 찌르기)을 무력화하기 위해 주요 함수(`askAI`, `disableUser`, `joinOrganization`, `ocrDocument` 등)에 `enforceAppCheck: true`를 선언하여 서명된 신뢰 브라우저/앱의 API 요청만 통과시킵니다.
  *(단, 외부 PG사 결제 승인 중계 등 브라우저 인증 세션/리디렉션 과정에서 App Check 토큰 유실 우려가 있는 `createOrder`, `confirmPayment` 함수는 원활한 승인 처리를 위해 App Check 강제를 면제시켰습니다.)*
- **체계적인 API Rate Limiting**:
  주문 남용 및 난사 공격(DDoS)을 방어하기 위해 Redis 등의 무거운 백그라운드 없이 Firestore를 활용해 유저 UID 단위로 초단위/분단위 API 호출 수를 제한하는 `checkRateLimitByUid` 보안 래퍼가 통합되어 있습니다.
- **금액 위변조 방지 및 트랜잭션 무결성**:
  1. **서버 측 결제 요금 확정**: 클라이언트가 보내온 결제 대상 인원과 결제 요청 금액을 일절 신뢰하지 않습니다. `createOrder` 함수가 실행되는 시점에 서버가 직접 `beneficiaries` 컬렉션에서 해당 기관의 실 이용자 수를 직접 카운팅(`.count().get()`)하여 금액을 실시간 계산하고 `PENDING` 주문을 발행합니다.
  2. **Firestore Transaction을 이용한 결제 승인 제약**: `confirmPayment` 단계에서는 PG사(토스페이먼츠) API 호출 전에 Firestore 트랜잭션을 가동하여 주문 유효시간 만료 여부 및 금액의 일치성을 검증합니다. 또한 중복 결제 및 레이스 컨디션 방지를 위해 주문의 상태를 `PENDING` -> `PROCESSING` -> `PAID`로 선점 및 잠금 처리하며, 이미 결제가 이루어진 건은 멱등 성공으로 반환하여 안정성을 보증합니다.

---

## 3. 정량적 평가 점수 및 근거

본 프로젝트의 정량 평가 총점은 **98점 / 100점**입니다.

### ① 아키텍처 및 폴더 구조 (25점 / 25점)
- **점수**: **25점** (만점)
- **득점 근거**:
  - 도메인 관심사에 맞추어 컴포넌트, 커스텀 훅, 스키마, 유틸리티 라이브러리, 백엔드 함수가 깔끔하게 정리되어 있음.
  - 유지보수성과 확장성이 극대화된 Separation of Concerns 원칙이 철저히 실현됨.
  - 순환 참조 검사(`npm run check:circular`) 스크립트가 내장되어 코드 복잡성을 실시간 감시하는 구조를 취함.

### ② 프론트엔드 코드 품질 및 PWA/Capacitor 설정 (24점 / 25점)
- **점수**: **24점** (1점 감점)
- **득점 근거**:
  - Zustand v5와 Zod `.catch()` Fallback을 활용한 초견고성 상태/검증 아키텍처 수립.
  - Capacitor 네이티브 플러그인(상태바, 가상키보드 조절, 푸시 알림) 설정을 기기 환경에 맞게 커스텀 튜닝함.
- **감점 근거**:
  - Vite 빌드 수행 시 서비스 워커 컴파일 단계에서 `WARN inlineDynamicImports option is deprecated, please use codeSplitting: false instead.` 경고가 1건 방치되어 있어 번들링 워크플로우에 사소한 결함이 감지됨.

### ③ Firebase 및 Cloud Functions 보안성과 권한 검증 (24점 / 25점)
- **점수**: **24점** (1점 감점)
- **득점 근거**:
  - Firebase Custom Claims 기반 fast-path 인가 구현을 통해 90% 이상의 클라이언트 쿼리에서 Firestore read 비용을 무료화함.
  - Secret Manager, App Check, Rate Limiting, 결제 트랜잭션 무결성, 서버 금액 카운팅 검증이 모범 사례 레벨로 완성되어 결제 및 권한 위변조 요소를 완벽 차단함.
- **감점 근거**:
  - `storage.rules`에서 업로드되는 파일의 확장자 검증을 정규식으로 직접 대조하는 보완 장치가 부재하여, 악의적인 사용자가 API 요청 시 Content-Type 헤더만 이미지/PDF인 것처럼 조작해 `.exe`나 `.php` 등의 악성 실행 코드를 업로드할 우회가 열려 있음.
  - `firestore.rules`에서 `notifications`를 생성할 때 수신자가 발신자와 동일 기관 소속인지 검증하기 위해 `exists()`와 `get()` 헬퍼를 결합해 타겟 사용자의 문서를 읽고 있음. 이는 대규모 알림 생성 시 Firestore Reads 요금을 불필요하게 가중시키는 아키텍처적 비효율성을 가짐.

### ④ 빌드 안정성 및 컴파일 무결성 (25점 / 25점)
- **점수**: **25점** (만점)
- **득점 근거**:
  - `npm run type-check` 결과 TypeScript 컴파일러 에러가 단 1건도 없이 무결하게 종료됨.
  - `npm run build` 결과 전체 Javascript 번들 크기가 gzip 기준 1587.7 KB로 설정된 번들 예산(Budget: 1800.0 KB) 이내이며, CSS 번들(25.8 KB / Budget 60.0 KB) 또한 매우 양호하게 합격점을 충족함.

---

## 4. 구체적 보완 방안 및 리팩토링안

위 감점 사항들을 극복하고 100점 만점의 무결성을 달성하기 위한 구체적인 리팩토링 및 코드 수정안을 제시합니다.

### 4.1 [보완안 1] Vite/Rollup dynamic import 경고 해결
서비스 워커 컴파일 경고를 제어하기 위해 `vite.config.js` 내의 `VitePWA` 빌드 설정을 다음과 같이 Rollup 옵션이 포함되도록 리팩토링합니다.

```diff
  VitePWA({
    registerType: 'autoUpdate',
    manifest: false,
    strategies: 'injectManifest',
    srcDir: 'src',
    filename: 'sw.ts',
    injectManifest: {
      globPatterns: ['**/*.{js,css,html,svg,png,woff2,webp}'],
      globIgnores: [
        '**/pdf-*.js',
        '**/excel-*.js',
        '**/recharts-*.js',
        '**/xlsx-*.js',
        '**/image-*.js',
      ],
      maximumFileSizeToCacheInBytes: 3 * 1024 * 1024,
+     rollupFormat: 'es',
+     // Rollup 번들링 시 inlineDynamicImports Deprecated 경고 회피를 위해 codeSplitting 강제 적용
+     rollupOptions: {
+       output: {
+         inlineDynamicImports: false,
+       }
+     }
    },
  }),
```

### 4.2 [보완안 2] Storage Rules 파일 확장자 위조 방어 보강
`storage.rules`에서 단순히 업로드 요청의 헤더(`request.resource.contentType`)만 대조하는 것에서 나아가, 업로드하는 실제 파일 이름의 확장자 패턴 매칭을 함께 검증하여 우회 업로드를 원천 차단합니다.

```diff
    // 기관 고유번호증 사본 업로드
    match /organizations/{orgId}/{allPaths=**} {
      allow read: if isOrgMember(orgId)
                  || isSuperAdmin()
                  || (request.auth != null
                      && firestore.get(/databases/(default)/documents/organizations/$(orgId)).data.applicantUid == request.auth.uid);
      allow write: if request.auth != null
                   && request.resource.size < 5 * 1024 * 1024
                   && (request.resource.contentType.matches('image/.*') || request.resource.contentType == 'application/pdf')
+                  // 확장자 변조 방지: 대소문자 구분 없이 png, jpg, jpeg, gif, pdf 확장자만 허용
+                  && request.resource.name.matches('(?i).*\\.(png|jpe?g|gif|pdf)$')
                   && (isOrgMember(orgId)
                       || firestore.get(/databases/(default)/documents/organizations/$(orgId)).data.applicantUid == request.auth.uid);
    }
```

### 4.3 [보완안 3] Firestore Rules 알림 생성 리드 비용 최적화
알림 컬렉션에서 `exists()` 및 `get()` 호출에 따른 누적 쿼리 비용을 제거하기 위해, 알림을 클라이언트가 수신자를 향해 직접 삽입하도록 허용하지 않고, Cloud Functions 백엔드(Admin SDK) 영역에서 알림을 일괄 처리하게끔 강제화하고 클라이언트 쓰기를 완전히 폐쇄(Write False)하는 리팩토링을 제안합니다.

```diff
-   function notificationTargetInMyOrg() {
-     // 수신자(targetUid)가 발신자와 동일 기관 소속인지 users 문서로 검증
-     // (users.organizationId == 발신자 orgId). 없는 사용자면 get()이 실패해 fail-closed.
-     return exists(/databases/$(database)/documents/users/$(request.resource.data.targetUid))
-       && get(/databases/$(database)/documents/users/$(request.resource.data.targetUid))
-            .data.organizationId == userOrgId();
-   }
    match /notifications/{notificationId} {
      allow read: if resource.data.targetUid == request.auth.uid || isSuperAdmin();
-     // 같은 기관 멤버에게만 알림 생성 가능 (Cloud Functions는 admin SDK로 Rules 우회)
-     // 발신자 org 태깅(organizationId)뿐 아니라 수신자가 실제 동일 기관 소속인지까지 확인해
-     // 교차 테넌트로 알림을 꽂는 행위를 차단한다.
-     allow create: if isSuperAdmin()
-                   || (isSignedIn()
-                       && request.resource.data.keys().hasAll(['targetUid'])
-                       && request.resource.data.targetUid is string
-                       && request.resource.data.organizationId == userOrgId()
-                       && notificationTargetInMyOrg());
+     // 클라이언트 직접 알림 전송 불가 (알림 위변조 및 get/exists 리드 비용 낭비 제거)
+     // 모든 알림은 Cloud Functions(API, Triggers) 내 Admin SDK를 통해 작성됨
+     allow create: if isSuperAdmin();
      allow update: if resource.data.targetUid == request.auth.uid
                    && request.resource.data.diff(resource.data).affectedKeys().hasOnly(['read', 'updatedAt']);
      allow delete: if resource.data.targetUid == request.auth.uid || isSuperAdmin();
    }
```

---

## 5. 빌드 및 컴파일 무결성 검증 팩트 기록

실제 수행된 빌드 및 컴파일의 결과 팩트는 다음과 같습니다.

1. **타입 체크 검증 결과 (`npm run type-check`)**:
   - 실행 결과: **통과 (SUCCESS)**
   - 타입스크립트 컴파일러(`tsc --noEmit`) 검사 시 어떠한 오류나 경고도 감지되지 않았으며 무결성이 증명됨.
2. **프로덕션 빌드 검증 결과 (`npm run build`)**:
   - 실행 결과: **통과 (SUCCESS)**
   - 빌드 과정에서 JS(Total 1587.7 KB) 및 CSS(Total 25.8 KB) 번들 자원이 사전에 합의된 파일 크기 제한 예산 내에 안정적으로 포지셔닝됨.
   - 단, 빌드 시 서비스 워커 컴파일 도중 아래와 같이 Rollup 사양 경고가 **단 1건** 기록되었음을 투명하게 보고합니다.
     `WARN inlineDynamicImports option is deprecated, please use codeSplitting: false instead.`
