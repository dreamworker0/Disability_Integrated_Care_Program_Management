import { z } from 'zod';

export const VoucherPaymentSchema = z.object({
  id: z.string(),
  orgId: z.string(),
  seq: z.number().catch(0),              // 순번
  approvedAt: z.string().catch(''),       // 승인일시 'YYYY-MM-DD HH:mm:ss'
  paymentType: z.string().catch(''),      // 결제구분: '정상결제' | '소급결제' | '승인취소' 등
  serviceType: z.string().catch(''),      // 사업유형
  beneficiaryName: z.string().catch(''),  // 대상자명
  headcount: z.string().catch(''),        // 대상자 인원 (예: '2인')
  staffName: z.string().catch(''),        // 제공인력명
  amount: z.number().catch(0),           // 총금액 (원)
  totalMinutes: z.number().catch(0),     // 총시간 (분)
  startTime: z.string().catch(''),        // 시작시간
  endTime: z.string().catch(''),          // 종료시간
  paymentMethod: z.string().catch(''),    // 결제방식 (예: '전용단말기')
  retroReason: z.string().nullish(), // 소급사유
  remarks: z.string().nullish(),     // (정상결제+소급결제)-승인취소-매입취소-인정결제 비고
  uploadedBy: z.string().catch(''),       // uid
  uploadedAt: z.string().catch(''),       // 업로드일시
});

/** 바우처 결제승인 타입 (엑셀 업로드 원본 컬럼과 동일) */
export type VoucherPayment = z.infer<typeof VoucherPaymentSchema>;

export const VoucherPaymentRowSchema = VoucherPaymentSchema.omit({
  id: true,
  orgId: true,
  uploadedBy: true,
  uploadedAt: true,
});

export type VoucherPaymentRow = z.infer<typeof VoucherPaymentRowSchema>;
