import { format, isSameMonth, isSameDay } from 'date-fns';
import { ko } from 'date-fns/locale';
import { ChevronLeft, ChevronRight, Calendar as CalendarIcon, Trash2 } from 'lucide-react';
import type { ActivityPlan } from '../../../types/activityPlan';
import type { ClassMatching } from '../../../types/classMatching';
import type { DailyPlanTemplate } from '../../../types/dailyPlanTemplate';
import type { Beneficiary } from '../../../types/beneficiary';
import ErrorBoundary from '../../common/ErrorBoundary';

interface ActivityPlanCalendarProps {
  currentMonth: Date;
  setCurrentMonth: (date: Date) => void;
  viewType: 'month' | 'week' | 'day';
  setViewType: (view: 'month' | 'week' | 'day') => void;
  filterTypes: string[];
  toggleFilter: (id: string) => void;
  handlePrevMonth: () => void;
  handleNextMonth: () => void;
  displayDays: Date[];
  orgSettings: { excludeWeekends?: boolean; excludeHolidays?: boolean; [key: string]: unknown };
  loading: boolean;
  holidays: Record<string, string>;
  allGroups: string[];
  getPlansForDay: (date: Date) => ActivityPlan[];
  classMatchings: ClassMatching[];
  REQUIRED_SLOTS: string[];
  dailyPlanTemplatesData: DailyPlanTemplate[];
  beneficiaries: Beneficiary[];
  handleGroupClick: (e: React.MouseEvent, date: Date, group: string) => void;
  handleEditPlan: (e: React.MouseEvent, plan: ActivityPlan) => void;
  handleDeletePlan: (e: React.MouseEvent, id: string) => void;
  getStaffName: (uid?: string) => string;
}

export default function ActivityPlanCalendar({
  currentMonth, setCurrentMonth, viewType, setViewType, filterTypes, toggleFilter,
  handlePrevMonth, handleNextMonth, displayDays, orgSettings, loading,
  holidays, allGroups, getPlansForDay, classMatchings, REQUIRED_SLOTS,
  dailyPlanTemplatesData, beneficiaries, handleGroupClick, handleEditPlan,
  handleDeletePlan, getStaffName
}: ActivityPlanCalendarProps) {
  
  const WEEKDAYS = orgSettings.excludeWeekends ? ['월', '화', '수', '목', '금'] : ['일', '월', '화', '수', '목', '금', '토'];
  const gridColsClass = orgSettings.excludeWeekends ? 'grid-cols-5' : 'grid-cols-7';
  const colsCount = orgSettings.excludeWeekends ? 5 : 7;

  return (
    <ErrorBoundary fallback={<div className="glass-card p-6 text-center text-red-500 dark:text-red-400">달력 화면을 표시하는 중 문제가 발생했습니다.</div>}>
      {/* 상단 통합 제어 영역 (필터 + 날짜 + 뷰 모드) */}
      <div className="flex flex-col sm:flex-row justify-between items-center gap-4 bg-white dark:bg-surface-900 p-3 rounded-2xl border border-surface-200 dark:border-surface-700 shadow-sm mb-4">
        {/* 왼쪽: 상태 필터 영역 */}
        <div className="flex flex-1 justify-start items-center gap-3 overflow-x-auto w-full sm:w-auto">
          <div className="flex items-center gap-2 shrink-0">
            {[
              { id: 'all', label: '전체' },
              { id: 'complete', label: '계획완료' },
              { id: 'incomplete', label: '계획미완료' },
              { id: 'unentered', label: '계획미입력' },
            ].map(f => (
              <button
                key={f.id}
                onClick={() => toggleFilter(f.id)}
                className={`whitespace-nowrap px-3 py-1.5 rounded-full text-sm font-medium transition-colors border ${
                  filterTypes.includes(f.id)
                    ? 'border-primary-500 bg-primary-50 text-primary-700 dark:bg-primary-900/20 dark:border-primary-500 dark:text-primary-300 shadow-sm' 
                    : 'border-surface-200 dark:border-surface-700 bg-white dark:bg-surface-800 hover:bg-surface-50 dark:hover:bg-surface-700 text-surface-600 dark:text-surface-400'
                }`}
              >
                {f.id !== 'all' && (
                  <span className={`inline-block w-2 h-2 rounded-full mr-2 ${
                    f.id === 'complete' ? 'bg-green-500' : f.id === 'incomplete' ? 'bg-red-500' : 'bg-surface-400'
                  }`}></span>
                )}
                {f.label}
              </button>
            ))}
          </div>
        </div>

        {/* 중앙: 날짜 네비게이션 */}
        <div className="flex justify-center shrink-0">
          <div className="flex items-center gap-2 w-full sm:w-auto bg-surface-50 dark:bg-surface-800/50 p-1.5 rounded-xl shadow-sm border border-surface-200 dark:border-surface-700 shrink-0">
            <button onClick={handlePrevMonth} className="p-1.5 hover:bg-surface-200 dark:hover:bg-surface-700 rounded-lg transition-colors">
              <ChevronLeft className="w-5 h-5 text-surface-600 dark:text-surface-300" />
            </button>
            <span className="text-sm font-bold w-32 text-center text-surface-900 dark:text-surface-100 flex items-center justify-center gap-1">
              <CalendarIcon className="w-4 h-4 text-surface-400" />
              {viewType === 'month' ? format(currentMonth, 'yyyy년 M월') : viewType === 'week' ? format(currentMonth, 'M월 w주차') : format(currentMonth, 'M월 d일')}
            </span>
            <button onClick={handleNextMonth} className="p-1.5 hover:bg-surface-200 dark:hover:bg-surface-700 rounded-lg transition-colors">
              <ChevronRight className="w-5 h-5 text-surface-600 dark:text-surface-300" />
            </button>
          </div>
        </div>

        {/* 오른쪽: 뷰어 제어 버튼 */}
        <div className="flex flex-1 justify-end w-full sm:w-auto shrink-0">
          <div className="flex items-center gap-2">
            <div className="flex items-center bg-surface-100 dark:bg-surface-800 p-1 rounded-xl shadow-sm border border-surface-200 dark:border-surface-700 w-full sm:w-auto shrink-0">
              {[
                { id: 'month', label: '월' },
                { id: 'week', label: '주' },
              ].map(v => (
                <button
                  key={v.id}
                  onClick={() => setViewType(v.id as 'month' | 'week' | 'day')}
                  className={`flex-1 sm:flex-none px-4 py-1.5 text-sm font-medium rounded-lg transition-colors ${
                    viewType === v.id 
                      ? 'bg-white dark:bg-surface-700 shadow-sm text-primary-600 dark:text-primary-400' 
                      : 'text-surface-500 dark:text-surface-400 hover:text-surface-700 dark:hover:text-surface-300'
                  }`}
                >
                  {v.label}
                </button>
              ))}
            </div>
            <button
              onClick={() => {
                setCurrentMonth(new Date());
                if (viewType === 'day') setViewType('month');
              }}
              className="px-4 py-2 text-sm font-medium rounded-xl transition-colors bg-white dark:bg-surface-800 border border-surface-200 dark:border-surface-700 text-surface-600 dark:text-surface-400 hover:bg-surface-50 dark:hover:bg-surface-700 shadow-sm shrink-0"
            >
              오늘
            </button>
          </div>
        </div>
      </div>

      <div className="card p-0 overflow-hidden shadow-sm border border-surface-200 dark:border-surface-700 rounded-2xl">
        {/* Calendar Header */}
        {viewType !== 'day' ? (
          <div className={`grid ${gridColsClass} border-b border-surface-200 dark:border-surface-700 bg-surface-100/50 dark:bg-surface-800/50`}>
            {WEEKDAYS.map((day, idx) => (
              <div key={day} className={`p-3 text-center text-sm font-semibold border-surface-200 dark:border-surface-700 ${idx !== colsCount - 1 ? 'border-r' : ''} ${day === '일' ? 'text-red-500' : day === '토' ? 'text-blue-500' : 'text-surface-600 dark:text-surface-400'}`}>
                {day}
              </div>
            ))}
          </div>
        ) : (
          <div className="border-b border-surface-200 dark:border-surface-700 bg-surface-100/50 dark:bg-surface-800/50 p-3 text-center text-sm font-semibold text-surface-600 dark:text-surface-400">
            {format(currentMonth, 'M월 d일 (E)', { locale: ko })}
          </div>
        )}

        {/* Calendar Grid */}
        <div className={`grid ${viewType === 'day' ? 'grid-cols-1' : gridColsClass} auto-rows-[minmax(120px,auto)] relative bg-surface-200 dark:bg-surface-700 gap-[1px]`}>
          {loading && (
            <div className="absolute inset-0 bg-white/50 dark:bg-surface-900/50 z-10 flex items-center justify-center backdrop-blur-sm">
              <span className="animate-spin text-primary-500 text-3xl">⏳</span>
            </div>
          )}
          {displayDays.map((day) => {
            const isCurrentMonth = isSameMonth(day, currentMonth);
            const isToday = isSameDay(day, new Date());
            const dayPlans = getPlansForDay(day);
            const dateStr = format(day, 'yyyy-MM-dd');
            const isHoliday = !!holidays[dateStr];

            return (
              <div 
                key={day.toString()} 
                className={`
                  min-h-[120px] p-2 transition-all duration-200 relative group
                  ${!isCurrentMonth 
                    ? 'bg-surface-50/50 dark:bg-surface-900/50 opacity-50' 
                    : 'bg-white dark:bg-surface-900'}
                `}
              >
                <div className="flex justify-between items-start mb-1">
                  <span className={`
                    text-sm font-medium w-7 h-7 flex items-center justify-center rounded-full
                    ${isToday 
                      ? (isHoliday || day.getDay() === 0 ? 'bg-red-500 text-white shadow-sm' : 'bg-primary-500 text-white shadow-sm')
                      : isHoliday || day.getDay() === 0 ? 'text-red-500' : 
                      day.getDay() === 6 ? 'text-blue-500' : 
                      'text-surface-700 dark:text-surface-300'
                    }
                    ${!isCurrentMonth && !isToday ? 'opacity-40' : dayPlans.length === 0 && !isToday && !isHoliday && day.getDay() !== 0 ? 'opacity-60' : ''}
                  `} title={isHoliday ? holidays[dateStr] : undefined}>
                    {format(day, 'd')}
                  </span>
                </div>

                <div className="flex flex-col gap-1.5 mt-2">
                  {/* 반별 뱃지 (O/X) */}
                  {!(orgSettings.excludeHolidays && isHoliday) && allGroups.length > 0 && (
                    <div className="flex flex-wrap gap-1">
                      {allGroups.map(grp => {
                        const groupPlans = dayPlans.filter(p => p.group === grp);
                        
                        const isUnentered = groupPlans.length === 0;
                        let hasMissing = true;
                        let isOk = false;
                        let isIncomplete = false;

                        if (!isUnentered) {
                          const members = classMatchings.filter(m => m.group === grp);
                          
                          if (members.length === 0) {
                            const counts: Record<string, number> = {};
                            REQUIRED_SLOTS.forEach((s: string) => counts[s] = 0);
                            groupPlans.forEach(p => { if (p.timeSlot && counts[p.timeSlot] !== undefined) counts[p.timeSlot]++; });
                            
                            hasMissing = REQUIRED_SLOTS.length === 0 ? true : REQUIRED_SLOTS.some((s: string) => counts[s] === 0);
                            isOk = REQUIRED_SLOTS.length > 0 && !hasMissing;
                          } else {
                            isOk = true;
                            const legacyPlans = groupPlans.filter(p => !p.beneficiaryId);
                            
                            for (const m of members) {
                              const b = beneficiaries.find(x => x.id === m.beneficiaryId);
                              const tmpl = dailyPlanTemplatesData.find(t => t.id === b?.dailyPlanTemplateId);
                              const requiredSlotsForUser = tmpl ? tmpl.slots.map(s => s.name) : REQUIRED_SLOTS;
                              
                              if (requiredSlotsForUser.length === 0) {
                                isOk = false;
                                break;
                              }
                              
                              const userPlans = groupPlans.filter(p => p.beneficiaryId === m.beneficiaryId);
                              const plansToCheck = userPlans.length > 0 ? userPlans : legacyPlans;
                              
                              const counts: Record<string, number> = {};
                              requiredSlotsForUser.forEach((s: string) => counts[s] = 0);
                              plansToCheck.forEach(p => { if (p.timeSlot && counts[p.timeSlot] !== undefined) counts[p.timeSlot]++; });
                              
                              const uMissing = requiredSlotsForUser.some((s: string) => counts[s] === 0);
                              
                              if (uMissing) {
                                isOk = false;
                                break;
                              }
                            }
                          }
                          isIncomplete = !isOk;
                        }

                        if (!filterTypes.includes('all')) {
                          if (isOk && !filterTypes.includes('complete')) return null;
                          if (isIncomplete && !filterTypes.includes('incomplete')) return null;
                          if (isUnentered && !filterTypes.includes('unentered')) return null;
                        }

                        if (isUnentered) {
                          return (
                            <div key={grp} onClick={(e) => handleGroupClick(e, day, grp)} className="text-[10px] px-1.5 py-0.5 rounded bg-surface-100 dark:bg-surface-800 text-surface-400 dark:text-surface-500 cursor-pointer hover:bg-surface-200 dark:hover:bg-surface-700 flex items-center gap-1 transition-colors border border-transparent">
                              <span>{grp}</span>
                              <span className="font-normal">-</span>
                            </div>
                          );
                        }
                        
                        return (
                          <div key={grp} onClick={(e) => handleGroupClick(e, day, grp)} className={`text-[10px] px-1.5 py-0.5 rounded cursor-pointer font-bold flex items-center gap-1 transition-colors border ${isOk ? 'bg-green-50 dark:bg-green-900/20 text-green-700 dark:text-green-400 border-green-200 dark:border-green-800/50 hover:bg-green-100 dark:hover:bg-green-900/40' : 'bg-red-50 dark:bg-red-900/20 text-red-700 dark:text-red-400 border-red-200 dark:border-red-800/50 hover:bg-red-100 dark:hover:bg-red-900/40'}`}>
                            <span>{grp}</span>
                            <span>{isOk ? 'O' : 'X'}</span>
                          </div>
                        );
                      })}
                    </div>
                  )}
                  
                  {/* 1:1 일정 */}
                  {dayPlans.filter(p => !p.group).map(plan => {
                    const ben = beneficiaries.find(b => b.id === plan.beneficiaryId);
                    return (
                      <div 
                        key={plan.id}
                        onClick={(e) => handleEditPlan(e, plan)}
                        className="text-[10px] p-1.5 rounded-md border truncate cursor-pointer transition-colors bg-primary-50 dark:bg-primary-900/30 text-primary-700 dark:text-primary-300 border-primary-100 dark:border-primary-800/50 hover:bg-primary-100 dark:hover:bg-primary-800/50 flex flex-col relative group"
                        title={`${plan.startTime}~${plan.endTime} ${ben?.name} - ${plan.activityType} | 담당: ${getStaffName(plan.staffUid ?? undefined)}`}
                      >
                        <div className="font-semibold flex justify-between items-center">
                          <span>{plan.startTime}</span>
                          <button 
                            onClick={(e) => handleDeletePlan(e, plan.id)}
                            className="opacity-0 group-hover:opacity-100 p-0.5 text-red-500 hover:bg-red-100 dark:hover:bg-red-900/50 rounded absolute right-1 top-1 z-10 bg-white/80 dark:bg-surface-900/80"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                        <div className="truncate font-medium">{getStaffName(plan.staffUid ?? undefined)}</div>
                        <div className="truncate opacity-90">{ben?.name || '미지정'} ({plan.activityType})</div>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </ErrorBoundary>
  );
}
