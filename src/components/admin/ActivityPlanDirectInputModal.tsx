import React, { useState, useEffect } from 'react';
import { format, eachDayOfInterval, isWeekend, startOfMonth, endOfMonth } from 'date-fns';
import { ko } from 'date-fns/locale';
import { X, Edit2, Loader2, Save, Trash2, Plus } from 'lucide-react';
import { TimeSlot, TIME_SLOTS, ActivityPlan } from '../../types/activityPlan';
import { uploadExcelActivityPlansBatch } from '../../lib/firestore/activityPlans';
import toast from 'react-hot-toast';

interface InputRow {
  id: string;
  date: string;
  group: string;
  timeSlot: TimeSlot | '';
  program: string;
}

interface ActivityPlanDirectInputModalProps {
  isOpen: boolean;
  onClose: () => void;
  allGroups: string[];
  programs: string[];
  holidays: Record<string, string>;
  organizationId: string;
  userId: string;
  onSuccess: () => void;
  existingPlans: ActivityPlan[];
  currentMonth: Date;
}

export default function ActivityPlanDirectInputModal({
  isOpen, onClose, allGroups, programs, holidays, organizationId, userId, onSuccess, existingPlans, currentMonth
}: ActivityPlanDirectInputModalProps) {
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [excludeWeekends, setExcludeWeekends] = useState(true);
  const [excludeHolidays, setExcludeHolidays] = useState(true);
  const [selectedGroups, setSelectedGroups] = useState<string[]>(allGroups);

  const [rows, setRows] = useState<InputRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [activeRowIndex, setActiveRowIndex] = useState<number>(0);
  const [activeColIndex, setActiveColIndex] = useState<number>(0);
  const [, setPastRows] = useState<InputRow[][]>([]);

  const pushHistory = (currentRows: InputRow[]) => {
    setPastRows(prev => [...prev, currentRows]);
  };

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        setPastRows(prev => {
          if (prev.length === 0) return prev;
          const lastState = prev[prev.length - 1];
          setRows(lastState);
          return prev.slice(0, -1);
        });
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen]);

  // isOpen될 때 currentMonth 기준으로 날짜 초기화
  useEffect(() => {
    if (isOpen) {
      setStartDate(format(startOfMonth(currentMonth), 'yyyy-MM-dd'));
      setEndDate(format(endOfMonth(currentMonth), 'yyyy-MM-dd'));
      setSelectedGroups(allGroups);
    }
  }, [isOpen, allGroups, currentMonth]);

  const handleGenerateRows = () => {
    if (!startDate || !endDate) {
      toast.error('시작일과 종료일을 입력해주세요.');
      return;
    }
    const start = new Date(startDate);
    const end = new Date(endDate);
    if (start > end) {
      toast.error('종료일이 시작일보다 빠를 수 없습니다.');
      return;
    }

    const days = eachDayOfInterval({ start, end });
    const newRows: InputRow[] = [];
    
    // 필수 시간대
    const REQUIRED_SLOTS: TimeSlot[] = ['오전송영', '오전', '점심', '오후1', '오후2', '오후송영'];

    // 반 → 날짜 → 시간대 순으로 행 생성
    const validDays = days.filter(day => {
      const dateStr = format(day, 'yyyy-MM-dd');
      if (excludeWeekends && isWeekend(day)) return false;
      if (excludeHolidays && holidays[dateStr]) return false;
      return true;
    });

    selectedGroups.forEach(group => {
      validDays.forEach(day => {
        const dateStr = format(day, 'yyyy-MM-dd');
        REQUIRED_SLOTS.forEach(slot => {
          const existingPlan = existingPlans.find(
            p => p.date === dateStr && p.group === group && p.timeSlot === slot
          );
          newRows.push({
            id: Math.random().toString(36).substring(2, 9),
            date: dateStr,
            group,
            timeSlot: slot,
            program: existingPlan?.program || ''
          });
        });
      });
    });

    if (newRows.length === 0) {
      toast.error('조건에 맞는 날짜가 없습니다.');
      return;
    }

    pushHistory(rows);
    setRows(newRows);
    toast.success(`${newRows.length}개의 입력 행이 생성되었습니다.`);
  };

  const handleAddRow = () => {
    pushHistory(rows);
    setRows([...rows, {
      id: Math.random().toString(36).substring(2, 9),
      date: format(new Date(), 'yyyy-MM-dd'),
      group: allGroups[0] || '',
      timeSlot: '오전',
      program: ''
    }]);
  };

  const handleRemoveRow = (id: string) => {
    pushHistory(rows);
    setRows(rows.filter(r => r.id !== id));
  };

  const handleChange = (id: string, field: keyof InputRow, value: string) => {
    setRows(rows.map(r => r.id === id ? { ...r, [field]: value } : r));
  };

  const handlePaste = (e: React.ClipboardEvent) => {
    const text = e.clipboardData.getData('text');
    if (!text) return;

    const clipRows = text.split(/\r?\n/).map(r => r.split('\t'));
    
    // 엑셀에서 복사 시 마지막에 생성되는 빈 줄 제거
    if (clipRows.length > 0 && clipRows[clipRows.length - 1].length === 1 && clipRows[clipRows.length - 1][0] === '') {
      clipRows.pop();
    }

    if (clipRows.length === 0) return;
    // 단일 셀 붙여넣기는 브라우저 기본 동작(텍스트 삽입)에 위임
    if (clipRows.length === 1 && clipRows[0].length === 1) return;

    e.preventDefault();
    pushHistory(rows);
    // React 불변성 유지를 위해 각 행 객체를 새로 복사
    const newRows = rows.map(r => ({ ...r }));
    let addedCount = 0;

    clipRows.forEach((clipRow, i) => {
      const targetIndex = activeRowIndex + i;
      while (targetIndex >= newRows.length) {
        newRows.push({
          id: Math.random().toString(36).substring(2, 9),
          date: format(new Date(), 'yyyy-MM-dd'),
          group: allGroups[0] || '',
          timeSlot: '오전',
          program: ''
        });
      }

      // 0: 날짜, 1: 반, 2: 시간대, 3: 프로그램명
      clipRow.forEach((cellValue, j) => {
        if (cellValue === undefined) return;
        const val = cellValue.trim();
        const targetCol = activeColIndex + j;

        if (targetCol === 0 && val) {
          newRows[targetIndex].date = val;
        } else if (targetCol === 1 && val) {
          newRows[targetIndex].group = val;
        } else if (targetCol === 2 && val) {
          newRows[targetIndex].timeSlot = val as TimeSlot;
        } else if (targetCol === 3) {
          newRows[targetIndex].program = val;
        }
      });
      addedCount++;
    });

    setRows(newRows);
    if (addedCount > 0) {
      toast.success(`${addedCount}개 행을 붙여넣었습니다.`);
    }
  };

  const handleSave = async () => {
    // 유효성 검사 (프로그램명이 비어있지 않은 것만 필터링)
    const validRows = rows.filter(r => r.date && r.group && r.timeSlot && r.program.trim());
    
    if (validRows.length === 0) {
      toast.error('저장할 유효한 데이터가 없습니다. 빈칸을 확인해주세요.');
      return;
    }

    try {
      setLoading(true);
      const plansToUpload = validRows.map(r => ({
        date: r.date,
        group: r.group,
        timeSlot: r.timeSlot as TimeSlot,
        program: r.program.trim()
      }));

      await uploadExcelActivityPlansBatch(organizationId, userId, plansToUpload);
      toast.success(`${plansToUpload.length}건의 일정이 일괄 저장되었습니다.`);
      onSuccess();
      onClose();
    } catch (err) {
      console.error(err);
      toast.error('일괄 저장 중 오류가 발생했습니다.');
    } finally {
      setLoading(false);
    }
  };

  const toggleGroup = (grp: string) => {
    if (selectedGroups.includes(grp)) {
      setSelectedGroups(selectedGroups.filter(g => g !== grp));
    } else {
      setSelectedGroups([...selectedGroups, grp]);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm animate-fade-in">
      <div className="bg-white dark:bg-surface-900 rounded-2xl shadow-xl w-full max-w-5xl overflow-hidden flex flex-col h-[90vh]">
        {/* Header */}
        <div className="px-6 py-4 bg-primary-600 flex items-center justify-between shrink-0">
          <h2 className="text-lg font-bold text-white flex items-center gap-2">
            <Edit2 className="w-5 h-5" />
            활동계획 일괄 직접 입력
          </h2>
          <button onClick={onClose} className="text-white/80 hover:text-white transition-colors">
            <X className="w-5 h-5" />
          </button>
        </div>
        
        {/* Body */}
        <div className="flex-1 flex flex-col p-6 overflow-hidden gap-4">
          
          {/* Controls */}
          <div className="bg-surface-50 dark:bg-surface-800 p-4 rounded-xl border border-surface-200 dark:border-surface-700 shrink-0 space-y-4">
            <div className="flex flex-wrap items-end gap-4">
              <div className="space-y-1.5">
                <label className="text-sm font-medium text-surface-700 dark:text-surface-300">기간 설정</label>
                <div className="flex items-center gap-2">
                  <input
                    type="date"
                    value={startDate}
                    onChange={(e) => setStartDate(e.target.value)}
                    className="input text-sm py-1.5 px-3 bg-white dark:bg-surface-900"
                  />
                  <span className="text-surface-500 font-medium">~</span>
                  <input
                    type="date"
                    value={endDate}
                    onChange={(e) => setEndDate(e.target.value)}
                    className="input text-sm py-1.5 px-3 bg-white dark:bg-surface-900"
                  />
                </div>
              </div>
              
              <div className="flex items-center gap-4 pb-1">
                <label className="flex items-center gap-2 text-sm text-surface-700 dark:text-surface-300 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={excludeWeekends}
                    onChange={(e) => setExcludeWeekends(e.target.checked)}
                    className="rounded border-surface-300 text-primary-600 focus:ring-primary-500 w-4 h-4"
                  />
                  <span>주말 제외</span>
                </label>
                <label className="flex items-center gap-2 text-sm text-surface-700 dark:text-surface-300 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={excludeHolidays}
                    onChange={(e) => setExcludeHolidays(e.target.checked)}
                    className="rounded border-surface-300 text-primary-600 focus:ring-primary-500 w-4 h-4"
                  />
                  <span>공휴일 제외</span>
                </label>
              </div>

              <div className="ml-auto">
                <button onClick={handleGenerateRows} className="btn btn-primary shadow-sm py-1.5">
                  입력 행 자동 생성
                </button>
              </div>
            </div>

            <div className="space-y-1.5 pt-2 border-t border-surface-200 dark:border-surface-700">
              <label className="text-sm font-medium text-surface-700 dark:text-surface-300">대상 반 선택</label>
              <div className="flex flex-wrap gap-2">
                {allGroups.map(grp => (
                  <button
                    key={grp}
                    onClick={() => toggleGroup(grp)}
                    className={`px-3 py-1 rounded-full text-sm font-medium transition-colors border ${
                      selectedGroups.includes(grp) 
                        ? 'bg-primary-100 dark:bg-primary-900/40 text-primary-700 dark:text-primary-300 border-primary-200 dark:border-primary-800' 
                        : 'bg-white dark:bg-surface-900 text-surface-500 border-surface-200 dark:border-surface-700 hover:bg-surface-100 dark:hover:bg-surface-800'
                    }`}
                  >
                    {grp}반
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Data Grid */}
          <div className="flex-1 overflow-auto rounded-xl border border-surface-200 dark:border-surface-700 bg-white dark:bg-surface-900 relative">
            <table className="w-full text-sm text-left relative" onPaste={handlePaste}>
              <thead className="sticky top-0 z-10 bg-surface-50 dark:bg-surface-800 text-surface-600 dark:text-surface-300 font-semibold border-b border-surface-200 dark:border-surface-700 shadow-sm">
                <tr>
                  <th className="px-4 py-3 w-12 text-center">No</th>
                  <th className="px-4 py-3 w-48">날짜</th>
                  <th className="px-4 py-3 w-32">반</th>
                  <th className="px-4 py-3 w-32">시간대</th>
                  <th className="px-4 py-3">프로그램명</th>
                  <th className="px-4 py-3 w-16 text-center">삭제</th>
                </tr>
              </thead>
              <tbody>
                {rows.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-12 text-center text-surface-500 dark:text-surface-400">
                      상단의 [입력 행 자동 생성] 버튼을 클릭하여 입력 칸을 만들어주세요.<br/>
                      또는 엑셀 내용을 붙여넣거나 [행 추가] 버튼으로 직접 추가할 수 있습니다.<br/>
                      <span className="text-xs text-surface-400 mt-2 block">(<strong>Ctrl + Z</strong>를 눌러 실행 취소가 가능합니다.)</span>
                    </td>
                  </tr>
                ) : (
                  (() => {
                    const uniqueDates = Array.from(new Set(rows.map(r => r.date)));
                    return rows.map((row, index) => {
                      const dateIndex = uniqueDates.indexOf(row.date);
                      const isEvenDate = dateIndex % 2 === 0;
                      // 날짜별로 배경색을 다르게 줍니다. 짝수 번째 날짜는 기본 배경, 홀수 번째 날짜는 약간 어두운 배경
                      const bgClass = isEvenDate ? 'bg-white dark:bg-surface-900' : 'bg-surface-50/80 dark:bg-surface-800/50';
                      
                      return (
                        <tr 
                          key={row.id} 
                          className={`border-b border-surface-200 dark:border-surface-700 hover:bg-primary-50/50 dark:hover:bg-primary-900/20 transition-colors ${bgClass}`}
                          onFocus={() => setActiveRowIndex(index)}
                        >
                          <td className="px-4 py-2 text-center text-surface-400">{index + 1}</td>
                          <td className="px-4 py-2">
                            <div className="flex items-center gap-1">
                              <input
                                type="date"
                                value={row.date}
                                onChange={e => handleChange(row.id, 'date', e.target.value)}
                                onFocus={() => setActiveColIndex(0)}
                                className="w-full bg-transparent border-0 focus:ring-0 p-1 text-sm rounded hover:bg-surface-100 dark:hover:bg-surface-800"
                              />
                              {row.date && (
                                <span className="text-xs text-surface-500 font-medium shrink-0 w-8">
                                  ({format(new Date(row.date), 'E', { locale: ko })})
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="px-4 py-2">
                            <select
                              value={row.group}
                              onChange={e => handleChange(row.id, 'group', e.target.value)}
                              onFocus={() => setActiveColIndex(1)}
                              className="w-full bg-transparent border-0 focus:ring-0 p-1 text-sm rounded hover:bg-surface-100 dark:hover:bg-surface-800"
                            >
                              <option value="" className="bg-white text-surface-900 dark:bg-surface-800 dark:text-surface-100">선택</option>
                              {allGroups.map(g => <option key={g} value={g} className="bg-white text-surface-900 dark:bg-surface-800 dark:text-surface-100">{g}</option>)}
                            </select>
                          </td>
                          <td className="px-4 py-2">
                            <select
                              value={row.timeSlot}
                              onChange={e => handleChange(row.id, 'timeSlot', e.target.value)}
                              onFocus={() => setActiveColIndex(2)}
                              className="w-full bg-transparent border-0 focus:ring-0 p-1 text-sm rounded hover:bg-surface-100 dark:hover:bg-surface-800"
                            >
                              <option value="" className="bg-white text-surface-900 dark:bg-surface-800 dark:text-surface-100">선택</option>
                              {TIME_SLOTS.map(s => <option key={s} value={s} className="bg-white text-surface-900 dark:bg-surface-800 dark:text-surface-100">{s}</option>)}
                            </select>
                          </td>
                          <td className="px-4 py-2">
                            <input
                              type="text"
                              value={row.program}
                              onChange={e => handleChange(row.id, 'program', e.target.value)}
                              onFocus={() => setActiveColIndex(3)}
                              placeholder="프로그램명 입력"
                              className="w-full bg-transparent border-0 focus:ring-0 p-1 text-sm rounded hover:bg-surface-100 dark:hover:bg-surface-800"
                              list="program-suggestions"
                            />
                          </td>
                          <td className="px-4 py-2 text-center">
                            <button
                              onClick={() => handleRemoveRow(row.id)}
                              className="p-1.5 text-red-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-900/30 rounded transition-colors"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </td>
                        </tr>
                      );
                    });
                  })()
                )}
              </tbody>
            </table>
            <datalist id="program-suggestions">
              {programs.map(p => <option key={p} value={p} />)}
            </datalist>
          </div>

          <div className="flex justify-start">
            <button
              onClick={handleAddRow}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-sm font-medium text-surface-600 dark:text-surface-300 hover:bg-surface-100 dark:hover:bg-surface-800 rounded-lg transition-colors"
            >
              <Plus className="w-4 h-4" />
              행 추가
            </button>
          </div>

        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-surface-100 dark:border-surface-800 bg-surface-50 dark:bg-surface-800/30 flex justify-end gap-3 shrink-0">
          <div className="mr-auto text-sm text-amber-600 dark:text-amber-400 font-medium flex items-center">
            ※ 빈 칸이 있는 행은 저장 시 무시됩니다.
          </div>
          <button onClick={onClose} className="btn btn-outline" disabled={loading}>
            닫기
          </button>
          <button onClick={handleSave} className="btn btn-primary" disabled={loading || rows.length === 0}>
            {loading ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : <Save className="w-4 h-4 mr-2" />}
            {loading ? '저장 중...' : '일괄 저장'}
          </button>
        </div>
      </div>
    </div>
  );
}
