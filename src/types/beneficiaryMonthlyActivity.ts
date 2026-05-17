/** 당사자 월별 활동 정보 (월별 × 당사자 조합으로 독립 저장) */
export interface BeneficiaryMonthlyActivity {
  /** Firestore 문서 ID */
  id: string;
  /** 기관 ID */
  orgId: string;
  /** 당사자 ID */
  beneficiaryId: string;
  /** "YYYY-MM" 형식 */
  yearMonth: string;
  /** 하루 계획틀 템플릿 ID (선택) */
  dailyPlanTemplateId?: string;
  /** 특이사항 (선택) */
  note?: string;
  /** 계획시간 축소 사유 (선택) */
  reducedHoursReason?: string;
  /** 시비(시 추가급여) 적용 여부 (선택, 기본값: false) */
  cityHoursEnabled?: boolean;
  /** 마지막 수정 일시 */
  updatedAt: string;
}

/** 저장 시 사용하는 폼 데이터 타입 (id, orgId, beneficiaryId, yearMonth 제외) */
export interface BeneficiaryMonthlyActivityFormData {
  dailyPlanTemplateId?: string;
  note?: string;
  reducedHoursReason?: string;
  /** 시비(시 추가급여) 적용 여부 */
  cityHoursEnabled?: boolean;
}
