export interface ClassMatching {
  id: string;
  organizationId: string;
  yearMonth: string; // 'YYYY-MM'
  group: string;
  beneficiaryId: string;
  staffId: string;       // 하위 호환용 (첫 번째 담당인력)
  staffIds?: string[];   // 복수 담당인력 목록
  reasonForReducedHours?: string;
  authorName?: string;
  createdAt?: string;
}
