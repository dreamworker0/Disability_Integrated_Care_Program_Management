# ADR-0002: activityPlans 이용자 단위 모델 통일

- **상태**: 진행 중 — **3단계가 기관 4곳에 이미 실행된 흔적이 있다**(2026-08-02 발견). 잔여 범위 재확인 필요
- **날짜**: 드라이런·실행 2026-06-02, 상태 정정 2026-08-02

## 맥락

`activityPlans`(활동계획) 문서가 **두 모델로 혼재**한다:

- **반 공통 문서** — `beneficiaryId` 없이 `group`·`program`·`timeSlot` 만 가진 문서(과거 일괄/공통 입력 산물).
- **이용자별 문서** — `beneficiaryId`(+`staffUid`, 시간 등)를 가진 문서(1:1 및 통일 방향).

스키마는 두 모델을 한 객체로 겸용한다 — [src/schemas/activityPlan.ts](../../src/schemas/activityPlan.ts) 에서 `group`,
`beneficiaryId`, `staffUid` 등이 전부 `nullish`. 혼재는 조회·집계 시 같은 활동이 두 형태로 잡히는 모호함을 낳는다.

## 결정

**이용자 단위 문서로 통일**한다. 반 공통 문서는 (date, group)의 반 구성원(`classMatchings`)을 따라
이용자별 문서로 fan-out 한 뒤 제거한다.

## 현재 상태

- **1·2단계 완료** — 마이그레이션 도구 작성·드라이런:
  - [scripts/migrate-activity-plans-dryrun.ts](../../scripts/migrate-activity-plans-dryrun.ts) (읽기 전용 영향 분석)
  - [scripts/migrate-activity-plans-execute.ts](../../scripts/migrate-activity-plans-execute.ts) (기본 DRY-RUN, `--execute` 시에만 쓰기. 멱등·원자적·백업·`migratedFrom` 추적, 고아 문서는 미변경)
  - [scripts/migrate-activity-plans-rollback.ts](../../scripts/migrate-activity-plans-rollback.ts)
- **새 입력 경로는 이미 이용자 단위로 통일** — [src/lib/firestore/activityPlans.ts](../../src/lib/firestore/activityPlans.ts) 의
  `upsertCommonSlotActivityPlansBatch`(이용자별 문서만 생성)·`uploadExcelActivityPlansBatch`(`beneficiaryId` 없으면 skip).

## ⚠️ 기록 정정 — 3단계는 이미 실행됐다 (2026-08-02 발견)

이 문서는 오랫동안 "현재 드라이런까지만"이라고 적혀 있었으나 **사실과 다르다.**

`migrate-activity-plans-execute.ts` 의 `writeBackup()` 은 `if (!EXECUTE) return;` **뒤에서만**
호출된다 — 즉 `backups/activity-plans-migration-*.json` 파일의 존재 자체가 `--execute` 실행 증거다.
그런 파일이 4개 있다:

| 실행 시각 (KST) | 삭제된 반 공통 문서 | 기관 | 계획 날짜 범위 |
|---|---|---|---|
| 2026-06-02 11:23 | 12건 | 1곳 | 2026-04-01 ~ 04-08 |
| 2026-06-02 11:24 | 278건 | 1곳 | 2026-02-02 ~ 05-29 |
| 2026-06-02 11:25 | 345건 | 1곳 | 2026-01-05 ~ 05-29 |
| 2026-06-02 11:25 | 213건 | 1곳 | 2026-05-11 ~ 06-30 |

합계 **848건 / 기관 4곳**. 소규모 검증(12건) 후 30초~1분 간격으로 기관별 적용 — ADR 이 계획한
"테스트 기관 검증 후 적용" 순서와 정확히 일치한다.

**확정된 것과 미확정인 것을 구분해야 한다:**
- 확정: 기관 4곳에서 반 공통 문서 848건이 이용자별 문서로 fan-out 되고 삭제됐다.
- 미확정: 그 4곳이 **전 기관인지**, 반 공통 문서가 **남아 있는지**, 4단계 정리가 안전한지.

→ **다음 행동은 드라이런 재실행**이다(`migrate-activity-plans-dryrun.ts`, 읽기 전용:
Firestore 쓰기·파일 쓰기 호출이 없고 콘솔 출력만 한다). 잔여가 0건이면 3단계는 종료되고
4단계 코드 정리만 남는다. 실행 시점·대상 기관을 추상적으로 정하는 대신 이 숫자를 보고 결정한다.

> 롤백 자료(`backups/`)는 디스크에 남아 있으나 2026-08-02 에 `.gitignore` 에 추가했다 —
> 삭제 직전의 운영 문서 원본이 들어가는 경로다. 이미 커밋된 4개는 반 공통 문서라
> 이름류 개인정보가 없다(`beneficiaryId` 값이 있는 문서 0건, `createdBy` 는 uid).
> 다른 컬렉션을 마이그레이션하면 이름이 들어갈 수 있다.

## 남은 작업

- **3단계 — 잔여 확인**: 위 정정 참고. 드라이런 재실행으로 잔여 범위를 먼저 확정한다.
- **4단계 — 폴백 정리**: 마이그레이션 완료 후
  - `getActivityPlansByDateAndGroup`(activityPlans.ts)가 아직 반 공통 문서도 반환하므로 정리,
  - 최종적으로 스키마의 `beneficiaryId` 를 필수로 좁히는 것 검토.

> 참고: `.agent/skills/data-migration-script/SKILL.md` 의 예시 파일명(`migrate-legacy-activity-plans.js`)은
> 설명용 가상 경로이며, 이 작업의 실제 스크립트는 위 `migrate-activity-plans-*.ts` 3종이다.
