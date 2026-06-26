import React, { useEffect, useMemo, useState } from 'react';
import { UserCheck, AlertCircle } from 'lucide-react';
import type { ActivityRecord } from '../../../../types/activityRecord';

export type DayAttendanceAction =
  | { type: 'absent'; reason: string }
  | { type: 'present'; arrival: string; departure: string }
  | { type: 'clear' };

interface Props {
  records: ActivityRecord[];
  selectedDate: string;
  selectedClient: string;
  onChange: (action: DayAttendanceAction) => Promise<void> | void;
}

const nowHHmm = () => {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};

/**
 * 관리자 개별 편집에서 하루 단위 출결(결석/등하원)을 구조화 입력한다.
 * 직원 모바일과 동일하게 timeSlot 없는 daily 레코드 1건으로 저장된다(status='absent' 결석 / 'completed' 등하원).
 * 저장은 onChange → useActivityRecordModal.handleDayAttendanceChange 가 담당.
 */
export function ActivityDailyAttendanceSection({ records, selectedDate, selectedClient, onChange }: Props) {
  // timeSlot 없는 하루 단위 레코드(직원 모바일/관리자 출결 입력)
  const daily = useMemo(
    () => records.find(r => r.date === selectedDate && r.beneficiaryId === selectedClient && !r.timeSlot && r.id),
    [records, selectedDate, selectedClient]
  );
  const isAbsentRecord = daily?.status === 'absent';

  const [attendance, setAttendance] = useState<'present' | 'absent'>(isAbsentRecord ? 'absent' : 'present');
  const [reason, setReason] = useState('');
  const [arrival, setArrival] = useState('');
  const [departure, setDeparture] = useState('');
  const [saving, setSaving] = useState(false);

  // 날짜/이용자/레코드가 바뀌면 폼을 현재 저장값으로 초기화
  useEffect(() => {
    setAttendance(isAbsentRecord ? 'absent' : 'present');
    setReason(isAbsentRecord ? (daily?.specialNote ?? '') : '');
    setArrival(isAbsentRecord ? '' : (daily?.startTime ?? ''));
    setDeparture(isAbsentRecord ? '' : (daily?.endTime ?? ''));
  }, [selectedDate, selectedClient, daily?.id, isAbsentRecord, daily?.specialNote, daily?.startTime, daily?.endTime]);

  const handleSave = async () => {
    setSaving(true);
    try {
      if (attendance === 'absent') {
        await onChange({ type: 'absent', reason: reason.trim() });
      } else {
        await onChange({ type: 'present', arrival, departure });
      }
    } finally {
      setSaving(false);
    }
  };

  const handleClear = async () => {
    setSaving(true);
    try {
      await onChange({ type: 'clear' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="card bg-sky-50 dark:bg-sky-900/10 shadow-sm border border-sky-200 dark:border-sky-800/30 rounded-xl overflow-hidden mt-6 mb-3">
      <div className="bg-sky-100/50 dark:bg-sky-900/20 border-b border-sky-200 dark:border-sky-800/30 px-3 py-2.5">
        <h3 className="font-bold text-sky-800 dark:text-sky-300 flex items-center gap-2">
          <UserCheck className="w-4 h-4" /> 출결 · 등하원
        </h3>
        <p className="text-xs text-sky-600 dark:text-sky-400/80 mt-1">
          결석 또는 등원·하원 시간을 입력하면 월간보고서·대시보드에 정확히 반영됩니다.
        </p>
      </div>

      <div className="p-3 space-y-3">
        {/* 출석/결석 토글 */}
        <div className="grid grid-cols-2 gap-2 p-1 bg-surface-100 dark:bg-surface-800 rounded-xl" role="group" aria-label="출결 상태 선택">
          {(['present', 'absent'] as const).map(opt => {
            const active = attendance === opt;
            const isAbsentOpt = opt === 'absent';
            return (
              <button
                key={opt}
                type="button"
                aria-pressed={active}
                onClick={() => setAttendance(opt)}
                className={`py-2 rounded-lg text-sm font-semibold transition-colors ${
                  active
                    ? isAbsentOpt
                      ? 'bg-amber-500 text-white shadow-sm'
                      : 'bg-white dark:bg-surface-900 text-primary-600 dark:text-primary-400 shadow-sm'
                    : 'text-surface-500 dark:text-surface-400 hover:text-surface-700 dark:hover:text-surface-200'
                }`}
              >
                {isAbsentOpt ? '결석' : '출석(등하원)'}
              </button>
            );
          })}
        </div>

        {attendance === 'absent' ? (
          <div>
            <label className="block text-sm font-semibold text-surface-700 dark:text-surface-300 mb-1.5">결석 사유</label>
            <textarea
              className="input w-full resize-y min-h-[72px] text-sm leading-relaxed bg-amber-50/60 dark:bg-amber-900/10"
              value={reason}
              onChange={e => setReason(e.target.value)}
              placeholder="결석 사유를 입력하세요. (예: 병결 — 감기, 가정 사정 등)"
              aria-label="결석 사유"
            />
          </div>
        ) : (
          <div className="flex flex-col sm:flex-row gap-3">
            {([
              { label: '🚌 등원 시간', value: arrival, set: setArrival, aria: '등원 시간' },
              { label: '🏠 하원 시간', value: departure, set: setDeparture, aria: '하원 시간' },
            ] as const).map(field => (
              <div key={field.aria} className="flex-1 min-w-0">
                <label className="block text-sm font-semibold text-surface-700 dark:text-surface-300 mb-1.5">
                  {field.label} <span className="text-surface-400 dark:text-surface-500 font-normal">(선택)</span>
                </label>
                <div className="flex gap-1.5">
                  <input
                    type="time"
                    className="input flex-1 min-w-0"
                    value={field.value}
                    onChange={e => field.set(e.target.value)}
                    aria-label={field.aria}
                  />
                  <button
                    type="button"
                    onClick={() => field.set(nowHHmm())}
                    className="shrink-0 px-3 rounded-lg text-sm font-semibold text-primary-600 dark:text-primary-400 bg-primary-50 dark:bg-primary-900/30 hover:bg-primary-100 dark:hover:bg-primary-900/50 transition-colors"
                  >
                    지금
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        <div className="flex items-center justify-between gap-2 pt-1">
          {daily ? (
            <button
              type="button"
              onClick={handleClear}
              disabled={saving}
              className="text-xs text-surface-500 dark:text-surface-400 hover:text-red-600 dark:hover:text-red-400 transition-colors disabled:opacity-50"
            >
              출결 기록 지우기
            </button>
          ) : (
            <span className="text-xs text-surface-400 flex items-center gap-1">
              <AlertCircle className="w-3.5 h-3.5" /> 아직 출결 기록이 없습니다.
            </span>
          )}
          <button
            type="button"
            onClick={handleSave}
            disabled={saving || (attendance === 'present' && !arrival && !departure)}
            className="btn btn-primary btn-sm disabled:opacity-50"
          >
            {saving ? '저장 중...' : attendance === 'absent' ? '결석 저장' : '등하원 저장'}
          </button>
        </div>
      </div>
    </div>
  );
}

export default React.memo(ActivityDailyAttendanceSection);
