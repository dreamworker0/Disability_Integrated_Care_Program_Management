import { z } from 'zod';
import { dateStringOrTimestamp } from '../schemas/common';

export const VoucherPaymentSchema = z.object({
  id: z.string().catch(''),
  orgId: z.string().catch(''),
  seq: z.coerce.number().catch(0),              // 순번
  approvedAt: z.union([z.string(), z.number()]).transform(v => String(v)).catch(''),  // 승인일시 'YYYY-MM-DD HH:mm:ss' (엑셀 시리얼 숫자 또는 문자열)
  paymentType: z.string().catch(''),      // 결제구분: '정상결제' | '소급결제' | '승인취소' 등
  // 서비스유형: '통합돌봄' | '인정결제' 등. 월간보고서의 인정결제 판정이 이 값을 본다
  // (monthlyReportCalculations.computeVoucherHours). 사업유형은 아래 businessType 이 별개 열이다 —
  // 2026-08-02 까지 이 주석이 '사업유형'으로 잘못 적혀 있었다(ADR-0003).
  serviceType: z.string().catch(''),
  // 아래 세 선택 필드도 다른 필드처럼 필드 단위 폴백을 둔다. 폴백이 없으면 비문자열 값(숫자 셀 등) 하나가
  // 스키마 전체를 실패시켜, 읽기(createDocParser)에서는 금액·시간까지 0 인 기본값 문서로, 업로드
  // (normalizeRows)에서는 행 제외로 이어졌다(2026-11 외부 평가 P1).
  businessType: z.string().nullish().catch(null),     // 사업유형 (엑셀 '사업유형' 열, 서비스유형과 별개)
  beneficiaryName: z.string().catch(''),  // 대상자명
  headcount: z.string().catch(''),        // 대상자 인원 (예: '2인')
  staffName: z.string().catch(''),        // 제공인력명
  amount: z.coerce.number().catch(0),           // 총금액 (원)
  totalMinutes: z.coerce.number().catch(0),     // 총시간 (분) — 정본 단위
  // 구버전 호환용(시간 단위). 2026-08-02 파서 정규화 이후 새로 쓰이지 않는다 —
  // 그 이전에 저장된 문서만 이 필드를 갖는다. getVoucherHours 가 폴백으로 흡수한다.
  usedHours: z.coerce.number().catch(0).optional(),
  startTime: z.union([z.string(), z.number()]).transform(v => String(v)).catch(''),  // 시작시간 (엑셀 시리얼 숫자 또는 문자열)
  endTime: z.union([z.string(), z.number()]).transform(v => String(v)).catch(''),    // 종료시간
  paymentMethod: z.string().catch(''),    // 결제방식 (예: '전용단말기')
  retroReason: z.string().nullish().catch(null), // 소급사유
  remarks: z.string().nullish().catch(null),     // (정상결제+소급결제)-승인취소-매입취소-인정결제 비고
  uploadedBy: z.string().catch(''),       // uid
  uploadedAt: dateStringOrTimestamp.catch(''),       // 업로드일시 (Timestamp/문자열 모두 허용)
  yearMonth: z.string().optional().catch(undefined), // 'YYYY-MM' (업로드 시 행별로 계산되어 저장됨)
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
