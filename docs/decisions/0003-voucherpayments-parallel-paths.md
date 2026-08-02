# ADR-0003: voucherPayments 평행 조회 경로·타입 미통합

- **상태**: 부분 해결 — 조회 경로는 일원화 완료(2026-08-02), 타입 3종 통합은 남음
- **날짜**: 기록 2026-06-18, 조회 경로 일원화 2026-08-02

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

### ❌ 남음 — 타입 3종 통합

- `VoucherRow` 필드명을 `VoucherPayment` 에 맞춰 정규화하고(파서 출력 → 정본 변환 지점을 한 곳으로),
  `saveVoucherRows` 가 정본 형상으로 저장하게 한다. 그 뒤 `getVoucherHours` 의 `usedHours` 폴백과
  `computeVoucherHours` 의 이중 처리를 제거할 수 있다.

> **지금이 가장 싼 시점이다.** 2026-08-02 확인 결과 운영 `voucherPayments` 컬렉션이 **0건**이다.
> 즉 두 형상이 섞인 기존 데이터가 없어 **마이그레이션 위험이 0**이다. 데이터가 쌓이기 시작하면
> 형상 변경에 백필이 필요해지므로, 이 작업은 미룰수록 비싸진다.
