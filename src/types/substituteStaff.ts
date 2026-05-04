/** 대체인력 타입 */
export interface SubstituteStaff {
  id: string;
  orgId: string;
  yearMonth: string;          // 'YYYY-MM'
  date: string;               // 'YYYY-MM-DD' (대체 발생일)
  originalStaffId: string;    // 원래 제공인력 ID
  originalStaffName: string;
  substituteStaffId: string;  // 대체 인력 ID
  substituteStaffName: string;
  reason?: string;            // 대체 사유
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export type SubstituteStaffFormData = Omit<SubstituteStaff, 'id' | 'orgId' | 'createdBy' | 'createdAt' | 'updatedAt'>;
