/** 바우처 결제승인 타입 (엑셀 업로드 원본 컬럼과 동일) */
export interface VoucherPayment {
  id: string;
  orgId: string;
  seq: number;              // 순번
  approvedAt: string;       // 승인일시 'YYYY-MM-DD HH:mm:ss'
  paymentType: string;      // 결제구분: '정상결제' | '소급결제' | '승인취소' 등
  serviceType: string;      // 사업유형
  beneficiaryName: string;  // 대상자명
  headcount: string;        // 대상자 인원 (예: '2인')
  staffName: string;        // 제공인력명
  amount: number;           // 총금액 (원)
  totalMinutes: number;     // 총시간 (분)
  startTime: string;        // 시작시간
  endTime: string;          // 종료시간
  paymentMethod: string;    // 결제방식 (예: '전용단말기')
  retroReason?: string;     // 소급사유
  remarks?: string;         // (정상결제+소급결제)-승인취소-매입취소-인정결제 비고
  uploadedBy: string;       // uid
  uploadedAt: string;       // 업로드일시
}

export type VoucherPaymentRow = Omit<VoucherPayment, 'id' | 'orgId' | 'uploadedBy' | 'uploadedAt'>;
