/** 활동계획 타입 (집단 프로그램 및 1:1 활동지원 겸용) */
export interface ActivityPlan {
  id: string;
  orgId: string;
  date: string;         // 'YYYY-MM-DD'
  
  // -- (집단) 주간활동/방과후활동 등의 경우 --
  group?: string;        // 반 이름 (예: 'A')
  program?: string;      // 프로그램 소분류명
  programId?: string;   // 연결된 프로그램 ID (선택)
  timeSlot?: string; // 하루 계획틀에 지정된 항목 이름 (예: 오전송영, 점심, 커스텀이름 등)

  // -- (1:1) 활동지원서비스의 경우 --
  staffUid?: string;           // 담당 활동지원사 UID
  beneficiaryId?: string;      // 담당 당사자 ID
  startTime?: string;          // 'HH:mm'
  endTime?: string;            // 'HH:mm'
  activityType?: string;       // 활동 유형 (신체, 가사, 사회, 기타 등)

  // -- 활동기록(실적 입력) 필드 --
  clientId?: string;            // 이용자 ID (기록 입력 시)
  clientName?: string;          // 이용자 이름
  status?: 'planned' | 'completed' | 'absent' | 'hidden'; // 기록 상태
  programCategory?: string;     // 프로그램 분류 (내부/외부/결석/송영/귀가/기타)
  substituteStaffUid?: string;  // 대체인력 UID
  substituteStaffName?: string; // 대체인력 이름
  recordDetail?: string;        // 활동내용 및 세부프로그램
  note?: string;                // 특이사항
  planTitle?: string;           // 계획 제목 (구버전 호환)

  createdBy: string;    // uid
  createdAt: string;
  updatedAt: string;
}

export type ActivityPlanFormData = Omit<ActivityPlan, 'id' | 'orgId' | 'createdBy' | 'createdAt' | 'updatedAt'>;

export const TIME_SLOTS = ['오전송영', '오전', '점심', '오후1', '오후2', '오후송영', '기타']; // 기본값, 실제 UI에서는 기관 설정의 dailyPlanTemplate을 사용
export type TimeSlot = string;
