/** 반 편성 타입 */
export interface Group {
  id: string;
  orgId: string;
  yearMonth: string;       // 'YYYY-MM'
  groupName: string;       // 'A', 'B', 'C', 'D', 'E' 또는 자유 입력
  beneficiaryIds: string[];
  staffIds: string[];
  planHoursReductionReason?: string; // 계획시간 축소 사유
  createdAt: string;
  updatedAt: string;
}

export type GroupFormData = Omit<Group, 'id' | 'orgId' | 'createdAt' | 'updatedAt'>;
