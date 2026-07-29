/**
 * 프로젝트 전역 상수
 * 여러 컴포넌트에서 공유하는 도메인 기본 상태 및 값을 한 곳에서 관리합니다.
 */

// 타임슬롯 기준
export const TIME_SLOTS = ['오전송영', '오전', '점심', '오후1', '오후2', '오후송영', '기타'] as const;
export type TimeSlot = typeof TIME_SLOTS[number];

// 일괄 입력/업로드 모달의 기본 타임슬롯 (TIME_SLOTS 에서 '기타' 제외한 6개)
export const DEFAULT_TIME_SLOTS: string[] = ['오전송영', '오전', '점심', '오후1', '오후2', '오후송영'];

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

// 기관 자진 탈퇴 사유 카테고리 (코드 → 라벨)
// 기관관리자 탈퇴 화면 select 및 슈퍼관리자 통계 표시에서 공유
export const ORG_WITHDRAWAL_REASONS = {
  service_inconvenience: '서비스 이용 불편',
  org_closed: '기관 폐업/사업 종료',
  moved_to_other: '타 서비스로 이전',
  temporary_stop: '일시 중단 (추후 재이용)',
  etc: '기타',
} as const;
export type OrgWithdrawalReason = keyof typeof ORG_WITHDRAWAL_REASONS;

// 코드에 해당하는 라벨을 안전하게 반환 (미등록 코드는 코드 원문 또는 '기타')
export const getWithdrawalReasonLabel = (reason?: string): string => {
  if (!reason) return ORG_WITHDRAWAL_REASONS.etc;
  return (ORG_WITHDRAWAL_REASONS as Record<string, string>)[reason] ?? reason;
};

// 기관 신청 반려 사유 (코드 → 라벨)
//
// ⚠️ 이 라벨은 신청자에게 알림톡(UJ_8528)으로 **그대로 발송된다.** 문구를 고칠 때는
// functions/src/api/sendRejectionAlimtalk.ts 의 REJECTION_REASON_LABELS 도 함께 고쳐야 한다
// (서버가 발송 문구를 조립하고, 이 맵은 화면 표시·미리보기용이다).
// 항목은 autoApproveOrgApplication 의 자동 승인 조건(기관명 일치·고유번호·비영리·중복)에서
// 그대로 뒤집어 만든 것이다.
export const ORG_REJECTION_REASONS = {
  document_mismatch: '증빙서류의 기관명이 신청 정보와 일치하지 않습니다.',
  document_unclear: '증빙서류를 확인할 수 없습니다. (사본이 불명확하거나 일부가 누락됨)',
  not_nonprofit: '비영리 기관으로 확인되지 않았습니다.',
  duplicate: '이미 등록된 기관입니다. (중복 신청)',
  invalid_contact: '신청자 정보 또는 연락처를 확인할 수 없습니다.',
  etc: '기타 사유',
} as const;
export type OrgRejectionReason = keyof typeof ORG_REJECTION_REASONS;

export const getRejectionReasonLabel = (reason?: string): string => {
  if (!reason) return ORG_REJECTION_REASONS.etc;
  return (ORG_REJECTION_REASONS as Record<string, string>)[reason] ?? reason;
};
