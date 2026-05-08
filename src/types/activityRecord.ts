/** 실제 활동기록 타입 */
export interface ActivityRecord {
  id: string;
  orgId: string;
  beneficiaryId: string;    // 이용자 ID
  beneficiaryName: string;  // 비정규화 (조회 성능)
  date: string;             // 'YYYY-MM-DD'
  timeSlot?: string;        // 오전/오후 등
  startTime?: string;       // 'HH:mm'
  endTime?: string;         // 'HH:mm'
  programCategory: string;  // 프로그램 소분류 (또는 활동 유형)
  activityNote?: string;     // 활동기록 내용 (선택적)
  supportContent: string;   // 제공 서비스 내용 (필수)
  bodyTemp?: string;        // 체온
  specialNote?: string;     // 특이사항
  substituteStaffId?: string;
  substituteStaffName?: string;
  arrivalTime?: string;       // 등원 시간 'HH:mm' (하루 기준, 송영과 독립)
  departureTime?: string;     // 하원 시간 'HH:mm' (하루 기준, 송영과 독립)
  activityContent?: string;   // 하루 전체 활동 내용 요약
  observationNote?: string;   // 이용자 관찰 기록
  paymentApproved: boolean; // 결제승인 여부
  paymentModified: boolean; // 결제수정(소급) 여부
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  status?: 'completed' | 'hidden' | 'pending_review'; // 상태 (기록 완료, 숨김 처리, 또는 직원 등록 후 관리자 검토 대기)
}

export type ActivityRecordFormData = Omit<
  ActivityRecord,
  'id' | 'orgId' | 'createdBy' | 'createdAt' | 'updatedAt'
>;
