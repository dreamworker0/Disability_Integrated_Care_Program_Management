---
description: 과거 장애·비용 사고로 제거된 것들의 재도입 금지 목록. 리팩토링·의존성 정리·"기능 복구" 요청 시 반드시 대조한다.
---

# ⛔ 재도입 금지 목록 (Do Not Reintroduce)

과거에 실제 장애·비용 폭증·보안 문제를 일으켜 **의도적으로 제거된 것들**의 목록이다.
리팩토링 중 "빠진 것 같은 코드"를 복원하거나, 라이브러리를 업그레이드·추가하거나,
사용자가 "예전의 그 기능 다시 만들어줘"라고 요청할 때 **이 표를 먼저 대조한다**.

> 실제 사례: 2026-07 광범위 리팩터 커밋이 아래 4번(`minInstances: 1`)을 "정리" 명목으로
> 재도입해 Cloud Run 상시 워밍 비용이 되살아난 적이 있다. 제거된 코드는 버그가 아니라 결정이다.

| # | 재도입 금지 항목 | 제거 시점·사유 | 대안 / 증거 위치 |
|---|----------------|---------------|-----------------|
| R1 | **html2canvas / html2pdf.js 등 DOM 캡처 PDF 다운로드** | 2026-06-27 제거 — 비트맵 PDF가 수십 MB로 비대, oklch 색·rowSpan 잘림 | 네이티브 인쇄(`window.print()` + `PrintViewShell.tsx`). "PDF 다운로드" 요청은 인쇄 대화상자의 "PDF로 저장"으로 안내 → [add-print-view](../skills/add-print-view/SKILL.md) |
| R2 | **vite-plugin-pwa `includeAssets` 옵션** | 2026-06-12 SW 평가 실패 장애 — `globPatterns`와 중복 프리캐시 리비전 생성 | `globPatterns`가 이미 svg·png를 프리캐시함 (`vite.config.js` 주석 참고). 빌드 후처리 플러그인 추가 시 `dist/sw.js`의 중복 항목 검사 |
| R3 | **Firestore 강제 롱 폴링** (`experimentalForceLongPolling`) | 2026-06-11 제거 — WebChannel 정상 환경에서 불필요한 성능 저하 | 기본 자동 감지 사용. 특정 네트워크 이슈는 개별 진단 후 처리 |
| R4 | **`ocrDocument`의 `minInstances: 1`** | 2026-06-27 제거 — 상시 워밍 512MiB 인스턴스가 월 청구액의 87.5% 차지 | `minInstances: 0` 유지 (`functions/src/api/ocrDocument.ts` 주석). OCR 첫 호출 콜드스타트 2~4초는 허용된 트레이드오프 |
| R5 | **`functions/`의 firebase-admin v14 업그레이드** | firebase-functions peer가 `^11\|\|^12\|\|^13`까지만 지원 | functions는 ^13 유지. **root(devDependencies)는 14 가능** (peer 충돌 없음, 이미 14.1) |
| R6 | **원본 `xlsx` 패키지** | SheetJS가 npm 발행 중단 — 보안 패치 없음 | 패치된 미러 `@e965/xlsx` 사용 (API 동일). 신규 import도 미러로 |
| R7 | **functions에 `googleapis` 추가** | 미사용으로 제거됨 (전이 취약점·번들 비대) | 필요한 개별 `@google-cloud/*` 클라이언트만 추가 |
| R8 | **`computeDashboardStats` 스케줄 빈도 상향** (시간당 등) | 매 실행이 `organizations`·`users`·`activityRecords`·`beneficiaries` 를 전 기간 조회하므로 읽기가 빈도에 선형이다. 다만 **비용 근거는 실측으로 축소됐다** — 2026-08 실측 `records=716, users=16, orgs=2`(실행당 약 750 문서)로, 6시간 주기라도 하루 3,000 read·무료 한도(5만/일)의 6% 다. 2026-08-22 에 "하루 30원의 원인"이라며 하루 1회로 내렸다가 8/24 되돌렸다 — 진짜 원인은 Cloud Scheduler **잡 개수** 요금이었고 빈도와 무관하다 | 현행 `0 */6 * * *`(00·06·12·18시 KST) 유지. 올리기 전에 **추측하지 말고 `docReads=` 로그를 볼 것** — 실행당 1만을 넘으면 경고가 찍힌다. 그때는 빈도가 아니라 월별 롤업 아카이브로 해결한다 → [ADR-0008](../../docs/decisions/0008-dashboard-batch-read-cost.md) |
| R9 | **자체 구현 오프라인 쓰기 큐** | 2026-06-06 죽은 큐(`offlineSync.ts` 등) 제거 — 실사용 경로 없음 | Firestore 네이티브 오프라인 퍼시스턴스 + `useRetry().runWithRetry` + `OfflineBanner` 유지 |
| R10 | ~~**`.github/dependabot.yml`**~~ | **2026-09-15 해제 — `e3a1b8a` 로 재도입했다.** Dependabot alerts 를 켜자 보안 PR 이 취약점 건당 따로 열려 CI 를 태웠고, 보안 업데이트를 `security-all` 그룹으로 묶으려면 설정 파일이 필요했다. ADR-0006 으로 ci.yml 상시 검증도 이미 켜져 있다. 주기는 monthly(`c72d7f1`). 이하는 해제 전 기록: 2026-08-01 제거 — `origin` 레포 생성 직후 Dependabot이 PR 3건(그중 하나는 의존성 40개 일괄 bump)을 자동 생성했으나, **당시에는 이를 검증할 자동 파이프라인이 없었다**(ADR-0006 이전). Dependabot은 Actions 설정과 무관하게 동작하므로 설정 파일 제거가 유일한 차단 수단이었다 | 의존성 업데이트는 **로컬에서** `npm run audit` → bump → `npm run type-check` + `npm test` + `cd functions && npm test` + `npm run build` 전 과정을 돌려 진행한다. 포크 원본(주간활동 레포)에는 이 파일이 살아 있으니 upstream 머지 시 딸려오지 않도록 주의. **ADR-0006(2026-08-08)으로 ci.yml 상시 검증이 켜진 지금은 재도입을 재검토할 수 있다** — 단, Dependabot PR마다 CI 비용이 들고 master 머지는 곧 배포이므로 사람이 결정한다 → [deploy-gh-actions](../workflows/deploy-gh-actions.md) |
| R11 | **대시보드 배치의 `activityRecords` 조회를 30일 윈도로 축소** | 읽기 비용을 줄이려 윈도를 씌웠다가 전체·기관 누적 활동시간과 전월 지표가 틀어져 되돌린 이력이 있다. 회귀 테스트가 지키고 있다(`functions/src/__tests__/computeDashboardStats.test.ts` — "30일보다 오래된 전월 기록도 …") | 전 기간 조회 유지. 비용은 **빈도**로 조절한다(R8). 그래도 부족하면 월별 롤업 아카이브를 만들어 누적값을 보존하는 설계로 → [ADR-0008](../../docs/decisions/0008-dashboard-batch-read-cost.md) · [ADR-0005](../../docs/decisions/0005-monthly-delta-cache-phased.md) |
| R12 | **`functions` 의 `ts-deepmerge` override** (취약점 회피용 `"ts-deepmerge": "^8.0.0"`) | 2026-09-15 넣지 않기로 결정 — 보안 권고(medium, *Prototype Method Override leads to DoS*, 취약 `<8.0.0`)를 닫으려면 8.0.0 이 유일한 패치인데 **호환되는 안전 버전이 없다.** `ts-deepmerge` 는 3.x 에서 default export 를 없애고 named `merge` 로 바꿨는데, `firebase-functions-test@3.5.0`(최신·업스트림 미대응)은 여전히 `ts_deepmerge_1.default(...)` 를 호출한다(`lib/cloudevent/generate.js:51`). override 를 넣으면 CloudEvent 생성이 `undefined is not a function` 으로 깨지는데, **현재 functions 테스트가 그 경로를 하나도 밟지 않아 초록으로 통과하며 잠복한다** | 위험을 수용한다. `firebase-functions-test` 는 devDependency 라 프로덕션 번들에 없고, `ts-deepmerge` 입력이 개발자가 쓴 테스트 픽스처뿐이라 실제 도달 경로가 없다. Dependabot alert **#1 을 2026-09-24 `tolerable_risk` 로 dismiss 했다** (주간활동 리포도 같은 알림을 사유와 함께 dismiss 하고 R18 + 테스트 가드로 고정했다). ⚠️ 알림이 열려 있으면 Dependabot 보안 업데이트 잡이 돌 때마다 `Security update not possible for ts-deepmerge … firebase-functions-test@3.5.0 requires ts-deepmerge@^2.0.1` 로 **실패로 표시된다** — 러너·CI 문제가 아니다. 알림이 다시 열리면 같은 사유로 닫는다. 업스트림이 `ts-deepmerge` 를 올리면 해제한다. 코드 쪽 방어는 `functions/package.json` 의 `//overrides` 주석 키 |
| R13 | **바우처 승인취소·매입취소를 같은 분(分)의 정상/소급결제와 짝지어 함께 지우거나, 부호를 뒤집어 빼는 것** (`computeVoucherComparisonHours` 의 취소 짝 상쇄, `computeVoucherHours`·`computeVoucherAmount` 의 취소 −부호) | 2026-10-09 제거 — 전자바우처 결제 엑셀의 취소 행은 **원결제 행 자체**(승인일시·순번·시간·금액 그대로 양수, 결제구분만 바뀜)이고 재결제는 이후 별도 정상/소급결제 행으로 온다(포크 원본 주간활동 앱 프로덕션 취소 행 8건 전수 확인). 짝짓기는 같은 분 재결제를 지워 **거짓 결제누락**을, 빼기는 **이중 차감**을 만든다. 이 저장소는 같은 엑셀(서비스유형 `주간활동서비스`)을 쓰지만 취소 행이 아직 0건이라 수치 변화 없이 규칙만 맞췄다 | 취소 행은 **제외만** 한다(두 함수가 0). 대조·통계·업로드 카드는 같은 함수의 합이다 → [ADR-0009](../../docs/decisions/0009-voucher-cancel-exclude-and-upload-dedup.md). 별도 음수 차감 행 형태가 나타나면(`npm run diagnose:vouchers` 가 표시) 그때 부호 기준으로 다시 설계한다. 회귀 테스트: `src/__tests__/hooks/monthlyActivityReport/computeDiscrepancies.test.ts` (실사례 형태) |
| R14 | **초대코드를 클라이언트에서 만들거나 쓰기** (`generateInviteCode()` · `Math.random()` · `updateDoc(org, { inviteCode })`) | 2026-10-17 제거 (포크 원본 주간활동 앱 R13·R15 이식) — 초대코드는 "아는 사람은 누구나 그 기관 멤버가 된다"는 **단일 자격증명**이다. ① 기관 admin 이 값을 정할 수 있으면 남의 기관 코드와 같은 값으로 자기 기관을 덮어써(초대코드 스쿼팅) `joinOrganization` 의 `where inviteCode == code, limit(1)` 이 공격자 기관을 돌려줄 수 있었다. ② `Math.random()` 은 CSPRNG 가 아니라 출력이 예측 가능하고, ③ **중복 검사가 없어** 같은 코드가 두 기관에 발급되면 공격자 없이도 직원이 남의 기관으로 가입했다 | 발급은 서버 한 곳 — [`functions/src/utils/inviteCode.ts`](../../functions/src/utils/inviteCode.ts) 의 `generateInviteCodeCandidate`(`crypto.randomInt`) + `allocateInviteCode`(**트랜잭션 안에서** 중복 확인). 호출 경로는 `approveOrganization`(수동 승인) · `autoApproveOrgApplication`(자동 승인) · `regenerateInviteCode`(재발급) 셋뿐이다. `firestore.rules` 가 admin 의 `inviteCode`·`inviteCodeIssuedAt` 쓰기를 막고 `tests/firestore-rules/organizations.test.ts` 가 고정한다. `functions/src/__tests__/inviteCode.test.ts` 가 CSPRNG·길이·중복 회피를, `src/__tests__/lib/firestore/organizations.test.ts` 가 클라이언트 생성기 부재를 고정한다 |
| R15 | **피드백 첨부 `imageUrls` 를 서버에서 `fetch(url)` 하기** (`generateFeedbackDraft` · `regenerateFeedbackDraft`) | 2026-10-17 제거 (주간활동 앱 같은 수정 이식) — `feedbacks.imageUrls` 는 로그인한 누구나 임의 문자열을 넣을 수 있는 필드라, 함수 런타임에서 내부망 주소를 때리는 **SSRF** 경로였고, 크기 상한이 없어 응답 본문 전체를 base64 로 올려 OOM·Gemini 비용 증폭이 가능했다 | URL 을 fetch 하지 않는다 — [`functions/src/utils/feedbackImage.ts`](../../functions/src/utils/feedbackImage.ts) 가 URL 을 우리 버킷의 `feedbacks/{authorUid}/파일` 경로로만 파싱해 Admin SDK 로 읽고, 다운로드 전·후 5 MB·`image/*` 를 확인한다. `__tests__/feedbackImage.test.ts` 가 허용·거부 형태와 두 함수 소스에 `fetch(` 가 없음을 고정한다. rules 는 `imageUrls` ≤ 5개·`message` ≤ 2000자, 트리거는 작성자 uid 상한(`feedbackDraft`, failClosed) |

---

## 운영 원칙

- **항목 추가**: 장애·비용·보안 사고로 무언가를 제거했다면, 같은 커밋/PR에서 이 표에 행을 추가한다.
  가능하면 제거 지점 코드에도 한 줄 주석을 남긴다 (R2·R4처럼 — 표와 코드 주석 이중 방어).
- **항목 해제**: 전제가 바뀌어 재도입이 정당해지면(예: 업스트림 peer 지원 추가) 행을 삭제하지 말고
  ~~취소선~~ + 해제 사유·날짜를 남긴 뒤 다음 정리 때 제거한다.
- 이 목록은 [agents.md §1 Don'ts](../agents.md)의 연장이며, 충돌 해소 시 같은 우선순위 체계를 따른다.
