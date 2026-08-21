import { describe, it, expect } from 'vitest';
import {
  buildActivityRecordsFromBulkRows,
  BULK_UPLOAD_STATUSES,
  type BulkRecordRow,
} from '../../lib/excel/activityRecordBulkRows';
import { ActivityRecordFormDataSchema } from '../../schemas/activityRecord';

const BEN = { id: 'ben-1', name: '이용자1' };

const row = (over: Partial<BulkRecordRow>): BulkRecordRow => ({
  beneficiaryId: BEN.id,
  beneficiaryName: BEN.name,
  date: '2026-07-06',
  timeSlot: '오전',
  program: '',
  startTime: '',
  endTime: '',
  isAbsent: false,
  isNotParticipated: false,
  subIds: [],
  subNames: [],
  subOverrides: [],
  note: '',
  ...over,
});

describe('buildActivityRecordsFromBulkRows', () => {
  it('상태 목록에 완료·결석·미참여가 포함된다', () => {
    expect(BULK_UPLOAD_STATUSES).toEqual(['완료', '결석', '미참여']);
  });

  it('프로그램이 있는 행은 완료 기록으로, 시간은 비우면 null(계획 시간 적용)로 만든다', () => {
    const records = buildActivityRecordsFromBulkRows([
      row({ timeSlot: '오전', program: '등원 및 일정 소개', startTime: '12:05', endTime: '12:30' }),
      row({ timeSlot: '오후1', program: '실내순환운동' }),
    ]);

    expect(records).toHaveLength(2);
    expect(records[0]).toMatchObject({
      timeSlot: '오전', programCategory: '등원 및 일정 소개',
      startTime: '12:05', endTime: '12:30', status: 'completed',
    });
    expect(records[1]).toMatchObject({ timeSlot: '오후1', startTime: null, endTime: null });
  });

  it('프로그램·특이사항이 모두 빈 행은 기록을 만들지 않는다 (건드리지 않음)', () => {
    const records = buildActivityRecordsFromBulkRows([
      row({ timeSlot: '오전' }),
      row({ timeSlot: '점심' }),
    ]);
    expect(records).toHaveLength(0);
  });

  // 늦은 등원 사례: 계획은 오전 음악활동 / 점심 이었으나 실제로는 오후에 등원 →
  // 오전·점심은 진행하지 않음. 프로그램 칸만 비우면 그 슬롯에 계획값이 그대로 남는다.
  it('미참여 슬롯은 hidden 기록을 만들어 계획 슬롯을 제거한다', () => {
    const records = buildActivityRecordsFromBulkRows([
      row({ timeSlot: '오후1', program: '실내순환운동', startTime: '13:05', endTime: '14:30' }),
      row({ timeSlot: '오전', isNotParticipated: true }),
      row({ timeSlot: '점심', isNotParticipated: true }),
    ]);

    expect(records).toHaveLength(3);
    // 엑셀 행 순서 보존
    expect(records.map(r => r.timeSlot)).toEqual(['오후1', '오전', '점심']);
    expect(records[1]).toMatchObject({
      timeSlot: '오전', status: 'hidden', programCategory: '', startTime: '', endTime: '',
    });
    expect(records[2]).toMatchObject({ timeSlot: '점심', status: 'hidden', programCategory: '' });
  });

  it('미참여인데 프로그램명이 남아 있으면 상태가 우선한다 (프로그램 무시)', () => {
    const records = buildActivityRecordsFromBulkRows([
      row({ timeSlot: '오전', program: '음악활동', isNotParticipated: true, startTime: '10:30', endTime: '11:30' }),
    ]);

    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({ status: 'hidden', programCategory: '', startTime: '', endTime: '' });
  });

  it('미참여 행의 특이사항은 하루 종합 특이사항으로 살린다', () => {
    const records = buildActivityRecordsFromBulkRows([
      row({ timeSlot: '오전', isNotParticipated: true, note: '늦은 등원' }),
    ]);

    expect(records).toHaveLength(2);
    expect(records[0]).toMatchObject({ timeSlot: '오전', status: 'hidden' });
    expect(records[1]).toMatchObject({ timeSlot: '기타', activityNote: '늦은 등원', status: 'completed' });
  });

  it('결석이 있는 날은 미참여·완료 행을 무시하고 결석 1건만 만든다', () => {
    const records = buildActivityRecordsFromBulkRows([
      row({ timeSlot: '오전', program: '음악활동' }),
      row({ timeSlot: '점심', isNotParticipated: true }),
      row({ timeSlot: '오후1', isAbsent: true, note: '병원 진료' }),
    ]);

    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({ timeSlot: '기타', status: 'absent', specialNote: '병원 진료' });
  });

  it('날짜·이용자별로 따로 묶는다', () => {
    const records = buildActivityRecordsFromBulkRows([
      row({ date: '2026-07-06', timeSlot: '오전', isNotParticipated: true }),
      row({ date: '2026-07-07', timeSlot: '오전', program: '산책활동' }),
      row({ beneficiaryId: 'ben-2', beneficiaryName: '이용자2', timeSlot: '오전', isNotParticipated: true }),
    ]);

    expect(records).toHaveLength(3);
    expect(records.map(r => [r.date, r.beneficiaryId, r.status])).toEqual([
      ['2026-07-06', 'ben-1', 'hidden'],
      ['2026-07-07', 'ben-1', 'completed'],
      ['2026-07-06', 'ben-2', 'hidden'],
    ]);
  });

  // 기록지(computeDailyRow)·읽기전용 화면·편집기의 서비스제공자 칸은 모두 '기타'(일일)
  // 기록의 대체인력만 읽는다 — 슬롯 기록에만 저장하면 어디에도 표시되지 않는다.
  it('대체인력은 슬롯 기록과 하루(기타) 기록에 모두 저장한다', () => {
    const records = buildActivityRecordsFromBulkRows([
      row({ timeSlot: '오전', program: '음악활동', subIds: ['staff-1'], subNames: ['직원1'] }),
      row({ timeSlot: '점심', isNotParticipated: true }),
    ]);

    expect(records).toHaveLength(3);
    expect(records[0]).toMatchObject({ substituteStaffId: 'staff-1', substituteStaffName: '직원1' });
    expect(records[2]).toMatchObject({
      timeSlot: '기타', substituteStaffId: 'staff-1', substituteStaffName: '직원1',
    });
  });

  it('특이사항이 없어도 대체인력만 있으면 하루(기타) 기록을 만든다', () => {
    const records = buildActivityRecordsFromBulkRows([
      row({ timeSlot: '오전', program: '음악활동', subIds: ['staff-1'], subNames: ['직원1'] }),
    ]);

    expect(records).toHaveLength(2);
    expect(records[1]).toMatchObject({ timeSlot: '기타', activityNote: null, substituteStaffId: 'staff-1' });
  });

  it('대체인력이 없으면 하루(기타) 기록을 만들지 않는다', () => {
    const records = buildActivityRecordsFromBulkRows([
      row({ timeSlot: '오전', program: '음악활동' }),
    ]);

    expect(records).toHaveLength(1);
    expect(records[0].timeSlot).toBe('오전');
  });

  // 미등록 이름을 substituteStaffName 에 두면 편집기에서 체크박스를 건드리는 순간
  // ID 기준으로 이름이 다시 만들어지면서 지워진다 → override 필드에 따로 담는다.
  it('미등록 대체인력 이름은 하루 기록의 override 필드로 저장한다', () => {
    const records = buildActivityRecordsFromBulkRows([
      row({ timeSlot: '오전', program: '음악활동', subOverrides: ['퇴사자'] }),
    ]);

    expect(records).toHaveLength(2);
    // 슬롯 기록은 표기용 — 등록명·미등록명을 한 칸에 합쳐 둔다
    expect(records[0]).toMatchObject({ substituteStaffId: null, substituteStaffName: '퇴사자' });
    expect(records[1]).toMatchObject({
      timeSlot: '기타', substituteStaffName: null, substituteStaffNameOverride: '퇴사자',
    });
  });

  it('등록 직원과 미등록 이름이 섞이면 ID·등록명·override 를 각각 나눠 담는다', () => {
    const records = buildActivityRecordsFromBulkRows([
      row({ timeSlot: '오전', program: '음악활동', subIds: ['staff-1'], subNames: ['직원1'], subOverrides: ['퇴사자'] }),
    ]);

    expect(records[0]).toMatchObject({ substituteStaffId: 'staff-1', substituteStaffName: '직원1, 퇴사자' });
    expect(records[1]).toMatchObject({
      timeSlot: '기타',
      substituteStaffId: 'staff-1',
      substituteStaffName: '직원1',
      substituteStaffNameOverride: '퇴사자',
    });
  });

  it('하루 대체인력은 그날 여러 행의 합집합이다 (중복 제거)', () => {
    const records = buildActivityRecordsFromBulkRows([
      row({ timeSlot: '오전', program: '음악활동', subIds: ['staff-1'], subNames: ['직원1'] }),
      row({ timeSlot: '오후1', program: '산책활동', subIds: ['staff-1', 'staff-2'], subNames: ['직원1', '직원2'] }),
    ]);

    const daily = records.find(r => r.timeSlot === '기타');
    expect(daily).toMatchObject({
      substituteStaffId: 'staff-1, staff-2',
      substituteStaffName: '직원1, 직원2',
    });
  });

  // Firestore 는 undefined 값을 거부한다(ignoreUndefinedProperties 미설정). 필드를 늘리다가
  // 값 없는 키를 넣으면 업로드가 런타임에서만 깨지므로, 실제 쓰기 경로의 파싱으로 확인한다.
  it('업로드 페이로드에 undefined 값이 없다', () => {
    const cases: BulkRecordRow[][] = [
      [row({ timeSlot: '오전', program: '음악활동', subIds: ['staff-1'], subNames: ['직원1'] })],
      [row({ timeSlot: '오전', program: '음악활동', subOverrides: ['퇴사자'] })],
      [row({ timeSlot: '오전', isNotParticipated: true })],
      [row({ timeSlot: '오전', isAbsent: true, note: '병원 진료', subIds: ['staff-1'], subNames: ['직원1'] })],
      [row({ timeSlot: '오전', note: '메모' })],
    ];
    for (const rows of cases) {
      const records = buildActivityRecordsFromBulkRows(rows);
      expect(records.length).toBeGreaterThan(0);
      for (const r of records) {
        const parsed = ActivityRecordFormDataSchema.parse(r);
        expect(Object.entries(parsed).filter(([, v]) => v === undefined).map(([k]) => k)).toEqual([]);
      }
    }
  });

  it('결석일 기록에도 그날 대체인력을 저장한다', () => {
    const records = buildActivityRecordsFromBulkRows([
      row({ timeSlot: '오전', isAbsent: true, note: '병원 진료', subIds: ['staff-1'], subNames: ['직원1'] }),
    ]);

    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({
      status: 'absent', substituteStaffId: 'staff-1', substituteStaffName: '직원1',
    });
  });
});
