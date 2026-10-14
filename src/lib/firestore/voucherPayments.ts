import {
  collection, getDocs, doc, writeBatch, query, where, serverTimestamp
} from 'firebase/firestore';
import { db } from '../firebase';
import type { VoucherPayment } from '../../types/voucherPayment';
import { VoucherPaymentSchema, VoucherPaymentRowSchema, type VoucherPaymentRow } from '../../types/voucherPayment';
import { selectNewByFingerprint, voucherPaymentFingerprint } from '../voucherPaymentRules';
import { type VoucherRow, getRowYearMonth } from '../../utils/voucherParserUtils';
import { logger } from '../logger';
import { createDocParser } from './parseDoc';

const COL = 'voucherPayments';
const UPLOAD_BATCH_SIZE = 250; // 미리보기 업로드 청크 크기(기존 모달 동작 유지)

// 모든 필드 변환·검증·폴백(Timestamp→ISO, 엑셀 시리얼 처리 등)은 VoucherPaymentSchema 가 담당한다.
const fromDoc = createDocParser(VoucherPaymentSchema, 'VoucherPayment');

type NormalizedRow = { yearMonth: string; data: VoucherPaymentRow; fingerprint: string };

/**
 * 파서 행을 저장 형상으로 정규화하고 지문을 붙인다. 검증 실패 행은 null.
 *
 * 지문은 **정규화된 행**에서 계산한다 — 저장되는 문서와 같은 값이어야 기존 문서와 비교된다.
 */
function normalizeRows(rows: VoucherRow[], fallbackYearMonth: string): Array<NormalizedRow | null> {
  return rows.map(row => {
    // 행별 yearMonth 는 정규화 전 원본 행에서 계산한다(approvedAt/startTime 기준).
    const yearMonth = getRowYearMonth(row, fallbackYearMonth);
    // 스키마로 정규화 — 실패해도 렌더/저장이 죽지 않게 catch 폴백이 걸린 스키마다.
    const parsed = VoucherPaymentRowSchema.safeParse(row);
    if (!parsed.success) {
      logger.warn('[voucherPayments] 행 검증 실패로 제외됨', parsed.error.issues);
      return null;
    }
    return { yearMonth, data: parsed.data, fingerprint: voucherPaymentFingerprint(parsed.data) };
  });
}

/**
 * 그 달들에 이미 저장된 문서의 지문(`yearMonth|지문`, 중복 포함).
 *
 * Zod 로 파싱하지 않고 **원본 필드**에서 지문을 만든다 — 스키마는 레거시 필드명
 * (`providerName` 등)을 버리므로, 파싱하면 레거시 문서가 다른 결제로 보인다.
 * 조회가 실패하면 그대로 throw 한다(중복 여부를 모른 채 저장하지 않는다).
 */
async function loadExistingFingerprints(orgId: string, yearMonths: Iterable<string>): Promise<string[]> {
  const result: string[] = [];
  for (const ym of new Set(yearMonths)) {
    const snap = await getDocs(query(
      collection(db, COL),
      where('orgId', '==', orgId),
      where('yearMonth', '==', ym),
    ));
    for (const d of snap.docs) result.push(`${ym}|${voucherPaymentFingerprint(d.data())}`);
  }
  return result;
}

/** 이미 저장된 결제를 빼고 새로 저장할 행만 고른다 (개수 기준 — selectNewByFingerprint). */
async function planVoucherSave(orgId: string, rows: VoucherRow[], fallbackYearMonth: string) {
  const valid = normalizeRows(rows, fallbackYearMonth).filter((r): r is NormalizedRow => r !== null);
  const existing = await loadExistingFingerprints(orgId, valid.map(r => r.yearMonth));
  const { fresh, duplicates } = selectNewByFingerprint(existing, valid, r => `${r.yearMonth}|${r.fingerprint}`);
  return { fresh, duplicates, total: valid.length };
}

export interface VoucherDuplicateCount {
  /** 저장 대상이 되는 행 수(검증 실패 행 제외) */
  total: number;
  /** 이미 저장되어 있어 건너뛸 행 수 */
  duplicates: number;
  /** 새로 저장될 행 수 */
  fresh: number;
}

/**
 * 저장하기 **전에** 파일의 행 중 몇 건이 이미 저장돼 있는지 센다(업로드 확인 창용).
 * 판정은 saveVoucherRows 와 같다. 조회 실패 시 throw.
 */
export async function countVoucherRowDuplicates(
  orgId: string,
  rows: VoucherRow[],
  fallbackYearMonth: string,
): Promise<VoucherDuplicateCount> {
  const { fresh, duplicates, total } = await planVoucherSave(orgId, rows, fallbackYearMonth);
  return { total, duplicates, fresh: fresh.length };
}

export interface VoucherSaveResult {
  /** 새로 저장한 행 수 */
  saved: number;
  /** 이미 저장되어 있어 건너뛴 행 수 */
  skipped: number;
}

/**
 * 엑셀 미리보기 행(VoucherRow)을 청크 배치로 저장한다. **바우처 저장의 유일한 경로다.**
 *
 * ADR-0003 정규화(2026-08-02) 이후 `VoucherRow` 는 정본과 같은 필드명·단위를 쓰므로,
 * 여기가 **파서 출력 → 정본 형상의 단일 변환 지점**이다. 각 행을 `VoucherPaymentRowSchema`
 * 로 검증·정규화한 뒤 저장한다(엑셀 시리얼·문자열 숫자 보정 포함).
 *
 * **이미 저장된 같은 결제는 건너뛴다**(ADR-0009). 저장 직전에 그 달의 기존 문서를 다시 읽어
 * 결제 내용 지문(업로드 메타·순번 제외)으로 개수 기준 비교한다 — 업로드 창의 확인 창과
 * 저장 사이에 다른 업로드가 끼어들어도 두 벌 저장되지 않게 하기 위해서다. 기존 문서 조회가
 * 실패하면 아무것도 저장하지 않고 throw 한다. (주간활동 앱에서 같은 엑셀을 다시 올려 한 달
 * 합계가 정확히 두 배가 된 사례가 있었다.)
 *
 * 감사 필드는 정본 스키마를 따른다 — `uploadedBy`(uid) + `uploadedAt`.
 * 2026-08-02 까지는 사용자 **이름**을 `uploadedBy` 에, 시각을 스키마에 없는 `createdAt` 에
 * 넣고 있었다(ADR-0003). 이름은 어디서도 표시되지 않았고 `createdAt` 은 읽을 때 Zod 가
 * 버려서 쓰기 전용 죽은 데이터였다. 운영 문서 0건인 시점에 정본으로 맞췄다.
 */
export async function saveVoucherRows(
  orgId: string,
  rows: VoucherRow[],
  /** `uploadedBy` 는 **uid** 다(표시용 이름이 아니다 — 정본 스키마 기준). */
  opts: { uploadedBy: string; fallbackYearMonth: string }
): Promise<VoucherSaveResult> {
  const { fresh, duplicates } = await planVoucherSave(orgId, rows, opts.fallbackYearMonth);
  let count = 0;
  const totalChunks = Math.ceil(fresh.length / UPLOAD_BATCH_SIZE);
  for (let i = 0; i < fresh.length; i += UPLOAD_BATCH_SIZE) {
    const batch = writeBatch(db);
    for (const row of fresh.slice(i, i + UPLOAD_BATCH_SIZE)) {
      // 정규화된 행을 먼저 펼치고 서버 확정 필드로 덮어쓴다 — 행에 orgId/yearMonth 등이
      // 섞여 들어와도 조직 격리 필드를 위조할 수 없게 한다(교차 조직 오염 방어).
      batch.set(doc(collection(db, COL)), {
        ...row.data,
        orgId,
        yearMonth: row.yearMonth,
        uploadedBy: opts.uploadedBy,
        uploadedAt: serverTimestamp(),
      });
      count++;
    }
    logger.info(`[voucherPayments] saveVoucherRows: 청크 ${Math.floor(i / UPLOAD_BATCH_SIZE) + 1}/${totalChunks} 커밋`);
    await batch.commit();
  }
  if (duplicates > 0) logger.info(`[voucherPayments] saveVoucherRows: 이미 저장된 ${duplicates}건 건너뜀`);
  return { saved: count, skipped: duplicates };
}

/** 월별 바우처 결제 조회 (yearMonth 필드 기준) */
export async function getVoucherPaymentsByYearMonth(orgId: string, yearMonth: string): Promise<VoucherPayment[]> {
  try {
    const q = query(
      collection(db, COL),
      where('orgId', '==', orgId),
      where('yearMonth', '==', yearMonth)
    );
    const snap = await getDocs(q);
    return snap.docs.map(d => fromDoc(d.id, d.data()));
  } catch (error) {
    logger.error('[voucherPayments] getVoucherPaymentsByYearMonth error:', error);
    throw error;
  }
}

export interface VoucherPaymentStats {
  /** 가장 이른 승인일시 (없으면 '-') */
  startDate: string;
  /** 가장 늦은 승인일시 (없으면 '-') */
  endDate: string;
  totalCount: number;
  uniqueBeneficiaries: number;
}

/**
 * 기관 전체 누적 통계.
 *
 * 기관의 voucherPayments 전체(수천 건)를 스캔하므로 호출부에서 캐싱해야 한다
 * (업로드 화면은 localCache 6시간 TTL 사용). 집계에 쓰는 필드는 approvedAt·beneficiaryName
 * 둘뿐이라 전체 문서를 스키마로 파싱하지 않고 필요한 값만 좁혀 읽는다 —
 * 수천 건에 Zod 를 통째로 돌리는 비용을 피하면서 `as` 캐스트 없이 런타임 타입을 확인한다.
 */
export async function getVoucherPaymentStats(orgId: string): Promise<VoucherPaymentStats> {
  try {
    const snap = await getDocs(query(collection(db, COL), where('orgId', '==', orgId)));

    const dates: string[] = [];
    const names = new Set<string>();
    for (const d of snap.docs) {
      const data: unknown = d.data();
      if (typeof data !== 'object' || data === null) continue;
      const record = data as Record<string, unknown>;
      if (typeof record.approvedAt === 'string' && record.approvedAt) dates.push(record.approvedAt);
      if (typeof record.beneficiaryName === 'string' && record.beneficiaryName) names.add(record.beneficiaryName);
    }
    dates.sort();

    return {
      startDate: dates[0] ?? '-',
      endDate: dates[dates.length - 1] ?? '-',
      totalCount: snap.size,
      uniqueBeneficiaries: names.size,
    };
  } catch (error) {
    logger.error('[voucherPayments] getVoucherPaymentStats error:', error);
    throw error;
  }
}

/** 지정한 문서들을 청크 배치로 삭제한다 (업로드 화면의 월별 일괄 삭제). */
export async function deleteVoucherPaymentsByIds(ids: string[]): Promise<number> {
  let deleted = 0;
  const totalChunks = Math.ceil(ids.length / UPLOAD_BATCH_SIZE);
  for (let i = 0; i < ids.length; i += UPLOAD_BATCH_SIZE) {
    const batch = writeBatch(db);
    for (const id of ids.slice(i, i + UPLOAD_BATCH_SIZE)) {
      batch.delete(doc(db, COL, id));
      deleted++;
    }
    logger.info(`[voucherPayments] deleteVoucherPaymentsByIds: 청크 ${Math.floor(i / UPLOAD_BATCH_SIZE) + 1}/${totalChunks} 커밋`);
    await batch.commit();
  }
  return deleted;
}

/**
 * 바우처 1건의 시간(시간 단위, 부호 없음).
 *
 * 새로 저장되는 문서는 정본(`totalMinutes`, 분)만 쓴다. `usedHours`(시간)는 2026-08-02
 * 파서 정규화 이전에 저장된 문서만 갖는 구버전 필드이고, 그 폴백을 여기서 흡수한다(ADR-0003).
 * 합계에 쓰지 말 것 — 결제구분(취소 제외·인정결제 차감)을 반영한 값은
 * `monthlyReportCalculations.computeVoucherHours` 다. 이 함수는 행 하나의 표시용이다.
 */
export function getVoucherHours(v: Pick<VoucherPayment, 'totalMinutes' | 'usedHours'>): number {
  return (v.totalMinutes || (v.usedHours ?? 0) * 60) / 60;
}

