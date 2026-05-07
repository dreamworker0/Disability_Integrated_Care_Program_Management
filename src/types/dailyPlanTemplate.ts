/** 하루 계획틀 타입 */

/** 계획틀의 개별 시간 슬롯 */
export interface DailyPlanTemplateSlot {
  id: string;
  name: string;       // 슬롯 이름 (예: 오전송영, 오전, 점심)
  startTime: string;  // 'HH:mm'
  endTime: string;    // 'HH:mm'
}

/** 하루 계획틀 단일 문서 */
export interface DailyPlanTemplate {
  id: string;
  orgId: string;
  label: string;                    // 계획틀 이름 (예: 기본형, 오전반, 단시간형)
  slots: DailyPlanTemplateSlot[];   // 시간 슬롯 목록
  createdAt: string;
  updatedAt: string;
}

export type DailyPlanTemplateFormData = Omit<DailyPlanTemplate, 'id' | 'orgId' | 'createdAt' | 'updatedAt'>;
