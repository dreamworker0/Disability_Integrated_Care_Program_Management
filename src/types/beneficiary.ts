/** 이용자(수급자) 타입 */
export interface Beneficiary {
  id: string;
  orgId: string;
  name: string;
  birthDate: string;       // 'YYYY-MM-DD'
  gender: '남' | '여';
  allottedHours: 132 | 176; // 월 수급시간
  disabilityType: string;  // '지적' | '자폐성' | '기타'
  group?: string;          // 기관에서 설정한 소속 반 (예: A, B, C)
  note?: string;
  registrationDate?: string; // 이용자 등록일자 'YYYY-MM-DD' (없으면 제한 없음)
  isActive: boolean;
  assignedStaffUids?: string[]; // 담당 직원(활동지원사) UID 목록
  dailyPlanTemplateId?: string; // 연결된 하루 계획틀 ID
  createdAt: string;
  updatedAt: string;
}

export type BeneficiaryFormData = Omit<Beneficiary, 'id' | 'orgId' | 'createdAt' | 'updatedAt'>;
