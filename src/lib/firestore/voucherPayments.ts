import {
  collection, getDocs, doc, writeBatch, query, where, serverTimestamp
} from 'firebase/firestore';
import { db } from '../firebase';
import type { VoucherPayment, VoucherPaymentRow } from '../../types/voucherPayment';
import { VoucherPaymentSchema, VoucherPaymentRowSchema } from '../../types/voucherPayment';
import { type VoucherRow, getRowYearMonth } from '../../utils/voucherParserUtils';
import { logger } from '../logger';
import { createDocParser } from './parseDoc';

const COL = 'voucherPayments';
const BATCH_LIMIT = 450; // Firestore writeBatch 상한(500) 여유
const UPLOAD_BATCH_SIZE = 250; // 미리보기 업로드 청크 크기(기존 모달 동작 유지)

// 모든 필드 변환·검증·폴백(Timestamp→ISO, 엑셀 시리얼 처리 등)은 VoucherPaymentSchema 가 담당한다.
const fromDoc = createDocParser(VoucherPaymentSchema, 'VoucherPayment');

/** 엑셀 업로드: 행 배열을 검증 후 청크 배치로 일괄 저장 */
export async function uploadVoucherPayments(
  orgId: string, uid: string, rows: VoucherPaymentRow[]
): Promise<number> {
  // 각 행을 스키마로 정규화·검증(엑셀 시리얼/타입 보정 포함)한 뒤 저장한다.
  const validRows = rows.map((row) => {
    const parsed = VoucherPaymentRowSchema.safeParse(row);
    return parsed.success ? parsed.data : null;
  }).filter((r): r is VoucherPaymentRow => r !== null);

  const skipped = rows.length - validRows.length;
  if (skipped > 0) {
    logger.warn(`[voucherPayments] uploadVoucherPayments: ${skipped}건 검증 실패로 제외됨`);
  }

  const now = serverTimestamp();
  let count = 0;
  for (let i = 0; i < validRows.length; i += BATCH_LIMIT) {
    const batch = writeBatch(db);
    for (const row of validRows.slice(i, i + BATCH_LIMIT)) {
      batch.set(doc(collection(db, COL)), {
        ...row,
        orgId,
        uploadedBy: uid,
        uploadedAt: now,
      });
      count++;
    }
    await batch.commit();
  }
  return count;
}

/**
 * 엑셀 미리보기 행(VoucherRow)을 청크 배치로 저장한다.
 *
 * ADR-0003 정규화(2026-08-02) 이후 `VoucherRow` 는 정본과 같은 필드명·단위를 쓰므로,
 * 여기가 **파서 출력 → 정본 형상의 단일 변환 지점**이다. 각 행을 `VoucherPaymentRowSchema`
 * 로 검증·정규화한 뒤 저장한다(엑셀 시리얼·문자열 숫자 보정 포함).
 *
 * `uploadedBy`(사용자 이름)·`createdAt` 은 기존 업로드 모달 동작을 그대로 보존한다 —
 * uid + `uploadedAt` 을 쓰는 `uploadVoucherPayments` 와는 필드가 다르다.
 */
export async function saveVoucherRows(
  orgId: string,
  rows: VoucherRow[],
  opts: { uploadedBy: string; fallbackYearMonth: string }
): Promise<number> {
  let count = 0;
  const totalChunks = Math.ceil(rows.length / UPLOAD_BATCH_SIZE);
  for (let i = 0; i < rows.length; i += UPLOAD_BATCH_SIZE) {
    const batch = writeBatch(db);
    for (const row of rows.slice(i, i + UPLOAD_BATCH_SIZE)) {
      // 행별 yearMonth 는 정규화 전 원본 행에서 계산한다(approvedAt/startTime 기준).
      const yearMonth = getRowYearMonth(row, opts.fallbackYearMonth);
      // 스키마로 정규화 — 실패해도 렌더/저장이 죽지 않게 catch 폴백이 걸린 스키마다.
      const parsed = VoucherPaymentRowSchema.safeParse(row);
      if (!parsed.success) {
        logger.warn('[voucherPayments] saveVoucherRows: 행 검증 실패로 제외됨', parsed.error.issues);
        continue;
      }
      // 정규화된 행을 먼저 펼치고 서버 확정 필드로 덮어쓴다 — 행에 orgId/yearMonth 등이
      // 섞여 들어와도 조직 격리 필드를 위조할 수 없게 한다(교차 조직 오염 방어).
      batch.set(doc(collection(db, COL)), {
        ...parsed.data,
        orgId,
        yearMonth,
        uploadedBy: opts.uploadedBy,
        createdAt: serverTimestamp(),
      });
      count++;
    }
    logger.info(`[voucherPayments] saveVoucherRows: 청크 ${Math.floor(i / UPLOAD_BATCH_SIZE) + 1}/${totalChunks} 커밋`);
    await batch.commit();
  }
  return count;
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
 * 저장 형상이 두 갈래다 — `uploadVoucherPayments` 는 정본(`totalMinutes`, 분)으로 쓰고,
 * `saveVoucherRows` 는 파서 중간 구조(`usedHours`, 시간)를 그대로 펼쳐 쓴다(ADR-0003).
 * UI 가 그 차이를 알 필요가 없도록 여기서 흡수한다. 결제구분 부호까지 반영한 값이
 * 필요하면 `monthlyReportCalculations.computeVoucherHours` 를 쓴다.
 */
export function getVoucherHours(v: Pick<VoucherPayment, 'totalMinutes' | 'usedHours'>): number {
  return (v.totalMinutes || (v.usedHours ?? 0) * 60) / 60;
}

