import type { ActivityRecordFormData } from '../../types/activityRecord';

/**
 * 활동기록 일괄 업로드 엑셀의 [상태] 열에 쓸 수 있는 값.
 * - 완료: 그 시간대를 실제로 진행 (기본값)
 * - 결석: 그 날 하루 전체 결석
 * - 미참여: 계획에는 있으나 그 시간대는 진행하지 않음 (늦은 등원·조퇴 등) → 기록지에서 그 슬롯 제거
 */
export const BULK_STATUS_ABSENT = '결석';
export const BULK_STATUS_NOT_PARTICIPATED = '미참여';
export const BULK_UPLOAD_STATUSES = ['완료', BULK_STATUS_ABSENT, BULK_STATUS_NOT_PARTICIPATED];

/** 엑셀 한 행을 이용자·직원 매칭까지 끝낸 중간 표현 */
export interface BulkRecordRow {
  beneficiaryId: string;
  beneficiaryName: string;
  /** 'YYYY-MM-DD' */
  date: string;
  timeSlot: string;
  /** 그 시간대에 실제 진행한 프로그램명 (없으면 '') */
  program: string;
  /** 'HH:mm' — 비우면 출력 시 계획 시간이 적용된다 */
  startTime: string;
  endTime: string;
  /** 상태='결석' */
  isAbsent: boolean;
  /** 상태='미참여' */
  isNotParticipated: boolean;
  /** 대체인력 — 등록 직원으로 매칭된 ID (', ' 결합, 없으면 null) */
  subId: string | null;
  /** 대체인력 표기 이름 (등록 직원은 등록명, 미등록은 적힌 이름 그대로) */
  subName: string | null;
  /** 특이사항 (같은 날 여러 행에 있으면 합쳐서 하루 단위로 저장) */
  note: string;
}

/**
 * 엑셀 행들을 (날짜 + 이용자)로 묶어 출력 모델에 맞는 활동기록으로 변환한다. (순수 함수)
 *
 * - 결석일: `status: 'absent'` 1건 (사유는 specialNote) → 하루 전체 결석 처리
 * - 미참여 슬롯: `status: 'hidden'` 기록 → 계획에 있던 슬롯을 기록지·시간 계산에서 제외한다.
 *   기록이 아예 없으면 계획값이 그대로 표시되므로("미변경"), 슬롯을 없애려면 이 기록이 반드시
 *   필요하다. (일별 편집화면의 슬롯 삭제와 같은 표현 — ActivityRestoreSection 으로 되살릴 수 있다)
 * - 그 외: 슬롯별 `status: 'completed'` 기록 + 하루 종합 특이사항은 '기타' 기록의 activityNote
 *
 * 엑셀 행 순서를 보존한다(같은 날 안에서도 행 순서 유지).
 */
export function buildActivityRecordsFromBulkRows(rows: BulkRecordRow[]): ActivityRecordFormData[] {
  const groups = new Map<string, BulkRecordRow[]>();
  rows.forEach(r => {
    const key = `${r.date}__${r.beneficiaryId}`;
    const arr = groups.get(key) || [];
    arr.push(r);
    groups.set(key, arr);
  });

  const records: ActivityRecordFormData[] = [];

  for (const group of groups.values()) {
    const first = group[0];
    const notes = Array.from(new Set(group.map(r => r.note).filter(Boolean)));
    const noteText = notes.join(' / ');
    const dayAbsent = group.some(r => r.isAbsent);

    if (dayAbsent) {
      records.push({
        beneficiaryId: first.beneficiaryId,
        beneficiaryName: first.beneficiaryName,
        date: first.date,
        timeSlot: '기타',
        programCategory: '',
        supportContent: '',
        specialNote: noteText || '결석',
        status: 'absent',
        paymentApproved: false,
        paymentModified: false,
      });
      continue;
    }

    group.forEach(r => {
      // 미참여 → 프로그램명이 남아 있어도 무시하고 그 슬롯을 숨긴다 (상태가 우선).
      // 시간도 비워 둔다: hidden 은 어차피 시간 계산에서 제외되고, 남겨두면 복원 시 오해를 준다.
      if (r.isNotParticipated) {
        records.push({
          beneficiaryId: r.beneficiaryId,
          beneficiaryName: r.beneficiaryName,
          date: r.date,
          timeSlot: r.timeSlot,
          programCategory: '',
          supportContent: '',
          startTime: '',
          endTime: '',
          status: 'hidden',
          paymentApproved: false,
          paymentModified: false,
        });
        return;
      }
      if (!r.program) return;
      records.push({
        beneficiaryId: r.beneficiaryId,
        beneficiaryName: r.beneficiaryName,
        date: r.date,
        timeSlot: r.timeSlot,
        programCategory: r.program,
        supportContent: '',
        // 시간을 비우면 출력 시 계획(활동계획) 시간이 자동 적용됨
        startTime: r.startTime || null,
        endTime: r.endTime || null,
        substituteStaffId: r.subId,
        substituteStaffName: r.subName,
        status: 'completed',
        paymentApproved: false,
        paymentModified: false,
      });
    });

    // 하루 종합 특이사항 → '기타' 기록의 activityNote (출력지 특이사항 칸)
    if (noteText) {
      records.push({
        beneficiaryId: first.beneficiaryId,
        beneficiaryName: first.beneficiaryName,
        date: first.date,
        timeSlot: '기타',
        programCategory: '',
        supportContent: '',
        activityNote: noteText,
        status: 'completed',
        paymentApproved: false,
        paymentModified: false,
      });
    }
  }

  return records;
}
