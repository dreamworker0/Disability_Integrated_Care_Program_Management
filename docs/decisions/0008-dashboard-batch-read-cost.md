# ADR-0008: 대시보드 배치 읽기 비용 — 빈도로 막고, 윈도로는 막지 않는다

- **상태**: Accepted — 배포·백업 첫 성공·예산 알림 확인 완료(2026-08-22). 청구 SKU 확정만 잔여
- **날짜**: 2026-08-22

## 맥락 — 증상

2026-08-16 부터 GCP 청구액이 **하루 28~29원으로 고정**됐다. 그 전까지는 거의 0원이었다.
8/16 은 반일치(약 14원)만 찍혔고 8/17~21 은 소수점까지 평탄했다.

평탄함이 단서였다. 사람이 쓰는 비용은 요일에 따라 흔들린다. 소수점까지 같은 값이 매일
찍히는 것은 **정해진 양을 읽는 스케줄러**뿐이다.

## 원인

`computeAllDashboardStats()` 는 매 실행마다 `organizations`·`users`·`activityRecords`·
`beneficiaries` 를 **조건 없이 전 기간 조회**한다. 이걸 스케줄러가 `every 6 hours`,
즉 하루 4회 돌렸다.

청구액을 거꾸로 풀면 규모가 나온다.

| 단계 | 계산 | 결과 |
|---|---|---|
| 일 청구액 | 28.5원 ÷ 1,390원/$ | $0.0205 |
| 유료 읽기 | $0.0205 ÷ $0.06/10만 read | 약 34,000 read/일 |
| 총 읽기 | 34,000 + 무료 한도 50,000 | 약 84,000 read/일 |
| 실행당 문서 | 84,000 ÷ 4회 | 약 21,000 문서 |

네 컬렉션 문서 합계가 2만 개 근처라는 뜻이고, 실제 규모와 맞는다.

**8/16 에 계단이 생긴 이유**: Firestore 무료 읽기 한도는 하루 단위다. 스캔량이 5만 미만이면
청구액이 정확히 0원이고, 넘어서는 순간 초과분만 과금된다. 그래서 데이터가 서서히 늘어도
청구서는 어느 날 갑자기 0 → 28원으로 튀고, 그 뒤로는 스캔 규모가 일정해 평탄하다.
방치하면 문서 1,000개마다 하루 3.3원씩(4회 × 1,000 read) 조용히 오른다.

`every 6 hours` 자체가 이미 완화책이었다(재도입 금지 R8 — 원래는 시간당). 즉 **같은 실수를
같은 방식으로 두 번 겪었다**: 빈도를 내려 증상을 눌렀지만 한도 대비 여유가 얼마인지는
아무도 숫자로 갖고 있지 않았다.

## 결정

### 1. 빈도를 하루 1회로 (`0 5 * * *`, KST)

2만 read/일 — 무료 한도의 40%. 즉시 0원이 된다.
전 기간 풀스캔을 유지하면서 비용을 없애는 유일한 레버다.

### 2. 전 기간 조회는 그대로 둔다

30일 윈도로 줄이는 것이 자연스러워 보이지만, **이미 한 번 시도해 되돌린 길**이다.
`totalActivityMinutes`(전체 누적 활동시간), 기관별 `records`·`activityMinutes`·
`lastRecordDate`, 전월 대비 지표가 모두 전 기간에서 나온다. 회귀 테스트가 지키고 있다 —
`functions/src/__tests__/computeDashboardStats.test.ts` 의
"30일보다 오래된 전월 기록도 전체·기관 활동시간과 전월 지표에 포함한다".

활동시간은 `startTime`/`endTime` 문자열에서 계산하는 값이라 Firestore `sum()` 집계로도
대체할 수 없다(집계는 저장된 숫자 필드만 더한다). 즉 윈도를 씌우려면 **월별 롤업 아카이브**가
먼저 있어야 한다. 그건 ADR-0005(월 데이터 델타 캐시)의 다음 단계이고, 지금 하면
누적 통계를 새로 쓰는 일이 된다 — 비용 사고 대응으로 플랫폼의 대표 숫자를 바꾸는 것은
맞바꿈이 나쁘다. 이번에는 하지 않는다. 재도입 금지 R11 로 박제했다.

### 3. 착수 조건을 숫자로 못 박는다

빈도 레버는 하루 1회에서 끝이다. 그 다음은 설계를 바꿔야 하므로, 언제 바꿔야 하는지를
코드가 알려주게 했다. 배치가 매 실행 `docReads=` 를 로그로 남기고,
**3만 건을 넘으면 `console.warn`** 으로 "델타 캐시를 착수할 시점"이라고 말한다.
3만인 이유: 무료 5만에서 주 1회 백업 내보내기 몫(문서당 1 read)을 남긴 값.

### 4. 수동 갱신도 같은 풀스캔이다 — 두 겹으로 막는다

`refreshDashboardStats` onCall 은 superAdmin 이 누를 때마다 스케줄러 한 번과 같은 비용을
쓴다. 버튼 연타·시딩 재시도 루프가 그대로 청구서가 된다.

- **신선도 가드**: 60초 안에 계산된 통계가 있으면 재계산 없이 `{ skipped: true }` 반환.
  캐시 문서가 없는 최초 시딩 경로(`useServiceDashboard`)는 `lastUpdatedAt` 이 없어 그냥 통과한다.
- **레이트 리밋**: 계정당 10분에 5회(`checkRateLimitByUid`).

## 함께 고친 것 — 백업이 조용히 실패하고 있었다

비용을 좇다 더 급한 것이 나왔다. **백업이 실제로 실패하고 있었다.**

```
2026-08-16T09:00:07Z  backupfirestore: Firestore backup failed: 7 PERMISSION_DENIED:
                      The caller does not have permission
```

09:00 UTC = 일요일 18:00 KST — 당시 크론(`0 18 * * 0` + `timeZone: Asia/Seoul`)이 실제로
돈 시각이다. 로그를 더 거슬러 보니 **8/9 일요일도 같은 시각·같은 오류**였다. 함수 생성일이
2026-07-29 이므로 그 이후 매주 같은 실패였다고 본다 — 백업은 한 번도 성공한 적이 없었다.

내보내기를 막고 있던 결함은 둘이다.

1. **IAM (근인)** — 런타임 서비스 계정(`<번호>-compute@developer.gserviceaccount.com`)에
   Firestore 내보내기 권한이 없다. 코드로는 못 고친다.
   프로젝트 `roles/datastore.importExportAdmin` 을 부여해 해결했다(2026-08-22).
   함정은 이 SA 가 **이미 `roles/editor` 를 갖고 있었다는 것** — Editor 에
   `datastore.databases.export` 는 들어 있지 않다. 넓은 역할을 근거로 권한 문제를
   배제하면 진단이 어긋난다. 버킷 쓰기는 Editor 가 덮으므로 별도 부여가 불필요했다.
2. **버킷 이름 (숨은 두 번째 결함)** — 내보내기 대상이
   `gs://<project>.appspot.com/backups/firestore` 로 하드코딩돼 있었다. 이 프로젝트의 기본
   버킷은 `<project>.firebasestorage.app` 다 — `.agent/workflows/storage-lifecycle.md` 가
   "2024년 이후 생성된 Firebase 프로젝트는 `.appspot.com` 이 아니다"라고 직접 적어둔 그 함정이다.
   IAM 이 먼저 막고 있어 이 결함은 드러나지도 못했다.

그리고 실패를 `catch` 가 삼켜 로그만 남기고 성공처럼 끝났다. 세 번째 결함이자,
앞의 둘이 한 달 넘게 보이지 않은 이유다.

- 버킷을 `FIREBASE_CONFIG.storageBucket` 에서 읽는다(하드코딩 제거, `resolveBackupBucket()`).
- 실패를 다시 throw 한다 — 스케줄러 실행이 실패로 기록되고 재시도·알림 대상이 된다.
  조용히 실패하는 백업은 없는 백업보다 위험하다.
- **주 1회는 유지한다.** 관리형 내보내기는 내보낸 문서마다 1 read 로 과금되므로, 매일 돌리면
  대시보드 배치와 합쳐 무료 한도를 넘는다. 하루 단위 복구가 필요하면 빈도를 올리는 대신
  PITR이나 관리형 백업 일정을 검토한다.
- `storage-lifecycle.json` 에 `backups/` 180일 규칙을 추가하고 **2026-08-22 에 적용·확인했다**
  (주 1회 기준 약 26세대). 버킷에 규칙 2개가 걸려 있음을 실측했다.

  확인 과정에서 조회 명령 때문에 오진을 두 번 했다. `gcloud storage buckets describe` 의
  수명 주기 필드명은 `lifecycle` 이 **아니라** `lifecycle_config` 다.
  `--format="default(lifecycle)"` 는 규칙이 멀쩡히 걸려 있어도 `null` 을 돌려준다.
  그 `null` 을 근거로 "수명 주기가 한 번도 적용된 적 없다", "JSON 래퍼 때문에 적용이 헛돌았다"고
  적었다가 둘 다 철회했다 — **어느 쪽도 근거가 없었다.** 파일을 최상위 `{"rule": […]}` 형태로
  바꾼 것은 gsutil·gcloud 양쪽의 공식 형식이라 그대로 두지만, 이전 래퍼 형태가 실패했다는
  증거는 없다.

  교훈은 원래 의도와 반대 방향이었다 — "문서를 믿지 말고 명령을 믿어라"가 아니라
  **"명령의 출력도 필드 이름이 맞는지부터 확인하라"**. `null` 은 '없음'이 아니라
  '내가 엉뚱한 곳을 봤음'일 수 있다.

## 이번 건을 관통한 패턴 — "있다"와 "동작한다"는 다르다

네 가지가 모두 같은 모양이었다.

| | 있다고 믿은 것 | 실제 |
|---|---|---|
| 백업 | 매일 03시 자동 백업 | 주 1회였고, IAM 때문에 한 번도 성공한 적 없음 |
| 수명 주기 | "일회성 설정 완료" | 규칙 확인을 엉뚱한 필드로 해 상태를 몰랐음 |
| Artifact Registry | 정리 정책 없음(오진) | 이미 있었고 비용도 무관 |
| 예산 알림 | 없음 | 있었지만 한도가 실지출의 55배라 울릴 수 없음 |

공통 교훈: **존재 여부가 아니라 동작 증거를 확인한다.** 로그의 성공 줄, 조회 명령의 실제 출력,
임계값과 실지출의 비율 — 셋 다 "설정돼 있다"보다 강한 근거다.

같은 종류의 착각이 스케줄러 주석 세 곳에 있었다. `timeZone: "Asia/Seoul"` 을 지정한 채
크론을 UTC 기준으로 계산해 적어둔 것이다("UTC 19:00 = KST 04:00"). 실제로는 15시간 밀려
정리·삭제·백업이 저녁 시간대에 돌고 있었다. 문서를 코드에 맞추는 대신 코드를 원래 의도인
새벽으로 맞췄다: 백업 일요일 03:00, 기관 영구삭제 일요일 04:00, 증빙 이미지 정리 매일 04:00.

## 남은 작업

- [ ] **청구 SKU 확정** — 결제 → 보고서 → SKU별 그룹화로 파란 막대가 `Cloud Firestore Read Ops`
      계열인지 확인한다. 위 산식은 코드와 청구액의 일치에 근거한 추정이다.
- [x] **예산 알림 — 5,000원/월 등록(2026-08-22)**. 등록하면서 알았는데 **예산은 원래 있었다** —
      `Firebase Project disability-integrated-care`, **50,000원**/월, 임계값 50·90·100%.
      실지출이 월 900원 수준이라 50% 임계값(25,000원)에 영영 닿지 않는다. 하루 30원이 새든
      300원이 새든 울릴 수 없는 눈금이었다. 즉 "계기판이 없었다"가 아니라 **"눈금이 55배 커서
      바늘이 안 움직였다"** 가 정확한 진단이다. 두 예산은 함께 둔다 — 5,000원이 조기 경보,
      50,000원이 진짜 사고 감지다.
      확인: `gcloud billing budgets list --billing-account=<ID>`
      (프로젝트에 연결된 결제 계정은 `gcloud billing projects describe <PROJECT_ID>` 로 확인.
      이 계정에는 결제 계정이 22개 있어 이름으로 짐작하면 틀린다.)
- [x] **백업 IAM 부여 + 검증** — `roles/datastore.importExportAdmin` 부여(2026-08-22) 후
      배포하고 Cloud Scheduler 잡을 수동 실행해 확인했다:
      `2026-08-22 02:51:27 Firestore backup started: gs://…firebasestorage.app/backups/firestore/2026-08-22`.
      7/29 이래 첫 성공이다.
- [x] **Artifact Registry — 조치 불필요(2순위 가설 폐기)** — 실측 결과 정리 정책이 **이미 있었다**.
      Firebase CLI 가 만든 `firebase-functions-cleanup` 이 1일(`olderThan: 86400s`) 지난 이미지를
      지운다. `firebase.json` 에 `cleanupPolicyDays` 가 없다고 정책이 없는 것이 아니다 —
      정책은 레지스트리 자원에 붙는다. 저장소 크기도 612MB 로 무료 0.5GB 를 100MB 남짓
      넘길 뿐(월 15원 수준)이라 28.5원의 정체가 될 수 없다. 소거법으로 읽기 가설이 강해졌다.
      확인: `gcloud artifacts repositories describe gcf-artifacts --location asia-northeast3`
- [ ] 배치 읽기가 3만 건 경고선에 닿으면 월별 롤업 아카이브 설계(ADR-0005 다음 단계)를 착수한다.

## 참고

- 재도입 금지 [R8](../../.agent/rules/do-not-reintroduce.md)(빈도 상향) · [R11](../../.agent/rules/do-not-reintroduce.md)(30일 윈도)
- [ADR-0005](0005-monthly-delta-cache-phased.md) — 월 데이터 델타 캐시 단계적 도입
- [functions/src/caching/computeDashboardStats.ts](../../functions/src/caching/computeDashboardStats.ts) · [scheduler/computeDashboardStatsScheduler.ts](../../functions/src/scheduler/computeDashboardStatsScheduler.ts)
- [functions/src/scheduler/backupFirestore.ts](../../functions/src/scheduler/backupFirestore.ts)
