/**
 * 직원 화면(TodayDashboard)에서 저장하는 활동 일지의 상태값.
 *
 * firestore.rules 는 메뉴 쓰기 권한이 없는 작성자 경로에서 결과 상태를
 * 없음/'pending_review'/'absent' 로만 허용한다. 'completed' 는 관리자 확인
 * (confirmActivityRecord)으로만 되는 값이고, 월간 활동 기록지는 completed 만
 * 실적으로 센다 — 직원이 바로 completed 로 만들면 검토 없이 확정 실적이 된다.
 *
 * 그래서 편집할 때도 기존 상태를 유지하지 않고 항상 이 값을 보낸다. 관리자가 이미
 * 확인한(completed) 기록을 직원이 고치면 다시 확인 대기로 돌아간다 — 상태를 빼고
 * 보내면 completed 가 그대로 남아 규칙에 permission-denied 로 막힌다.
 */
export type EmployeeRecordStatus = 'absent' | 'pending_review';

export function employeeRecordStatus(attendance: 'present' | 'absent'): EmployeeRecordStatus {
  return attendance === 'absent' ? 'absent' : 'pending_review';
}
