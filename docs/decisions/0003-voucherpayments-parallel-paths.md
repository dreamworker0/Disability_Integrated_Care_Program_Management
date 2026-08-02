# ADR-0003: voucherPayments 평행 조회 경로·타입 미통합

- **상태**: 해결 — 조회 경로 일원화 + 타입 정규화 완료(2026-08-02). 구버전 폴백 정리만 남음
- **날짜**: 기록 2026-06-18, 해결 2026-08-02

## 맥락

`voucherPayments`(바우처 결제) 도메인에 **조회 경로 2종**과 **타입 3종**이 통합되지 않은 채 공존한다.

### 조회 경로 2종
1. **공식 경로** — [src/lib/firestore/voucherPayments.ts](../../src/lib/firestore/voucherPayments.ts) `getVoucherPaymentsByYearMonth`.
   Zod(`VoucherPaymentSchema`) 검증 + 에러 처리. `monthlyOrgData`·월간보고서 훅에서 사용.
2. **직접 쿼리 경로** — [src/hooks/useVoucherUpload.ts](../../src/hooks/useVoucherUpload.ts) 내부에서
   `getDocs(query(collection(db,'voucherPayments'), …))` 후 `as` 캐스트(스키마 미적용). 업로드 화면 통계용.

### 타입 3종
| 타입 | 위치 | 검증 | 용도 |
|------|------|------|------|
| `VoucherPayment` | [src/types/voucherPayment.ts](../../src/types/voucherPayment.ts) | Zod | Firestore 저장 구조(정본) |
| `VoucherRow` | [src/utils/voucherParserUtils.ts](../../src/utils/voucherParserUtils.ts) | 없음 | 엑셀 파서 중간 구조 |
| `SavedVoucher` | [src/hooks/useVoucherUpload.ts](../../src/hooks/useVoucherUpload.ts) | 없음 | 업로드 UI 상태 |

필드명도 어긋난다(예: `serviceType` ↔ `businessType`, `retroReason` ↔ `retroactiveReason`).

## 결정 (방향 — 아직 미실행)

정본은 `VoucherPayment`(Zod)로 두고, 조회는 공식 경로(`voucherPayments.ts`)로 일원화한다.
`VoucherRow`는 파서→정본 변환의 중간 단계로만 두고 필드명을 정본에 맞춰 정규화한다.

## 현재 상태 (왜 안고 가는가)

- 두 경로·세 타입 모두 **동작은 한다.** 직접 쿼리 경로는 수년째 운영 중.
- 정본 외 경로는 **Zod 검증을 거치지 않아** `AI_RULES.md` Rule 1(안전 파싱) 정신에 어긋나고,
  필드명 불일치로 리팩터링 시 사일런트 버그 위험이 있다.
- 통합은 엑셀 파서→저장 파이프라인 전반을 건드려야 해 범위가 커서, 우선순위에서 밀려 부채로 남았다.

## 진행 상황

### ✅ 완료 — 조회 경로 일원화 (2026-08-02)

`useVoucherUpload` 에서 Firestore 직접 호출을 전부 제거했다. 이제 훅은 도메인 함수만 부른다.

| 이전 (훅 내부 직접 호출) | 이후 (도메인 계층) |
|---|---|
| `getDocs(query(…yearMonth…))` + `as SavedVoucher` | `getVoucherPaymentsByYearMonth` (Zod 검증) |
| `getDocs(query(…orgId…))` + 인라인 집계 + `as` | `getVoucherPaymentStats` |
| `writeBatch` 직접 생성해 청크 삭제 | `deleteVoucherPaymentsByIds` |

- `SavedVoucher` 는 이제 `VoucherPayment` 별칭이다 — 파서 중간 구조(`VoucherRow`)를 UI 타입으로
  재사용하던 것을 끊었다.
- UI 필드 참조를 정본에 맞췄다: `providerName` → `staffName`.
- 저장 형상이 두 갈래(`totalMinutes` 분 / `usedHours` 시간)인 것은 `getVoucherHours()` 가 흡수한다 —
  UI 가 형상 차이를 알 필요가 없다. (월간보고서의 `computeVoucherHours` 는 결제구분 부호까지
  반영하는 별개 함수로 그대로 둔다.)
- 단위 테스트 10건 추가(`src/__tests__/lib/firestore/voucherPaymentsQueries.test.ts`) — 이 화면은
  로그인·실데이터가 필요해 mock E2E 로 닿지 않으므로 도메인 계약을 테스트로 고정했다.

### ✅ 완료 — 타입 정규화 (2026-08-02)

`VoucherRow` 필드명·단위를 정본에 맞췄다. 운영 `voucherPayments` 가 0건이라 백필이 필요 없는
시점에 처리했다.

| VoucherRow (이전) | 정본 = 현재 | 엑셀 열 |
|---|---|---|
| `targetPersonnel` | `headcount` | 대상자 인원 |
| `providerName` | `staffName` | 제공인력명 |
| `retroactiveReason` | `retroReason` | 소급사유 |
| `usedHours` (시간) | `totalMinutes` (분) | 총시간 |
| `businessType` | `businessType` (정본에 추가) | 사업유형 |

- **`serviceType` 은 원래부터 같은 필드였다.** 정본 스키마 주석이 `// 사업유형` 으로 잘못 적혀 있어
  다른 열처럼 보였을 뿐이다 — 테스트 픽스처(`'통합돌봄'`·`'인정결제'`)와 파서 기본값(`'통합돌봄'`),
  월간보고서의 인정결제 판정이 모두 같은 값을 쓴다. 주석을 고쳤다.
- 사업유형(`businessType`)은 서비스유형과 **별개 열**이라 정본에 필드를 추가해 보존했다(누락 방지).
- `parseTotalMinutes` 신설 — 검증된 `parseUsedHours`(HMM 해석·음수 처리)를 재사용해 분으로만
  환산하고 정수로 반올림한다.
- `saveVoucherRows` 가 `VoucherPaymentRowSchema` 로 정규화한 뒤 저장한다 —
  **파서 출력 → 정본의 단일 변환 지점**. 정본 밖 키는 버려지고 필수 필드는 기본값으로 채워진다.
  (Zod 가 없는 optional 키를 생략하므로 `undefined` 가 저장되지 않음을 실측 확인했다 —
  `ignoreUndefinedProperties` 미설정 환경이라 중요하다.)

### ✅ 완료 — 죽은 경로 제거 + 감사 필드 정본화 (2026-08-02)

`uploadVoucherPayments` 를 삭제했다. 자기 정의와 주석 외에는 참조가 없는 죽은 코드였고
(`index.ts` 재export 도 없었다), `saveVoucherRows` 와 역할이 겹쳤다. 이제 **바우처 저장 경로는
`saveVoucherRows` 하나**다.

"어느 쪽을 정본으로 둘지"는 **선택 사항이 아니었다** — 정본 스키마가 이미 답을 갖고 있었다:

```ts
uploadedBy: z.string().catch(''),   // uid
uploadedAt: dateStringOrTimestamp.catch(''),
// createdAt 은 스키마에 없다
```

즉 죽은 함수가 정본에 맞았고 **살아 있는 경로가 어긋나 있었다**. `saveVoucherRows` 는
사용자 **이름**을 `uploadedBy`(스키마상 uid)에 넣고, 시각을 스키마에 없는 `createdAt` 에
넣고 있었다. 결과적으로:

- 이름은 **어디서도 표시되지 않았다**(전수 확인 — 쓰기 전용이었다).
- `createdAt` 은 읽을 때 Zod 가 버려서 **쓰기 전용 죽은 데이터**였다.
- `uploadedAt` 은 아무도 채우지 않아 읽으면 항상 `''` 였다.

운영 문서 0건인 시점에 `uploadedBy`=uid + `uploadedAt` 으로 맞췄다(호출부 `VoucherUploadModal`
은 `userData.id` = auth uid 를 넘긴다). 표시용 이름 필드는 **추가하지 않았다** — 쓰는 곳이 없다.

### ❌ 남음 — 구버전 폴백

- `usedHours` 폴백(`getVoucherHours`, `computeVoucherHours` 의 이중 처리)은 남겼다. 이제 새로
  쓰이지 않지만, 제거하려면 실데이터 관찰에 근거해 작성된 회귀 테스트
  (`monthlyReportRegression`·`computeDiscrepancies`)를 함께 손봐야 한다. 방어 비용이 0이라
  급하지 않다.
