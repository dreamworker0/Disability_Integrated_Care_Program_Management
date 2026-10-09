/**
 * 바우처 결제(voucherPayments)의 판정 규칙 — **의존성 없는 순수 모듈**.
 *
 * 프런트(업로드 중복 차단·월 합계·대조)와 Node 관리 스크립트(진단·중복 정리)가 같은 판정을
 * 쓰도록 이 파일 하나에 모았다. 그래서 아무것도 import 하지 않는다 — `src/types` 의 Zod
 * 스키마나 `lib/firebase` 를 끌어오면 Vite 전용 코드(`import.meta.env` → sentry/logger)가
 * 딸려 와 tsx 로 돌리는 스크립트가 시작하자마자 죽는다.
 */

/** 결제구분 중 '취소' 로 보는 값 */
export const CANCEL_PAYMENT_TYPES: readonly string[] = ['승인취소', '매입취소'];

export function isCancelledPayment(paymentType: unknown): boolean {
  return CANCEL_PAYMENT_TYPES.includes(String(paymentType ?? '').trim());
}

/** 문자열 필드 정규화 — null/undefined 는 '', 숫자(엑셀 시리얼)는 문자열로, 앞뒤 공백 제거 */
function str(v: unknown): string {
  if (v === null || v === undefined) return '';
  return String(v).trim();
}

function num(v: unknown): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

/**
 * 결제 1건의 시간(분, 부호 유지 정수).
 * 정본은 `totalMinutes`(분), 2026-08-02 이전 형상은 `usedHours`(시간)다(ADR-0003).
 */
export function voucherSignedMinutes(v: { totalMinutes?: unknown; usedHours?: unknown }): number {
  const mins = num(v.totalMinutes);
  if (mins !== 0) return Math.round(mins);
  return Math.round(num(v.usedHours) * 60);
}

/**
 * 결제 **내용**의 지문 — 같은 결제가 두 번 저장됐는지 판정하는 기준.
 *
 * 제외하는 것:
 * - 업로드 메타(`uploadedBy`·`uploadedAt`·`createdAt`)와 문서 id·`orgId`·`yearMonth`(파생값)
 * - `seq` — 파서가 엑셀의 순번 열이 아니라 **파일 안의 행 번호**(i+1)를 넣는다. 기간이 겹치는
 *   다른 파일로 같은 결제를 다시 올리면 순번이 달라지므로 지문에 넣으면 중복을 못 잡는다.
 *
 * 레거시 필드명(ADR-0003 정규화 이전: `targetPersonnel`·`providerName`·`retroactiveReason`·
 * `usedHours`)으로 저장된 문서도 정본 이름으로 읽어 같은 기준으로 비교한다.
 */
export function voucherPaymentFingerprint(v: Record<string, unknown>): string {
  return JSON.stringify([
    str(v.approvedAt),
    str(v.paymentType),
    str(v.serviceType),
    str(v.businessType),
    str(v.beneficiaryName),
    str(v.headcount ?? v.targetPersonnel),
    str(v.staffName ?? v.providerName),
    num(v.amount),
    voucherSignedMinutes(v),
    str(v.startTime),
    str(v.endTime),
    str(v.paymentMethod),
    str(v.retroReason ?? v.retroactiveReason),
  ]);
}

/**
 * 이미 저장된 결제를 빼고 새로 저장할 행만 고른다 — **개수 기준**.
 *
 * 같은 지문이 저장소에 n건 있으면 들어온 행 중 그 지문의 앞 n건만 중복으로 본다. 그래서
 * 파일 안에 똑같은 행이 2건(정말 같은 결제가 두 번 있을 수 있다)이고 저장된 것이 1건이면
 * 1건만 저장한다. 집합 기준으로 비교하면 파일 안의 정당한 두 번째 행까지 버리게 된다.
 *
 * @param existing 저장소에 있는 문서들의 지문 (중복 포함 — 개수가 의미 있다)
 */
export function selectNewByFingerprint<T>(
  existing: Iterable<string>,
  incoming: readonly T[],
  fingerprintOf: (row: T) => string,
): { fresh: T[]; duplicates: number } {
  const remaining = new Map<string, number>();
  for (const fp of existing) remaining.set(fp, (remaining.get(fp) ?? 0) + 1);
  const fresh: T[] = [];
  let duplicates = 0;
  for (const row of incoming) {
    const fp = fingerprintOf(row);
    const left = remaining.get(fp) ?? 0;
    if (left > 0) {
      remaining.set(fp, left - 1);
      duplicates++;
    } else {
      fresh.push(row);
    }
  }
  return { fresh, duplicates };
}
