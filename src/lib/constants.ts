/**
 * 프로젝트 전역 상수
 * 여러 컴포넌트에서 공유하는 도메인 기본 상태 및 값을 한 곳에서 관리합니다.
 */

// 타임슬롯 기준
export const TIME_SLOTS = ['오전송영', '오전', '점심', '오후1', '오후2', '오후송영', '기타'] as const;
export type TimeSlot = typeof TIME_SLOTS[number];

// 프로그램 대분류 카테고리
export const PROGRAM_MAIN_CATEGORIES = ['내부', '외부', '협력', '송영', '기타'] as const;
export type ProgramMainCategory = typeof PROGRAM_MAIN_CATEGORIES[number];

// 활동 상태 한글 라벨
export const ACTIVITY_STATUS_LABEL = {
  planned: '예정',
  completed: '완료',
  absent: '결석',
  hidden: '숨김(삭제)',
  pending_review: '미승인/검토대기'
} as const;
export type ActivityStatus = keyof typeof ACTIVITY_STATUS_LABEL;
