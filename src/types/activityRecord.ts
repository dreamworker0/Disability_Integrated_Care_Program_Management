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
  paymentApproved: boolean; // 결제승인 여부
  paymentModified: boolean; // 결제수정(소급) 여부
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  status?: 'completed' | 'hidden'; // 상태 (기록 완료 또는 숨김 처리)
}

export type ActivityRecordFormData = Omit<
  ActivityRecord,
  'id' | 'orgId' | 'createdBy' | 'createdAt' | 'updatedAt'
>;
