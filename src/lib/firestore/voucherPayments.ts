import {
  collection, getDocs, addDoc, query, where, orderBy, serverTimestamp, Timestamp
} from 'firebase/firestore';
import { db } from '../firebase';
import type { VoucherPayment, VoucherPaymentRow } from '../../types/voucherPayment';

const COL = 'voucherPayments';

function toDate(v: Timestamp | string | undefined): string {
  if (!v) return '';
  if (v instanceof Timestamp) return v.toDate().toISOString();
  return v;
}

function fromDoc(id: string, data: Record<string, unknown>): VoucherPayment {
  return {
    id,
    orgId: data.orgId as string,
    seq: data.seq as number,
    approvedAt: data.approvedAt as string,
    paymentType: data.paymentType as string,
    serviceType: data.serviceType as string,
    beneficiaryName: data.beneficiaryName as string,
    headcount: data.headcount as string,
    staffName: data.staffName as string,
    amount: data.amount as number,
    usedHours: data.usedHours as number | undefined,
    totalMinutes: data.totalMinutes as number,
    startTime: data.startTime as string,
    endTime: data.endTime as string,
    paymentMethod: data.paymentMethod as string,
    retroReason: data.retroReason as string | undefined,
    remarks: data.remarks as string | undefined,
    uploadedBy: data.uploadedBy as string,
    uploadedAt: toDate(data.uploadedAt as Timestamp),
  };
}

/** 월별 바우처 결제 조회 */
export async function getVoucherPaymentsByMonth(orgId: string, yearMonth: string): Promise<VoucherPayment[]> {
  const q = query(
    collection(db, COL),
    where('orgId', '==', orgId),
    where('approvedAt', '>=', `${yearMonth}-01`),
    where('approvedAt', '<=', `${yearMonth}-31 23:59:59`),
    orderBy('approvedAt')
  );
  const snap = await getDocs(q);
  return snap.docs.map(d => fromDoc(d.id, d.data()));
}

/** 엑셀 업로드: 행 배열을 일괄 저장 */
export async function uploadVoucherPayments(
  orgId: string, uid: string, rows: VoucherPaymentRow[]
): Promise<number> {
  const now = serverTimestamp();
  let count = 0;
  for (const row of rows) {
    await addDoc(collection(db, COL), {
      ...row,
      orgId,
      uploadedBy: uid,
      uploadedAt: now,
    });
    count++;
  }
  return count;
}
