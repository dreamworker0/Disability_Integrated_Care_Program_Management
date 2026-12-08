# 역할 기반 접근 권한 (RBAC) 검증 원칙

장애인통합돌봄앱은 시스템 관리자부터 일반 기관직원(활동지원사)까지 섞여 있는 멀티테넌트(Multi-tenant) 성격의 앱입니다. 
보안과 UX 혼동을 막기 위해 모든 개발과 에이전트의 작업 시 다음 원칙을 따르세요.

## 핵심 규칙

### 1. 클라이언트(React) 상 노출 분리
- **시스템 관리자 (Role: `superAdmin`)**: 플랫폼 전체 기관 관리, 승인 대시보드 접근 활성화 등 전체 시스템 권한 UI 렌더링.
- **기관 관리자 (Role: `admin`)**: 소속 기관의 당사자 관리, 직원 매칭, 전체 직원 활동 내역 열람 등의 버튼이 렌더링되어야 합니다.
- **기관 직원 (Role: `employee`)**: 관리자 페이지 진입 버튼, 타 기관 정보, 타 직원의 기록 내역, 기관 설정 변경 탭 등은 보이지 않아야(hidden) 합니다. 화면에서는 월별 반 매칭(`classMatchings.staffIds`)으로 배정된 반의 당사자와 그 반의 기록을 다룹니다(같은 반 직원끼리 서로의 기록을 보는 반 공동 담당이 정상 흐름). ⚠️ 이는 **UI 범위일 뿐 보안 경계가 아닙니다** — `firestore.rules` 는 기관 멤버에게 기관 전체 `beneficiaries`/`activityRecords`/`beneficiaryMonthlyActivities` 읽기를 허용합니다. `beneficiaries.assignedStaffUids` 는 운영에서 채워지지 않는 필드라 규칙 근거로 쓸 수 없습니다. 쓰기는 규칙이 막습니다: 일반 직원의 활동기록 생성·대상 변경은 대상 이용자가 같은 기관일 때만 허용됩니다(관리자·메뉴 위임 직원은 일괄 업로드의 규칙 조회 한도 때문에 예외).
- 컴포넌트 레벨에서는 `useAuth` 훅 등에서 권한 상태를 받아 **조건부 렌더링** (`{isAdmin && <AdminButton />}`) 으로 접근을 막습니다.

### 2. 백엔드(Firestore / Functions) 상 권한 검증 필수
- **프론트에서 버튼을 가렸다고 안전한 것이 아닙니다.** 누군가 API나 브라우저 콘솔에서 우회 요청할 수 있으므로, **Firebase Security Rules**와 **Cloud Functions** 내부 로직에서는 요청자의 Role과 `organizationId`를 반드시 재확인해야 합니다.
- Cloud Function 코드 예시 (2nd gen `onCall` — `request.auth` 사용, v1의 `context.auth` 아님):
  ```typescript
  import { onCall, HttpsError } from "firebase-functions/v2/https";

  export const someAdminAction = onCall({ region: "asia-northeast3" }, async (request) => {
      if (!request.auth) throw new HttpsError("unauthenticated", "인증이 필요합니다.");
      if (request.auth.token.role !== "admin" && request.auth.token.role !== "superAdmin") {
          throw new HttpsError("permission-denied", "관리자만 접근할 수 있습니다.");
      }
      // ...
  });
  ```
  (`role`/`orgId` Custom Claims는 `functions/src/triggers/setCustomClaims.ts`가 users 문서와 동기화한다.)

#### 2.1 admin 은 **멤버 0명인 기관의 첫 가입자**에게만 자동 부여된다 (결정, 2026-10-17)

`joinOrganization` 의 admin 자동 선출 조건은 `membersSnap.empty` 다. "이 기관에 `role == 'admin'`
문서가 없으면 admin" 이던 예전 조건은 **직원 → 관리자 권한 상승 경로**였다:

1. 기관의 유일한 admin 이 계정을 탈퇴하면 계정 삭제 익명화(`anonymizeDeletedAuthUsers` — 옛 `onUserDelete`)가 그 문서의 `role`·`organizationId` 를
   `null` 로 비운다 → **멤버는 있는데 admin 은 없는** 상태가 생긴다.
2. 초대코드를 아는 사람이 자기 `users` 문서를 `{ organizationId: null, role: 'employee' }` 로
   바꾼다 (`firestore.rules` 가 '기관 나가기'로 허용하는 경로이고,
   `tests/firestore-rules/users.test.ts` 가 이 동작을 고정한다).
3. 그 코드로 다시 가입하면 admin 문서가 없으므로 **admin 이 됐다.** 전직 직원·코드를 아는
   외부인에게도 똑같이 열려 있었고, admin 은 기관의 모든 이용자 민감정보와 직원 연락처를
   읽고 쓸 수 있다.

**운영 — 관리자 없는 기관은 superAdmin 이 복구한다**: 그래서 admin 이 없어진 기관은 스스로
관리자를 되찾지 못한다 — 의도된 것이다. 그 뒤에 가입한 사람은 모두 `employee` 가 되고,
`superAdmin` 이 해당 직원의 `users` 문서 `role` 을 `admin` 으로 지정해 복구한다(rules 상
superAdmin 은 모든 users 문서를 수정할 수 있고, `setCustomClaims` 트리거가 Claims 를 맞춘다).
그런 가입이 일어나면 `joinOrganization` 이 Cloud Logging `WARNING` + Sentry 경고
(`Join into an org with no admin`)를 남기므로, 기관이 문의하기 전에 발견할 수 있다.

**되돌리지 말 것** → [do-not-reintroduce R16](do-not-reintroduce.md).

#### 2.2 재직 상태는 권한이다 — 기관이 정하고, 본인은 바꾸지 못한다 (2026-10-18)

- **claims 가 재직 상태를 따른다**: `users.status` 가 `disabled`(비활성)·`resigned`(퇴사)면
  `setCustomClaims` 트리거가 빈 claims 를 준다(`functions/src/utils/customClaims.ts`). 예전 관리자
  편집 폼은 `disableUser` 실패를 삼키고 상태만 기록했기 때문에, role·orgId 만 비교하던 시절에는
  '퇴사'로 보이는 직원의 claims 가 남았다. `on_leave`(휴직)는 로그인·조회가 열린 상태라 claims 를
  유지한다(포크 원본 주간활동 앱과 같은 정책).
- **편집 폼은 서버 호출이 성공한 뒤에만 상태를 기록한다** (2026-10-18, `useEmployeeManager`): claims 는
  트리거가 맞추지만 refresh token 폐기와 Auth 계정 disable/enable 은 `disableUser`·`reactivateUser`
  만 한다. 그래서 차단 상태(`disabled`·`resigned`)로 바꿀 때는 `disableUser`, 차단 상태에서 풀 때
  (`active`·`on_leave`)는 `reactivateUser` 를 먼저 부르고, 실패하면 status 를 쓰지 않고 오류 토스트로
  멈춘다. 실패를 삼키면 화면은 '퇴사'인데 refresh token 이 살아 있거나, '재직 중'인데 Auth 계정이
  잠겨 로그인이 막힌 채로 남는다. 예전 실패로 이미 남은 계정은 `npm run diagnose:revoked-accounts`
  (읽기 전용)로 찾는다.
- **본인은 상태 필드를 못 바꾼다**: `firestore.rules` 의 `statusFieldsUnchanged()` 가 본인 경로에서
  `status`·`disabledAt`·`resignedAt`·`onLeaveAt`·`leaveReason` 변경을 막는다. 예외는 기관을 떠나는
  경로(`organizationId: null` + `role: 'employee'`) 하나다 — 차단 화면의 '다른 기관으로 가입'이고,
  소속을 끊는 대가를 치르므로 우회가 되지 않는다.
- **화면 차단**: `AuthGuard` 가 `disabled`·`resigned` 를 `BlockedScreen` 으로 막는다.
- **동료 정보는 관리자만**: `employee` 의 `users` 읽기를 본인으로 좁힌 것과 같은 기준으로,
  같은 정보가 담긴 `organizations/{orgId}/employeeStatusLogs`(이메일·퇴사/휴직 사유)와
  `preRegistered`(이름·이메일) 읽기도 admin·superAdmin 으로 한정한다. 두 컬렉션을 쓰는 화면은
  직원 관리(`alwaysAdminOnly`)뿐이다.

### 3. 방어적 코딩 (Defensive Coding)
- '권한이 없는 유저'가 해당 권한이 필요한 페이지 진입(직접 URL 타격 등) 시 에러 화면에서 무한 루프에 빠지거나 멈추지 않아야 합니다. 라우터 가드는 `src/components/auth/AuthGuard.tsx`가 담당합니다 — `App.tsx`에서 각 라우트를 `<AuthGuard allowedRoles={[...]}>`로 감싸며, 허용되지 않은 역할은 자신의 역할 대시보드(`/super-admin`·`/admin`·`/employee`)로 `<Navigate replace>` 처리됩니다. 비활성 계정·기관 삭제 등 차단 상태는 `BlockedScreen`으로 안내합니다.
- **라우트 진입 가드의 리다이렉트 ≠ 에러 catch의 리다이렉트** — 두 상황을 구분해야 합니다 ([AI_RULES.md](../../AI_RULES.md) Rule 2):
  - **라우트 진입 가드** (AuthGuard 렌더 시점): 권한 없는 URL 진입을 자기 대시보드로 돌려보내는 것은 정상적인 **내비게이션 제어**이며 허용됩니다.
  - **API/Firestore 에러 catch 블록** (`permission-denied`/401/403): 자동 리다이렉트·`signOut()` **금지**. 먼저 `getIdToken(true)`로 토큰 갱신을 시도하고, 실패하면 Toast로 안내한 뒤 사용자의 명시적 액션을 기다립니다. 상세: [handle-firebase-auth-stability 스킬](../skills/handle-firebase-auth-stability/SKILL.md)
