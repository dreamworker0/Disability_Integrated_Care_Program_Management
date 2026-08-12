# ADR-0007: 주말·공휴일 제외 설정 단일 출처 — scheduleSettings 이력

- **상태**: Accepted — 달력 경로 일원화 완료(2026-08-12). 기관 문서 레거시 필드 폴백 제거만 잔여
- **날짜**: 2026-08-12

## 맥락 — 증상

설정 → 활동계획 기본 설정 → "주말·공휴일 설정 이력"에서 **주말 제외 체크를 해제해도
활동기록지 달력에 토·일이 나오지 않았다.** 활동계획 달력도 같았다.

원인은 주말 설정이 **연결되지 않은 두 갈래**로 존재했다는 것이다.

| | 저장 위치 | 쓰기 주체 | 읽기 주체 |
|---|---|---|---|
| (A) 이력 | `organizations/{orgId}/scheduleSettings/{id}` | 설정 화면 `ScheduleExclusionSection` | (없음 — `workingDayUtils` 는 테스트만 호출) |
| (B) 기관 문서 필드 | `organizations/{orgId}.excludeWeekends` / `.excludeHolidays` | (없음 — 토글 UI 부재) | 활동기록·활동계획 달력, 계획 일괄 생성 |

사용자가 켜고 끄는 것은 (A)인데 화면이 읽는 것은 (B)였다. 게다가 (B)를 바꾸는 UI가 없어
`?? true`(주말 제외)로 사실상 고정이었다. `useSettings` 의 "기관 정보" 폼이 (B)를 저장하긴 하지만
불러온 값을 그대로 되쓰기만 한다. 결과적으로 (A)는 저장·표시만 되고 아무 동작에도 반영되지 않았다.

## 결정

**단일 출처는 (A) scheduleSettings 이력**이다. 월 단위 이력이 이 도메인의 요구(예: "3월부터 주말 포함")에
맞고, 사용자가 이미 쓰고 있는 UI이기도 하다.

- 순수 결정 함수 `resolveExclusionFlags(settings, yearMonth, fallback)` 를
  [src/lib/utils/workingDayUtils.ts](../../src/lib/utils/workingDayUtils.ts) 에 두었다.
  우선순위는 **이력 → 폴백(B) → 기본값(모두 제외)**.
- 화면용 훅 [src/hooks/useScheduleExclusion.ts](../../src/hooks/useScheduleExclusion.ts) 가 이력을 읽어
  `resolveExclusion(yearMonth)` 를 제공한다. 쓰기(CRUD)는 기존 `useScheduleSettings`(관리자 설정 화면) 담당.
- `useActivityCalendarView` 는 `excludeWeekends: boolean` 대신
  **`(yearMonth) => boolean` 리졸버**를 받는다. 설정이 월별이라 boolean 하나로는 달 이동을 따라갈 수 없다.
  주/일 뷰가 달을 걸치면 기준 날짜(`currentMonth`)가 속한 달의 설정을 쓴다.
- `useActivityRecordManager` · `useActivityPlanData` 는 기관 문서 필드를 **폴백 용도로만** 상태에 담는다
  (`orgLegacyExclusion`). 계획 일괄 생성 모달들은 이 훅의 `orgSettings` 를 그대로 받으므로 함께 고쳐진다.

## 폴백을 남긴 이유

이력이 도입되기 전 (B)에 `excludeWeekends: false` 가 저장된 기관이 있을 수 있다. 이력 전용으로 바꾸면
그 기관들은 조용히 "주말 제외"로 되돌아간다. 이력이 없는 달에 한해 (B)를 존중하도록 폴백을 뒀다.

## 남은 작업

- 운영 데이터에서 (B)가 기본값(`true`/미설정)과 다른 기관이 없음을 확인한 뒤,
  폴백과 `organizations` 문서의 `excludeWeekends`/`excludeHolidays` 필드·스키마를 제거한다.
  (`useSettings` 의 저장 payload에서도 함께 뺀다.)
- 주말·공휴일 판정이 아직 하드코딩(`date-fns` `isWeekend`)인 경로 — 월간보고서 불일치 검사
  (`monthlyReportCalculations.ts`), 일괄 결석(`bulkAbsenceDates.ts`), 직원 대시보드 —
  도 이력 기준으로 옮길지 판단한다. 이번 변경 범위에는 포함하지 않았다(보고서 산식·결석 처리 영향 범위가 별개).
