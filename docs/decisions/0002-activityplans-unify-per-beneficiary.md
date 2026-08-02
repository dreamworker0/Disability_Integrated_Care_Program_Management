# ADR-0002: activityPlans 이용자 단위 모델 통일

- **상태**: 해결 — 이 프로젝트에는 **마이그레이션할 데이터가 없다**(드라이런 실측). 3단계 해당 없음, 4단계 완료
- **날짜**: 선행 프로젝트 실행 2026-06-02, 이 프로젝트 실측·정리 2026-08-02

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

## 결론 — 이 프로젝트에는 마이그레이션 대상이 없다 (2026-08-02)

드라이런을 전 기관·전 기간으로 재실행한 결과(읽기 전용, `disability-integrated-care`):

```
🏢 [1개 기관] 전체 계획: 0건 (이용자별 0 / 반 공통 0)
📊 총계  분석 기관: 1개 (반 공통 보유: 0개)
        반 공통 문서 합계: 0건 / 고아 0건
```

`organizations` 를 필터 없이 전수 조회해 **기관 1곳**, `activityPlans` **0건**이다.
→ **3단계(마이그레이션 실행)는 이 프로젝트에서 해당 없음.**

아래 2026-06-02 실행 기록은 **선행 프로젝트(`disability-record-app`) 데이터셋**의 것이다 —
백업에 남은 기관 ID 4개가 현재 프로젝트의 유일한 기관과 하나도 일치하지 않으며,
사용자가 이를 확인했다. 이 저장소는 포크 이후 새 프로젝트로 옮겨 왔고, 그 과정에서
활동계획 데이터는 이관되지 않았다.

### 참고 — 선행 프로젝트에서의 실행 기록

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

이 문서는 오랫동안 "현재 드라이런까지만"이라고 적혀 있었으나 사실과 달랐다. 백업 파일이
곧 실행 증거라는 점을 아무도 연결하지 않았기 때문이다.

> 롤백 자료(`backups/`)는 디스크에 남아 있으나 2026-08-02 에 `.gitignore` 에 추가했다 —
> 삭제 직전의 운영 문서 원본이 들어가는 경로다. 이미 커밋된 4개는 반 공통 문서라
> 이름류 개인정보가 없다(`beneficiaryId` 값이 있는 문서 0건, `createdBy` 는 uid).
> 다른 컬렉션을 마이그레이션하면 이름이 들어갈 수 있다.

## ✅ 4단계 완료 — 폴백 정리 (2026-08-02)

먼저 **반 공통 문서를 만드는 쓰기 경로가 남아 있는지** 전수 확인했다. 없다:

| 쓰기 경로 | `beneficiaryId` 처리 |
|---|---|
| `useActivityPlanManager.handleSubmit` | 없으면 토스트 후 조기 반환 |
| `ActivityPlanTab.handleSubmit` | 없으면 토스트 후 조기 반환 |
| `upsertCommonSlotActivityPlansBatch` | `classMatchings` 를 돌며 이용자별로만 생성 |
| `uploadExcelActivityPlansBatch` | 없으면 경고 로그 후 skip |
| `replaceGroupActivityPlansBatch` | 자체 검사는 없으나 호출부 3곳이 모두 이용자별(또는 빈 배열) |

- **읽기 폴백 제거** — `GroupActivityPlanPanel` 이 반 공통 값을 반 전원에게 펼쳐 저장 시
  이용자 단위로 정착시키던 로직을 제거했다. 이것이 사실상 앱 내 마이그레이션 장치였는데,
  만들 경로도 없고 운영 데이터도 0건이라 작동할 대상이 없다.
- `getActivityPlansByDateAndGroup` **쿼리 자체는 그대로 둔다.** `(orgId, date, group)` 로 좁히는
  정상 조회이고, 반 공통 문서를 "추가로" 반환하던 것은 그런 문서가 존재할 때의 이야기였다.

### 스키마의 `beneficiaryId` 는 `nullish` 로 유지한다

ADR 이 "필수로 좁히는 것 **검토**"라 했던 항목 — 검토 결과 **좁히지 않는다.**

- `AI_RULES.md` Rule 1 상 정본 스키마 필드는 `.catch()` 폴백을 가져야 한다. 필수로 바꾸면서
  `.catch('')` 를 붙이면 잘못된 문서가 **빈 ID 를 가진 유령 계획**으로 렌더된다 — 지금처럼
  `null` 이면 명시적으로 걸러진다. 좁혀서 얻는 타입 편의보다 잃는 진단성이 크다.
- 쓰기 경로가 이미 전부 `beneficiaryId` 를 강제하므로, 스키마를 좁혀 추가로 막을 것이 없다.

> 참고: `.agent/skills/data-migration-script/SKILL.md` 의 예시 파일명(`migrate-legacy-activity-plans.js`)은
> 설명용 가상 경로이며, 이 작업의 실제 스크립트는 위 `migrate-activity-plans-*.ts` 3종이다.
