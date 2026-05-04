import { useState, useEffect, useRef } from 'react';
import { useAuth } from '../../hooks/useAuth';
import { 
  format, addMonths, subMonths, startOfMonth, endOfMonth, 
  startOfWeek, endOfWeek, eachDayOfInterval, isSameMonth, isSameDay
} from 'date-fns';
import { ko } from 'date-fns/locale';
import { FileSpreadsheet, ChevronLeft, ChevronRight, UserPlus, FileText } from 'lucide-react';
import { getActivityPlansByMonth } from '../../lib/firestore/activityPlans';
import { getBeneficiaries } from '../../lib/firestore/beneficiaries';
import { getOrganizationMembers } from '../../lib/firestore/users';
import { getCustomHolidays } from '../../lib/firestore';
import { getClassMatchings } from '../../lib/firestore/classMatchings';
import { fetchPublicHolidays } from '../../lib/holidayApi';
import type { ActivityPlan } from '../../types/activityPlan';
import type { Beneficiary } from '../../types/beneficiary';
import type { User as AppUser } from '../../types/user';
import type { ClassMatching } from '../../types/classMatching';
import toast from 'react-hot-toast';
import ActivityRecordModal from './ActivityRecordModal';

const REQUIRED_SLOTS = ['오전송영', '오전', '점심', '오후1', '오후2', '오후송영'];
const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'];

export default function ActivityRecordManager() {
  const { userData } = useAuth();
  
  const [currentMonth, setCurrentMonth] = useState(new Date());
  const [plans, setPlans] = useState<ActivityPlan[]>([]);
  const [beneficiaries, setBeneficiaries] = useState<Beneficiary[]>([]);
  const [classMatchings, setClassMatchings] = useState<ClassMatching[]>([]);
  const [employees, setEmployees] = useState<AppUser[]>([]);
  const [holidays, setHolidays] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(false);

  // 기록 입력 모달
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [selectedDate, setSelectedDate] = useState('');
  const [selectedClient, setSelectedClient] = useState('');

  // 이용자 선택 팝오버
  const [popoverDate, setPopoverDate] = useState<string | null>(null);
  const [popoverAnchor, setPopoverAnchor] = useState<{ top: number; left: number } | null>(null);
  const popoverRef = useRef<HTMLDivElement>(null);

  const fetchData = async () => {
    if (!userData?.organizationId) return;
    try {
      setLoading(true);
      const yearMonth = format(currentMonth, 'yyyy-MM');
      const planData = await getActivityPlansByMonth(userData.organizationId, yearMonth);
      
      const benData = await getBeneficiaries(userData.organizationId);
      setBeneficiaries(benData.filter(b => b.isActive));

      const matchingData = await getClassMatchings(userData.organizationId, yearMonth);
      setClassMatchings(matchingData);

      const empData = await getOrganizationMembers(userData.organizationId);
      setEmployees((empData as unknown as AppUser[]).filter(e => !e.disabledAt));

      const year = currentMonth.getFullYear();
      const [publicHolidays, customHolidays] = await Promise.all([
        fetchPublicHolidays(year),
        getCustomHolidays(userData.organizationId)
      ]);
      
      const holidayMap: Record<string, string> = { ...publicHolidays };
      customHolidays.forEach((h) => { holidayMap[h.date] = h.name; });
      setHolidays(holidayMap);

      planData.sort((a, b) => {
        if (a.startTime !== b.startTime) return (a.startTime || '').localeCompare(b.startTime || '');
        return (a.timeSlot || '').localeCompare(b.timeSlot || '');
      });

      setPlans(planData);
    } catch (error) {
      console.error('Error fetching data:', error);
      toast.error('데이터를 불러오지 못했습니다.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentMonth, userData?.organizationId]);

  // 팝오버 외부 클릭 시 닫기
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (popoverRef.current && !popoverRef.current.contains(e.target as Node)) {
        setPopoverDate(null);
      }
    };
    if (popoverDate) document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [popoverDate]);

  const handlePrevMonth = () => setCurrentMonth(subMonths(currentMonth, 1));
  const handleNextMonth = () => setCurrentMonth(addMonths(currentMonth, 1));

  const startDay = startOfWeek(startOfMonth(currentMonth), { weekStartsOn: 0 });
  const endDay = endOfWeek(endOfMonth(currentMonth), { weekStartsOn: 0 });
  const days = eachDayOfInterval({ start: startDay, end: endDay });

  const getPlansForDay = (dateStr: string) => plans.filter(p => p.date === dateStr);

  // 반별 매칭된 이용자 목록 (메모이즈 없이 단순 계산)
  const matchedBeneficiaryIds = new Set(classMatchings.filter(m => m.group).map(m => m.beneficiaryId));
  const activeClients = beneficiaries.filter(b => matchedBeneficiaryIds.has(b.id));

  const getUserGroup = (clientId: string) => {
    return classMatchings.find(m => m.beneficiaryId === clientId)?.group;
  };

  const getCompletionCount = (clientId: string, dayPlans: ActivityPlan[]) => {
    let completedCount = 0;
    let totalWithPlan = 0;
    const userGroup = getUserGroup(clientId);
    
    REQUIRED_SLOTS.forEach(slot => {
      const record = dayPlans.find(p => p.timeSlot === slot && p.clientId === clientId);
      const groupPlan = dayPlans.find(p => p.timeSlot === slot && p.group === userGroup && !p.clientId);

      if (record || groupPlan) {
        totalWithPlan++;
      }
      if (record?.status === 'completed') {
        completedCount++;
      }
    });

    return { completedCount, totalWithPlan };
  };

  const openModal = (dateStr: string, clientId: string) => {
    setSelectedDate(dateStr);
    setSelectedClient(clientId);
    setPopoverDate(null);
    setIsModalOpen(true);
  };

  // 빈 셀 클릭 → 팝오버 표시 (이미 기록 있는 이용자 제외한 나머지 선택)
  const handleCellClick = (e: React.MouseEvent<HTMLDivElement>, dateStr: string) => {
    // 버튼 클릭이면 무시 (이미 openModal 처리됨)
    if ((e.target as HTMLElement).closest('button')) return;
    
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    setPopoverDate(dateStr);
    setPopoverAnchor({ top: rect.bottom + window.scrollY + 4, left: rect.left + window.scrollX });
  };

  return (
    <div className="space-y-6 animate-fade-in">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 relative">
        <div className="sm:w-1/3">
          <h1 className="text-2xl font-bold text-surface-900 dark:text-surface-50 flex items-center gap-2">
            <FileSpreadsheet className="w-6 h-6 text-primary-500" />
            활동기록 관리
          </h1>
          <p className="text-sm text-surface-500 dark:text-surface-400 mt-1">
            기록이 있는 이용자만 표시됩니다. 빈 날짜를 클릭해 이용자를 추가하세요.
          </p>
        </div>

        <div className="flex items-center justify-center gap-4 w-full sm:w-auto bg-surface-50 dark:bg-surface-800/50 p-2 rounded-xl sm:absolute sm:left-1/2 sm:-translate-x-1/2">
          <button onClick={handlePrevMonth} className="p-2 hover:bg-surface-200 dark:hover:bg-surface-700 rounded-lg transition-colors">
            <ChevronLeft className="w-5 h-5 text-surface-600 dark:text-surface-300" />
          </button>
          <span className="font-bold text-lg text-surface-900 dark:text-surface-50 min-w-[120px] text-center">
            {format(currentMonth, 'yyyy년 M월', { locale: ko })}
          </span>
          <button onClick={handleNextMonth} className="p-2 hover:bg-surface-200 dark:hover:bg-surface-700 rounded-lg transition-colors">
            <ChevronRight className="w-5 h-5 text-surface-600 dark:text-surface-300" />
          </button>
        </div>
        
        <div className="sm:w-1/3 flex justify-end">
          <div className="flex gap-3 text-xs font-medium text-surface-500 bg-surface-50 dark:bg-surface-800/50 py-1.5 px-3 rounded-lg border border-surface-200 dark:border-surface-700">
            <div className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-emerald-500"></span>작성완료</div>
            <div className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-amber-400"></span>작성중</div>
            <div className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-surface-300 dark:bg-surface-600"></span>미작성</div>
          </div>
        </div>
      </div>

      <div className="card overflow-hidden">
        {/* Calendar Header */}
        <div className="grid grid-cols-7 border-b border-surface-100 dark:border-surface-800 bg-surface-50 dark:bg-surface-800/30">
          {WEEKDAYS.map((day, i) => (
            <div key={day} className={`p-3 text-center text-sm font-semibold ${i === 0 ? 'text-red-500' : i === 6 ? 'text-blue-500' : 'text-surface-600 dark:text-surface-400'}`}>
              {day}
            </div>
          ))}
        </div>

        {/* Calendar Grid */}
        <div className="grid grid-cols-7 auto-rows-[minmax(100px,auto)] relative">
          {loading && (
            <div className="absolute inset-0 bg-white/50 dark:bg-surface-900/50 z-10 flex items-center justify-center backdrop-blur-sm">
              <span className="animate-spin text-primary-500 text-3xl">⏳</span>
            </div>
          )}
          {days.map((day, idx) => {
            const isCurrentMonth = isSameMonth(day, currentMonth);
            const isToday = isSameDay(day, new Date());
            const dateStr = format(day, 'yyyy-MM-dd');
            const dayPlans = getPlansForDay(dateStr);
            const isHoliday = !!holidays[dateStr];

            // 해당 날짜에 본인 개인 기록이 있거나 소속 반의 일정이 있는 이용자를 추려냄
            const clientsWithRecord = activeClients.filter(ben => {
              const userGroup = getUserGroup(ben.id);
              return dayPlans.some(p => 
                p.clientId === ben.id || (userGroup && p.group === userGroup && !p.clientId)
              );
            });

            return (
              <div
                key={day.toString()}
                onClick={(e) => isCurrentMonth ? handleCellClick(e, dateStr) : undefined}
                className={`
                  min-h-[100px] border-b border-r border-surface-100 dark:border-surface-800 p-2 transition-colors
                  ${!isCurrentMonth ? 'bg-surface-50/50 dark:bg-surface-900/50' : 'bg-white dark:bg-surface-900 hover:bg-surface-50/70 dark:hover:bg-surface-800/40 cursor-pointer'}
                  ${idx % 7 === 6 ? 'border-r-0' : ''}
                `}
              >
                <div className="flex justify-between items-center mb-1.5">
                  <span className={`
                    text-sm font-medium w-7 h-7 flex items-center justify-center rounded-full
                    ${isToday ? 'bg-primary-500 text-white shadow-sm' : 
                      isHoliday || idx % 7 === 0 ? 'text-red-500' : 
                      idx % 7 === 6 ? 'text-blue-500' : 
                      'text-surface-700 dark:text-surface-300'
                    }
                    ${!isCurrentMonth && !isToday ? 'opacity-40' : ''}
                  `} title={isHoliday ? holidays[dateStr] : undefined}>
                    {format(day, 'd')}
                  </span>
                  {/* 기록 있는 이용자 수 표시 */}
                  {isCurrentMonth && clientsWithRecord.length > 0 && (
                    <span className="text-[10px] text-surface-400 dark:text-surface-500 font-medium">
                      {clientsWithRecord.length}명
                    </span>
                  )}
                </div>

                {/* 기록이 있는 이용자 배지만 표시 */}
                <div className="flex flex-wrap gap-1">
                  {isCurrentMonth && clientsWithRecord.map(ben => {
                    const { completedCount, totalWithPlan } = getCompletionCount(ben.id, dayPlans);
                    const allDone = completedCount > 0 && completedCount === totalWithPlan;
                    const partial = completedCount > 0 && completedCount < totalWithPlan;

                    let bgColor = '';
                    if (allDone) {
                      bgColor = 'bg-emerald-100 text-emerald-700 border-emerald-200 dark:bg-emerald-900/30 dark:text-emerald-400 dark:border-emerald-800/50 hover:bg-emerald-200 dark:hover:bg-emerald-900/50';
                    } else if (partial) {
                      bgColor = 'bg-amber-100 text-amber-700 border-amber-200 dark:bg-amber-900/30 dark:text-amber-400 dark:border-amber-800/50 hover:bg-amber-200 dark:hover:bg-amber-900/50';
                    } else {
                      bgColor = 'bg-surface-100 text-surface-600 border-surface-200 dark:bg-surface-800 dark:text-surface-400 dark:border-surface-700 hover:bg-surface-200 dark:hover:bg-surface-700';
                    }

                    const hasNote = dayPlans.some(p => p.clientId === ben.id && p.note && p.note.trim().length > 0);

                    return (
                      <button
                        key={ben.id}
                        onClick={(e) => { e.stopPropagation(); openModal(dateStr, ben.id); }}
                        className={`text-[10px] px-2 py-1 rounded border font-medium cursor-pointer transition-colors flex items-center justify-center w-full sm:w-auto ${bgColor}`}
                        title={`${ben.name} — ${completedCount}/${totalWithPlan} 슬롯 완료${hasNote ? ' (특이사항 있음)' : ''}`}
                      >
                        <div className="flex items-center gap-0.5 whitespace-nowrap">
                          {ben.name}
                          {hasNote && <FileText className="w-2.5 h-2.5 text-amber-600 dark:text-amber-400" />}
                        </div>
                      </button>
                    );
                  })}
                </div>

                {/* 기록 없는 날 — 추가 힌트 */}
                {isCurrentMonth && clientsWithRecord.length === 0 && (
                  <div className="flex items-center justify-center h-10 mt-1 opacity-0 hover:opacity-100 transition-opacity group-hover:opacity-100">
                    <UserPlus className="w-3.5 h-3.5 text-surface-300 dark:text-surface-600" />
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* 이용자 선택 팝오버 */}
      {popoverDate && popoverAnchor && (
        <div
          ref={popoverRef}
          style={{ top: popoverAnchor.top, left: popoverAnchor.left }}
          className="fixed z-50 bg-white dark:bg-surface-800 border border-surface-200 dark:border-surface-700 rounded-xl shadow-xl p-3 w-52 animate-fade-in"
        >
          <div className="text-xs font-bold text-surface-500 dark:text-surface-400 mb-2 px-1">
            📅 {popoverDate} — 이용자 선택
          </div>
          <div className="max-h-56 overflow-y-auto space-y-0.5">
            {activeClients.length === 0 ? (
              <p className="text-xs text-surface-400 px-1 py-2">이번 달 매칭된 이용자가 없습니다.</p>
            ) : (
              activeClients.map(ben => {
                const dayPlans = getPlansForDay(popoverDate);
                const userGroup = getUserGroup(ben.id);
                const hasRecord = dayPlans.some(p => 
                  p.clientId === ben.id || (userGroup && p.group === userGroup && !p.clientId)
                );
                return (
                  <button
                    key={ben.id}
                    onClick={() => openModal(popoverDate, ben.id)}
                    className={`w-full text-left text-sm px-3 py-1.5 rounded-lg transition-colors flex items-center justify-between gap-2
                      ${hasRecord
                        ? 'bg-primary-50 dark:bg-primary-900/20 text-primary-700 dark:text-primary-300 font-semibold'
                        : 'hover:bg-surface-100 dark:hover:bg-surface-700 text-surface-700 dark:text-surface-300'
                      }`}
                  >
                    <span>{ben.name}</span>
                    {hasRecord && <span className="text-[10px] bg-primary-100 dark:bg-primary-800/40 text-primary-600 dark:text-primary-300 px-1.5 py-0.5 rounded-full">기록있음</span>}
                  </button>
                );
              })
            )}
          </div>
          <button
            onClick={() => setPopoverDate(null)}
            className="mt-2 w-full text-xs text-surface-400 hover:text-surface-600 dark:hover:text-surface-300 py-1 transition-colors"
          >
            닫기
          </button>
        </div>
      )}

      <ActivityRecordModal 
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        selectedDate={selectedDate}
        selectedClient={selectedClient}
        clientGroup={getUserGroup(selectedClient) || ''}
        plans={plans}
        setPlans={setPlans}
        beneficiaries={beneficiaries}
        employees={employees}
        organizationId={userData?.organizationId || ''}
        userId={userData?.id || ''}
      />
    </div>
  );
}
