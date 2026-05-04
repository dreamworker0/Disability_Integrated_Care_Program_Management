export interface ClassMatching {
  id: string;
  organizationId: string;
  yearMonth: string; // 'YYYY-MM'
  group: string;
  beneficiaryId: string;
  staffId: string;
  reasonForReducedHours?: string;
  authorName?: string;
  createdAt?: string;
}
