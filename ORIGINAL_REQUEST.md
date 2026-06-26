# Original User Request

## Initial Request — 2026-06-08T02:21:16Z

장애인활동지원앱(Disability Weekly Activity Record Management) 프로그램의 데이터 모델 일원화, UI 진입점 정합성 개선, 글로벌 상태관리 최적화 및 정적 코드 클린업을 포함한 리팩토링/최적화 작업

Working directory: d:/apps/Disability_Weekly_Activity_Record_Management
Integrity mode: development

## Requirements

### R1. activityPlans 데이터 모델 일원화 및 조회 폴백 제거 (3·4단계)
- **3단계 마이그레이션**: `scripts/migrate-activity-plans-execute.ts` 스크립트를 실행하여 데이터베이스에 남아있는 기존 반 공통 계획(beneficiaryId 없음, group 있음) 데이터를 해당 계획틀의 이용자별 계획 문서로 안전하게 펼쳐(fan-out) 저장하고 기존 반 공통 문서를 제거합니다. (단, 매칭 멤버가 없는 고아 문서는 영향 분석에 맞춰 보존)
- **4단계 폴백 로직 제거**: 데이터 마이그레이션이 보장된 후, 아래 파일들에서 불필요해진 `!beneficiaryId` 폴백 조회 분기 및 `__legacy__` 템플릿 처리 로직을 완전히 걷어내고 이용자별 일정 데이터만을 신뢰하여 동작하도록 코드를 단순화합니다.
  - src/components/employee/TodayDashboard/BeneficiaryList.tsx
  - src/components/admin/ActivityPlan/ActivityPlanCalendar.tsx
  - src/hooks/useActivityPlanManager.ts

### R2. 바우처 검증 메뉴 진입점 라벨 정합성 개선
- src/components/admin/ActivityRecordModal.tsx 파일의 "바우처 결제 메뉴로 이동" 버튼 라벨이 실제 라우팅 목적지인 "바우처 대조 검수(삭제 예정)"(/admin/voucher-verification) 화면과 일치하도록 정비합니다. (예: 라벨을 "바우처 대조 검수 메뉴로 이동" 또는 이와 유사하게 직관적으로 일치화)

### R3. Zustand 글로벌 상태 구독 최적화 검토
- Zustand 스토어(src/store/ 하위 스토어 등)를 호출하는 컴포넌트들을 조사하여, 스토어 전체를 구독하여 불필요한 리렌더링을 유발하는 대신 필요한 상태만을 셀렉터 형태(예: `useThemeStore(state => state.theme)`)로 개별 구독하고 있는지 확인 및 최적화합니다.

### R4. 정적 코드 클린업 및 검증 파이프라인 통과
- 프로젝트 전반의 미사용 코드, 타입 경고 등을 정리하고 린트 및 빌드를 완벽하게 통과하도록 보장합니다.

## Acceptance Criteria

### 1. 데이터 모델 및 폴백 제거
- `scripts/migrate-activity-plans-execute.ts` 실행을 통해 정상적으로 fan-out 마이그레이션이 완료되고 백업 JSON이 생성되어야 함.
- `BeneficiaryList.tsx`, `ActivityPlanCalendar.tsx`, `useActivityPlanManager.ts` 소스코드 내에서 `!beneficiaryId`, `!p.beneficiaryId` 등 반 공통 일정으로 폴백하여 조회하는 로직이 완전히 삭제되어야 함.

### 2. UI 정합성 및 상태 관리
- `ActivityRecordModal.tsx` 내 "바우처 결제 메뉴로 이동" 라벨이 목적지 화면을 설명하는 "바우처 대조 검수"에 맞춰 직관적으로 변경되어야 함.
- Zustand 스토어 구독부에서 셀렉터 형태를 올바르게 준수하고 있어야 함.

### 3. 빌드 및 테스트 품질
- `npm run lint` 실행 시 경고(warnings) 및 에러(errors)가 0건이어야 함.
- `npm run type-check` (`npx tsc --noEmit`) 실행 시 타입 오류가 발생하지 않아야 함.
- `npm run build` 빌드 시 번들 크기 경고나 오류 없이 성공적으로 완료되어야 함.
- `npm run test` 실행 시 모든 단위 테스트가 에러 없이 100% 통과해야 함.

## Follow-up — 2026-06-12T01:40:42Z

이 프로젝트의 전반적인 코드 품질 향상과 성능 최적화를 위해 대규모 리팩토링을 진행합니다.

Working directory: d:\apps\Disability_Weekly_Activity_Record_Management
Integrity mode: development

### Requirements

#### R1. 성능 최적화
렌더링 최적화: React.memo, useMemo, useCallback 등이 누락되어 불필요한 렌더링이 발생하는 컴포넌트를 식별하고 개선합니다.
쿼리 최적화: Firestore reads 비용을 줄이기 위한 쿼리 호출 방식을 개선합니다 (예: 데이터 캐싱, 불필요한 리스너 제거).

#### R2. 코드 품질 및 클린 코드
중복 코드 제거: 여러 컴포넌트나 훅에서 중복으로 사용되는 로직을 찾아 공통 유틸리티(src/lib)나 커스텀 훅(src/hooks)으로 분리합니다.
타입 안정성: 'any' 타입 사용을 제거하고, Zod 스키마와 TypeScript 인터페이스를 동기화하여 엄격한 타입을 적용합니다.
컨벤션 통일: 프로젝트 룰(.agent/rules/coding-conventions.md 등)에 어긋나는 코드를 교정합니다 (예: 클래스 컴포넌트를 함수형으로, 직접 fetch 대신 API 래퍼 사용).

#### R3. UI/UX 및 디자인 개선
다크 모드: 기존 컴포넌트 중 다크 모드(dark: 클래스) 처리가 누락된 부분을 일괄 보완합니다.
접근성 및 반응형: 터치 타겟(최소 48px) 미달 요소를 수정하고 모바일 우선 뷰어를 점검합니다.

#### R4. 구현 계획서 작성
작업을 시작하기 전에 어떤 파일들을 먼저 수정할 것인지 '구현 계획서(implementation_plan.md)'를 작성해서 사용자에게 리뷰를 요청합니다. 승인 후에만 실제 코드 수정을 진행합니다.

### Acceptance Criteria

#### 빌드 및 안정성 검증
- [ ] `npm run lint` 결과 0 errors 확인
- [ ] `npx tsc --noEmit` 타입 에러 없이 통과
- [ ] `npm run build` 오류 없이 성공

#### 요구사항 충족
- [ ] 불필요한 렌더링 방지 처리 및 쿼리 최적화 내용이 PR이나 워크스루에 명시됨
- [ ] 수정된 파일들 내에서 명시적인 'any' 타입이 제거되거나 구체적인 타입으로 대체됨
- [ ] 수정된 UI 요소에 대해 다크 모드(dark:) 클래스와 모바일 터치 타겟(48px)이 적용됨

## Follow-up — 2026-06-21T14:47:28+09:00

장애인활동지원앱 프로젝트의 소스 코드(React, Vite, Capacitor, Firebase Functions, Security Rules 등)를 전반적으로 분석하고, 항목별로 점수를 매겨 개선이 필요한 세부 내용을 정리한 종합 평가 보고서를 작성합니다. 특히 **Firebase 보안 규칙(Security Rules) 및 API 권한 검증 수준**을 최우선으로 검증해야 합니다.

Working directory: d:/apps/Disability_Weekly_Activity_Record_Management
Integrity mode: development

### Requirements

#### R1. 종합 평가 보고서 작성 (`EVALUATION_REPORT.md`)
- 프로젝트의 전체 아키텍처 및 폴더 구조, 프론트엔드 코드 품질, Capacitor/PWA 설정 등을 골고루 분석하되, **Firebase 보안 규칙(Firestore/Storage Rules)과 Cloud Functions 권한 검증 수준**을 가장 비중 있게 평가해야 합니다.
- 각 평가 항목에 대한 정량적 점수(예: 항목당 25점 만점, 총 100점)를 부여하고 구체적인 산정 근거를 설명해야 합니다.
- 분석 결과는 가독성이 좋은 Markdown 보고서 `EVALUATION_REPORT.md` 파일로 프로젝트 루트 폴더에 작성합니다.

#### R2. 빌드 적합성 검증
- 에이전트 팀은 해당 작업 공간에서 `npm run build`를 실행하여 실제로 빌드 시 빌드 경고나 컴파일 에러가 발생하지 않는지 검증하고, 그 결과를 보고서에 기술해야 합니다.

#### R3. 항목별 개선이 필요한 세부 사항 및 실행 가능한 제안
- 평가 점수가 감점된 항목들에 대해 구체적인 보완 방안과 코드 수준의 리팩토링/보완안(예시)을 함께 제시해야 합니다.
- 단순 가이드라인 요약이 아닌, 이 프로젝트에 적용 가능한 실제 변경 사항을 구체적으로 기재해야 합니다.

### Acceptance Criteria

#### 평가 보고서 신뢰성 및 가시성
- [ ] 프로젝트 루트 폴더에 `EVALUATION_REPORT.md` 파일이 정상적으로 생성되어야 합니다.
- [ ] 보고서에 **Firebase 보안/인증 및 권한 통제** 항목에 대한 단독 섹션이 포함되고, 해당 섹션의 평점이 25점 만점 기준으로 명시되어야 합니다.
- [ ] `npm run build` 실행 결과(성공 여부, 주요 Warning 목록 등)가 보고서에 명확히 기록되어야 합니다.
- [ ] 개선 제안서에는 보안 강화 코드 또는 컴포넌트 리팩토링에 활용할 수 있는 실제 코드 예시(diff 혹은 코드 블록)가 최소 3개 이상 포함되어야 합니다.

