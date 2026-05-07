import React, { useState, useEffect, useRef } from 'react';
import { useTodayDashboard } from '../../hooks/useTodayDashboard';
import { useAuth } from '../../hooks/useAuth';
import { format, addDays, isSameDay, isBefore, startOfDay, isWeekend, startOfMonth, endOfMonth, eachDayOfInterval, getDay, addMonths, subMonths } from 'date-fns';
import { ko } from 'date-fns/locale';
import { Clock, User, CheckCircle, X, Users, ChevronLeft, ChevronRight, Calendar, Lock, ChevronDown, ChevronUp } from 'lucide-react';
import toast from 'react-hot-toast';
import type { ActivityPlan } from '../../types/activityPlan';
import type { ClassMatching } from '../../types/classMatching';
import { addActivityRecord, updateActivityRecord } from '../../lib/firestore/activityRecords';
import { getBeneficiaryEmoji } from '../../lib/emojiUtils';

type ModalState = {
  source: 'plan' | 'matching';
  beneficiaryId: string;
  planId?: string;
  recordId?: string;
  defaultStartTime: string;
  defaultEndTime: string;
  defaultActivityType: string;
} | null;

const getTimeSlotDefault = (timeSlot?: string) => {
  switch (timeSlot) {
    case '송영1': return { start: '09:00', end: '10:00' };
    case '오전프': return { start: '10:00', end: '12:00' };
    case '점심': return { start: '12:00', end: '13:00' };
    case '오후프1': return { start: '13:00', end: '15:00' };
    case '오후프2': return { start: '15:00', end: '17:00' };
    case '송영2': return { start: '17:00', end: '18:00' };
    default: return { start: '', end: '' };
  }
};

export default function TodayDashboard() {
  const [activeModal, setActiveModal] = useState<ModalState>(null);
  const [selectedGroup, setSelectedGroup] = useState<string | null>(null);
  const [selectedDate, setSelectedDate] = useState<Date>(new Date());
  const [navDirection, setNavDirection] = useState<'prev' | 'next' | null>(null);
  const [showCalendar, setShowCalendar] = useState(false);
  const [expandedBenId, setExpandedBenId] = useState<string | null>(null);
  const [calendarMonth, setCalendarMonth] = useState<Date>(new Date());
  const calendarRef = useRef<HTMLDivElement>(null);
  const { isLoading, plans, beneficiaries, myMatchings, myGroups, todayRecords, holidays, templates, refresh, fetchedDateStr } = useTodayDashboard(selectedDate);
  const { userData } = useAuth();
  const [currentTime, setCurrentTime] = useState(new Date());

  const today = startOfDay(new Date());
  const sevenDaysAgo = addDays(today, -7);
  const isTodayDate = isSameDay(selectedDate, today);
  // 7일 이전이면 읽기 전용
  const isReadOnly = isBefore(startOfDay(selectedDate), sevenDaysAgo);

  useEffect(() => {
    const timer = setInterval(() => setCurrentTime(new Date()), 60000);
    return () => clearInterval(timer);
  }, []);

  // 달력 외부 클릭 시 닫기
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (calendarRef.current && !calendarRef.current.contains(e.target as Node)) {
        setShowCalendar(false);
      }
    };
    if (showCalendar) document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [showCalendar]);

  const selectedDateStr = format(selectedDate, 'yyyy-MM-dd');

  // 주말/공휴일인지 판단하는 헬퍼
  const isNonWorkingDay = (date: Date): boolean => {
    if (isWeekend(date)) return true;
    const dateStr = format(date, 'yyyy-MM-dd');
    return !!holidays[dateStr];
  };

  // 주어진 방향으로 다음 근무일을 찾는 헬퍼 (limit 없음)
  const findNextWorkingDay = (fromDate: Date, direction: 'prev' | 'next'): Date => {
    const step = direction === 'prev' ? -1 : 1;
    let candidate = addDays(fromDate, step);
    let maxIterations = 14;
    while (maxIterations > 0) {
      if (!isNonWorkingDay(candidate)) return candidate;
      candidate = addDays(candidate, step);
      maxIterations--;
    }
    return candidate;
  };

  // 선택된 날짜가 주말/공휴일이면 자동으로 근무일로 이동
  useEffect(() => {
    if (navDirection && isNonWorkingDay(selectedDate)) {
      const next = findNextWorkingDay(selectedDate, navDirection);
      if (!isSameDay(next, selectedDate)) {
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setSelectedDate(next);
      } else {
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setNavDirection(null);
      }
    } else {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setNavDirection(null);
    }
  }, [selectedDate, navDirection, holidays, findNextWorkingDay, isNonWorkingDay]);

  const currentMinutes = currentTime.getHours() * 60 + currentTime.getMinutes();

  // 폼 상태
  const [recordData, setRecordData] = useState({
    bodyTemp: '36.5',
    supportContent: '',
    notes: '',
    startTime: '',
    endTime: '',
    activityType: '신체활동지원',
  });

  const handleOpenPlanModal = (plan: ActivityPlan) => {
    const benId = plan.beneficiaryId || '';
    const existingRecord = todayRecords?.find(r => r.beneficiaryId === benId);

    setActiveModal({
      source: 'plan',
      beneficiaryId: benId,
      planId: plan.id,
      recordId: existingRecord?.id,
      defaultStartTime: plan.startTime || '09:00',
      defaultEndTime: plan.endTime || '18:00',
      defaultActivityType: plan.activityType || '신체활동지원'
    });
    setRecordData({
      bodyTemp: existingRecord?.bodyTemp || '36.5',
      supportContent: existingRecord?.supportContent || '',
      notes: existingRecord?.specialNote || '',
      startTime: existingRecord?.startTime || plan.startTime || '09:00',
      endTime: existingRecord?.endTime || plan.endTime || '18:00',
      activityType: existingRecord?.programCategory || plan.activityType || '신체활동지원',
    });
  };

  const handleOpenMatchingModal = (match: ClassMatching) => {
    const existingRecord = todayRecords?.find(r => r.beneficiaryId === match.beneficiaryId);

    setActiveModal({
      source: 'matching',
      beneficiaryId: match.beneficiaryId,
      recordId: existingRecord?.id,
      defaultStartTime: '09:00',
      defaultEndTime: '18:00',
      defaultActivityType: '신체활동지원'
    });
    setRecordData({
      bodyTemp: existingRecord?.bodyTemp || '36.5',
      supportContent: existingRecord?.supportContent || '',
      notes: existingRecord?.specialNote || '',
      startTime: existingRecord?.startTime || '09:00',
      endTime: existingRecord?.endTime || '18:00',
      activityType: existingRecord?.programCategory || '신체활동지원',
    });
  };

  const handleSaveRecord = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeModal || !userData?.organizationId || !userData?.id) return;

    try {
      const ben = beneficiaries[activeModal.beneficiaryId];
      const todayStrFormat = format(selectedDate, 'yyyy-MM-dd');
      
      const recordPayload = {
        beneficiaryId: activeModal.beneficiaryId,
        beneficiaryName: ben?.name || '알수없음',
        date: todayStrFormat,
        startTime: recordData.startTime,
        endTime: recordData.endTime,
        programCategory: recordData.activityType,
        supportContent: recordData.supportContent,
        bodyTemp: recordData.bodyTemp,
        specialNote: recordData.notes,
        paymentApproved: false,
        paymentModified: false
      };

      if (activeModal.recordId) {
        await updateActivityRecord(activeModal.recordId, recordPayload);
      } else {
        await addActivityRecord(userData.organizationId, userData.id, recordPayload);
      }
      
      refresh();
      toast.success('활동 일지가 저장되었습니다.');
      setActiveModal(null);
    } catch {
      toast.error('일지 저장에 실패했습니다.');
    }
  };

  // 데이터 로딩 중이거나, 현재 fetched 날짜가 선택 날짜와 불일치하는 과도기 상태일 때 로딩 표시
  const isTransitioning = fetchedDateStr !== selectedDateStr;
  if (isLoading || isTransitioning) {
    return (
      <div className="flex justify-center items-center h-[50vh] animate-fade-in">
        <span className="animate-spin text-primary-500 text-3xl">⏳</span>
      </div>
    );
  }

  const handlePrevDay = () => {
    setNavDirection('prev');
    const target = findNextWorkingDay(selectedDate, 'prev');
    setSelectedDate(target);
  };

  const handleNextDay = () => {
    setNavDirection('next');
    const target = findNextWorkingDay(selectedDate, 'next');
    setSelectedDate(target);
  };

  const handleDateSelect = (date: Date) => {
    setSelectedDate(startOfDay(date));
    setShowCalendar(false);
    setNavDirection(null);
  };

  // 달력 그리드 생성
  const calendarStart = startOfMonth(calendarMonth);
  const calendarDays = eachDayOfInterval({ start: calendarStart, end: endOfMonth(calendarMonth) });
  const startDow = getDay(calendarStart);

  // 선택된 반 기준 필터링
  const filteredPlans = selectedGroup
    ? plans.filter(p => p.group === selectedGroup)
    : plans;

  const filteredMatchings = selectedGroup
    ? myMatchings.filter(m => m.group === selectedGroup)
    : myMatchings;

  // 반별 매칭 데이터 그룹화
  const matchingsByGroup = filteredMatchings.reduce((acc, m) => {
    if (!acc[m.group]) acc[m.group] = [];
    acc[m.group].push(m);
    return acc;
  }, {} as Record<string, ClassMatching[]>);

  return (
    <div className="space-y-8 animate-fade-in pb-20">
      <div className="flex flex-col gap-3">
        <h1 className="text-2xl font-bold text-surface-900 dark:text-surface-50 flex items-center gap-2">
          📝 하루 활동
        </h1>
        
        <div className="flex items-center gap-2 mt-1">
          <button
            onClick={handlePrevDay}
            className="p-1.5 rounded-full hover:bg-surface-200 dark:hover:bg-surface-700 text-surface-600 dark:text-surface-400 transition-colors bg-white dark:bg-surface-800 border border-surface-200 dark:border-surface-700 shadow-sm"
          >
            <ChevronLeft className="w-5 h-5" />
          </button>

          {/* 달력 팝업 트리거 */}
          <div className="relative" ref={calendarRef}>
            <button
              onClick={() => { setShowCalendar(v => !v); setCalendarMonth(selectedDate); }}
              className="flex items-center gap-1.5 text-sm font-medium text-surface-700 bg-surface-100 dark:bg-surface-800 dark:text-surface-300 px-4 py-1.5 rounded-full border border-surface-200 dark:border-surface-700 hover:border-primary-400 dark:hover:border-primary-500 hover:text-primary-600 dark:hover:text-primary-400 transition-all cursor-pointer"
            >
              <Calendar className="w-4 h-4 text-primary-500" />
              {format(selectedDate, 'yyyy년 M월 d일 (EEEE)', { locale: ko })}
              {isTodayDate && <span className="ml-1 text-[10px] text-primary-600 font-bold bg-primary-100 dark:bg-primary-900/50 px-1.5 py-0.5 rounded-md">하루</span>}
              {isReadOnly && <Lock className="w-3 h-3 text-amber-400 ml-0.5" />}
            </button>

            {/* 달력 팝업 */}
            {showCalendar && (
              <div className="absolute top-full mt-2 left-1/2 -translate-x-1/2 z-50 bg-white dark:bg-surface-900 border border-surface-200 dark:border-surface-700 rounded-2xl shadow-2xl p-4 w-72 animate-fade-in">
                {/* 월 네비게이션 */}
                <div className="flex items-center justify-between mb-3">
                  <button
                    onClick={() => setCalendarMonth(m => subMonths(m, 1))}
                    className="p-1.5 rounded-lg hover:bg-surface-100 dark:hover:bg-surface-800 text-surface-500 transition-colors"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <button
                    onClick={() => setCalendarMonth(today)}
                    className="text-sm font-bold text-surface-800 dark:text-surface-100 hover:text-primary-600 dark:hover:text-primary-400 transition-colors"
                  >
                    {format(calendarMonth, 'yyyy년 M월', { locale: ko })}
                  </button>
                  <button
                    onClick={() => setCalendarMonth(m => addMonths(m, 1))}
                    className="p-1.5 rounded-lg hover:bg-surface-100 dark:hover:bg-surface-800 text-surface-500 transition-colors"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>

                {/* 요일 헤더 */}
                <div className="grid grid-cols-7 mb-1">
                  {['일','월','화','수','목','금','토'].map((d, i) => (
                    <div key={d} className={`text-center text-[11px] font-semibold py-1 ${i === 0 ? 'text-red-400' : i === 6 ? 'text-blue-400' : 'text-surface-400 dark:text-surface-500'}`}>
                      {d}
                    </div>
                  ))}
                </div>

                {/* 날짜 그리드 */}
                <div className="grid grid-cols-7 gap-y-0.5">
                  {Array.from({ length: startDow }).map((_, i) => <div key={`e${i}`} />)}
                  {calendarDays.map(day => {
                    const isSelected = isSameDay(day, selectedDate);
                    const isToday2 = isSameDay(day, today);
                    const isOld = isBefore(startOfDay(day), sevenDaysAgo);
                    const dow = getDay(day);
                    return (
                      <button
                        key={day.toISOString()}
                        onClick={() => handleDateSelect(day)}
                        className={`relative flex items-center justify-center h-8 w-8 mx-auto rounded-full text-xs font-medium transition-all ${
                          isSelected
                            ? 'bg-primary-500 text-white font-bold shadow-md'
                            : isToday2
                            ? 'bg-primary-100 dark:bg-primary-900/40 text-primary-600 dark:text-primary-400 font-bold ring-1 ring-primary-400'
                            : isOld
                            ? 'text-surface-400 dark:text-surface-600 hover:bg-surface-100 dark:hover:bg-surface-800'
                            : dow === 0
                            ? 'text-red-400 hover:bg-red-50 dark:hover:bg-red-900/20'
                            : dow === 6
                            ? 'text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-900/20'
                            : 'text-surface-700 dark:text-surface-200 hover:bg-surface-100 dark:hover:bg-surface-800'
                        }`}
                      >
                        {format(day, 'd')}
                        {isOld && !isSelected && (
                          <span className="absolute bottom-0.5 left-1/2 -translate-x-1/2 w-1 h-1 rounded-full bg-amber-300 dark:bg-amber-600" />
                        )}
                      </button>
                    );
                  })}
                </div>

                {/* 범례 */}
                <div className="mt-3 pt-3 border-t border-surface-100 dark:border-surface-800 flex items-center gap-3 text-[10px] text-surface-400 dark:text-surface-500 flex-wrap">
                  <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-primary-500 inline-block" />선택됨</span>
                  <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-primary-100 ring-1 ring-primary-400 inline-block" />하루</span>
                  <span className="flex items-center gap-1"><span className="w-1.5 h-1.5 rounded-full bg-amber-300 inline-block" />읽기전용</span>
                </div>
              </div>
            )}
          </div>

          <button
            onClick={handleNextDay}
            className="p-1.5 rounded-full hover:bg-surface-200 dark:hover:bg-surface-700 text-surface-600 dark:text-surface-400 transition-colors bg-white dark:bg-surface-800 border border-surface-200 dark:border-surface-700 shadow-sm"
          >
            <ChevronRight className="w-5 h-5" />
          </button>
        </div>

        {/* 읽기 전용 안내 배너 */}
        {isReadOnly && (
          <div className="flex items-center gap-2 px-3 py-2 bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-700/40 rounded-xl text-sm text-amber-700 dark:text-amber-400">
            <Lock className="w-4 h-4 shrink-0" />
            <span>7일 이전 기록은 <strong>확인만</strong> 가능하며 수정할 수 없습니다.</span>
          </div>
        )}
      </div>

      {/* 반 선택 탭 - 담당 반이 2개 이상일 때만 표시 */}
      {myGroups.length >= 2 && (
        <div className="flex gap-2 flex-wrap">
          <button
            onClick={() => setSelectedGroup(null)}
            className={`px-4 py-2 rounded-full text-sm font-semibold transition-all duration-200 border ${
              selectedGroup === null
                ? 'bg-primary-500 text-white border-primary-500 shadow-md shadow-primary-200 dark:shadow-primary-900/30'
                : 'bg-white dark:bg-surface-800 text-surface-600 dark:text-surface-400 border-surface-200 dark:border-surface-700 hover:border-primary-300 dark:hover:border-primary-700 hover:text-primary-600 dark:hover:text-primary-400'
            }`}
          >
            전체
          </button>
          {myGroups.sort().map(group => (
            <button
              key={group}
              onClick={() => setSelectedGroup(group)}
              className={`px-4 py-2 rounded-full text-sm font-semibold transition-all duration-200 border ${
                selectedGroup === group
                  ? 'bg-primary-500 text-white border-primary-500 shadow-md shadow-primary-200 dark:shadow-primary-900/30'
                  : 'bg-white dark:bg-surface-800 text-surface-600 dark:text-surface-400 border-surface-200 dark:border-surface-700 hover:border-primary-300 dark:hover:border-primary-700 hover:text-primary-600 dark:hover:text-primary-400'
              }`}
            >
              {group}반
            </button>
          ))}
        </div>
      )}

      <section>
        <h2 className="text-lg font-bold mb-3 flex items-center gap-2 text-surface-800 dark:text-surface-100">
          <Users className="w-5 h-5 text-primary-500" />
          이용자 목록
        </h2>
        
        {Object.keys(matchingsByGroup).length === 0 ? (
          <div className="card p-6 text-center text-surface-500 text-sm">
            <p>담당으로 배정된 반이 없습니다.</p>
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            {Object.entries(matchingsByGroup)
              .sort(([a], [b]) => a.localeCompare(b))
              .map(([groupName, matchings]) => (
              <div key={groupName} className="border border-surface-200 dark:border-surface-700 rounded-2xl overflow-hidden bg-white dark:bg-surface-900 shadow-sm">
                {/* 반 헤더 */}
                <div className="flex items-center gap-2 px-4 py-2 bg-surface-50 dark:bg-surface-800/60 border-b border-surface-100 dark:border-surface-700/60">
                  <div className="w-1.5 h-1.5 rounded-full bg-primary-500 shrink-0" />
                  <span className="text-sm font-bold text-primary-600 dark:text-primary-400">{groupName}반</span>
                  <span className="text-xs text-surface-400 dark:text-surface-500 ml-auto">{matchings.length}명</span>
                </div>
                
                {/* 이용자 리스트 */}
                <div className="divide-y divide-surface-100 dark:divide-surface-700/50">
                  {matchings.map(m => {
                    const ben = beneficiaries[m.beneficiaryId];
                    const existingRecord = todayRecords?.find(r => r.beneficiaryId === m.beneficiaryId);
                    const isCompleted = !!existingRecord;
                    const isExpanded = expandedBenId === m.beneficiaryId;

                    // 해당 이용자의 일정 필터링:
                    // 1) beneficiaryId가 일치하는 개인 일정
                    // 2) 반 공통 일정 중, 이용자의 dailyPlanTemplateId에 해당하는 슬롯만 포함
                    //    (미지정이면 반 공통 일정 전체 포함)
                    const benData = beneficiaries[m.beneficiaryId];
                    const tplId = benData?.dailyPlanTemplateId;
                    const tpl = tplId ? templates.find(t => t.id === tplId) : null;
                    const allowedSlotNames = tpl ? new Set(tpl.slots.map(s => s.name)) : null;

                    const userPlans = filteredPlans.filter(p => {
                      if (p.beneficiaryId === m.beneficiaryId) return true;
                      if (p.group !== groupName) return false;
                      // 반 공통 일정: 이용자 템플릿 슬롯 기반 필터링
                      if (allowedSlotNames === null) return true; // 템플릿 미지정 → 모두 표시
                      return allowedSlotNames.has(p.timeSlot ?? '');
                    });

                    return (
                      <div key={m.id} className={`flex flex-col transition-colors ${isExpanded ? 'bg-primary-50/20 dark:bg-primary-900/10' : ''}`}>
                        {/* 이용자 행 (클릭 가능) */}
                        <button
                          onClick={() => setExpandedBenId(isExpanded ? null : m.beneficiaryId)}
                          className={`w-full flex items-center gap-3 px-4 py-3 hover:bg-primary-50/50 dark:hover:bg-primary-900/10 transition-colors text-left ${isCompleted ? 'bg-surface-50/50 dark:bg-surface-800/30' : ''}`}
                        >
                          {/* 아이콘 */}
                          <div className="w-10 h-10 rounded-full bg-primary-50 dark:bg-primary-900/20 flex items-center justify-center shrink-0 text-xl relative">
                            {ben ? getBeneficiaryEmoji(ben.id, ben.gender) : <User className="w-5 h-5 text-surface-400 dark:text-surface-500" />}
                            {isCompleted && (
                              <div className="absolute -bottom-1 -right-1 bg-white dark:bg-surface-900 rounded-full border-2 border-white dark:border-surface-900">
                                <CheckCircle className="w-4 h-4 text-green-500" />
                              </div>
                            )}
                          </div>
                          
                          {/* 이름 + 장애유형 */}
                          <div className="flex-1 min-w-0 flex flex-col">
                            <div className="flex items-baseline gap-2">
                              <span className={`font-bold text-base truncate ${isCompleted ? 'text-surface-600 dark:text-surface-300' : 'text-surface-900 dark:text-surface-50'}`}>
                                {ben?.name || '알수없음'}
                              </span>
                              {ben?.disabilityType && (
                                <span className="text-xs text-surface-400 dark:text-surface-500 shrink-0">
                                  {ben.disabilityType}장애
                                </span>
                              )}
                            </div>
                            <span className="text-xs text-surface-500 mt-0.5">
                              {isCompleted ? '오늘 기록 완료됨' : '아직 기록이 없습니다'}
                            </span>
                          </div>
                          
                          {/* 확장 아이콘 */}
                          <div className="shrink-0 text-surface-400 dark:text-surface-500">
                            {isExpanded ? <ChevronUp className="w-5 h-5" /> : <ChevronDown className="w-5 h-5" />}
                          </div>
                        </button>

                        {/* 확장된 상세 패널 */}
                        {isExpanded && (
                          <div className="px-4 pb-4 pt-1 border-t border-surface-100 dark:border-surface-700/50 bg-white/50 dark:bg-surface-900/50">
                            {/* 기록 버튼 */}
                            <button
                              onClick={() => handleOpenMatchingModal(m)}
                              className={`w-full py-3 px-4 rounded-xl font-bold mb-4 mt-3 flex items-center justify-center gap-2 shadow-sm transition-transform active:scale-[0.98] ${
                                isReadOnly
                                  ? 'text-amber-700 bg-amber-100 hover:bg-amber-200 dark:text-amber-300 dark:bg-amber-900/40 dark:hover:bg-amber-900/60 border border-amber-200 dark:border-amber-700'
                                  : isCompleted 
                                  ? 'text-primary-700 bg-primary-100 hover:bg-primary-200 dark:text-primary-300 dark:bg-primary-900/40 dark:hover:bg-primary-900/60 border border-primary-200 dark:border-primary-800' 
                                  : 'text-white bg-primary-500 hover:bg-primary-600 shadow-primary-500/30'
                              }`}
                            >
                              {isReadOnly && <Lock className="w-4 h-4" />}
                              {!isReadOnly && isCompleted && <CheckCircle className="w-4 h-4" />}
                              {isReadOnly ? '기록 확인하기' : isCompleted ? '작성된 기록 수정/이어쓰기' : '📝 오늘 활동 기록 남기기'}
                            </button>

                            {/* 이용자의 배정된 일정 */}
                            <h4 className="text-sm font-bold mb-3 flex items-center gap-1.5 text-surface-700 dark:text-surface-300">
                              <Clock className="w-4 h-4 text-surface-400" />
                              이용자 배정 일정
                            </h4>
                            
                            {userPlans.length === 0 ? (
                              <div className="text-center py-3 text-surface-400 dark:text-surface-500 text-sm">
                                배정된 일정이 없습니다.
                              </div>
                            ) : (
                              <div className="flex flex-col">
                                {userPlans.map((plan, idx) => {
                                  const defaultTime = getTimeSlotDefault(plan.timeSlot);
                                  const startT = plan.startTime || defaultTime.start;
                                  const endT = plan.endTime || defaultTime.end;
                                  
                                  let isCurrentSlot = false;
                                  if (isTodayDate && startT && endT) {
                                    const [startHour, startMin] = startT.split(':').map(Number);
                                    const [endHour, endMin] = endT.split(':').map(Number);
                                    if (!isNaN(startHour) && !isNaN(endHour)) {
                                      const startTotalMinutes = startHour * 60 + (startMin || 0);
                                      const endTotalMinutes = endHour * 60 + (endMin || 0);
                                      isCurrentSlot = currentMinutes >= startTotalMinutes && currentMinutes < endTotalMinutes;
                                    }
                                  }

                                  return (
                                    <div key={plan.id} className="flex items-stretch gap-3 group">
                                      {/* 타임라인 세로선 */}
                                      <div className="flex flex-col items-center shrink-0 w-4">
                                        <div className={`w-2.5 h-2.5 rounded-full mt-2.5 shrink-0 border-2 ${
                                          isCurrentSlot
                                            ? 'bg-primary-500 border-primary-400'
                                            : 'bg-surface-200 dark:bg-surface-600 border-surface-300 dark:border-surface-500'
                                        }`} />
                                        {idx < userPlans.length - 1 && (
                                          <div className="w-px flex-1 bg-surface-200 dark:bg-surface-700 my-0.5" />
                                        )}
                                      </div>

                                      {/* 내용 */}
                                      <div className={`flex-1 flex items-start justify-between gap-2 py-2 pb-3 ${
                                        isCurrentSlot ? 'opacity-100' : 'opacity-80 group-hover:opacity-100'
                                      }`}>
                                        <div className="flex flex-col min-w-0">
                                          <span className={`text-sm font-semibold truncate ${
                                            isCurrentSlot ? 'text-primary-600 dark:text-primary-400' : 'text-surface-800 dark:text-surface-100'
                                          }`}>
                                            {plan.program || plan.activityType || '프로그램 미정'}
                                          </span>
                                          {plan.timeSlot && (
                                            <span className="text-xs text-surface-400 dark:text-surface-500 mt-0.5">{plan.timeSlot}</span>
                                          )}
                                        </div>
                                        <div className={`text-xs font-mono shrink-0 px-2 py-0.5 rounded-full mt-0.5 ${
                                          isCurrentSlot
                                            ? 'text-primary-600 dark:text-primary-400 bg-primary-100 dark:bg-primary-900/40 font-semibold'
                                            : 'text-surface-400 dark:text-surface-500 bg-surface-100 dark:bg-surface-800'
                                        }`}>
                                          {startT ? `${startT}–${endT}` : '시간 미정'}
                                        </div>
                                      </div>
                                    </div>
                                  );
                                })}
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Record Modal */}
      {activeModal && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-sm animate-fade-in p-0 sm:p-4">
          <div className="bg-white dark:bg-surface-900 rounded-t-2xl sm:rounded-2xl shadow-xl w-full max-w-2xl overflow-hidden flex flex-col max-h-[90vh] animate-slide-up sm:animate-none">
            <div className="p-5 border-b border-surface-100 dark:border-surface-800 flex justify-between items-center bg-surface-50/50 dark:bg-surface-800/30">
              <div>
                <h3 className="text-lg font-bold text-surface-900 dark:text-surface-50">
                  {isReadOnly ? '활동 일지 확인' : '활동 일지 작성'}
                </h3>
                <p className="text-sm text-surface-500 dark:text-surface-400 mt-0.5">
                  {beneficiaries[activeModal.beneficiaryId]?.name || '미지정'} 당사자
                </p>
              </div>
              <button onClick={() => setActiveModal(null)} className="p-2 text-surface-400 hover:text-surface-600 hover:bg-surface-100 dark:hover:bg-surface-800 rounded-lg">
                <X className="w-5 h-5" />
              </button>
            </div>
            
            <form id="record-form" onSubmit={handleSaveRecord} className="flex flex-col h-full">
              <div className="p-5 flex-1 flex flex-col space-y-2 min-h-[400px]">
                {isReadOnly && (
                  <div className="flex items-center gap-2 px-3 py-2 bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-700/40 rounded-xl text-sm text-amber-700 dark:text-amber-400 mb-2">
                    <Lock className="w-4 h-4 shrink-0" />
                    <span>7일 이전 기록은 수정할 수 없습니다.</span>
                  </div>
                )}
                <label className="text-sm font-semibold text-surface-700 dark:text-surface-300">
                  활동 내용 및 관찰 기록{!isReadOnly && ' *'}
                </label>
                <textarea 
                  required={!isReadOnly}
                  readOnly={isReadOnly}
                  className={`input w-full flex-1 min-h-[300px] resize-none leading-relaxed p-4 text-base ${
                    isReadOnly
                      ? 'bg-surface-100 dark:bg-surface-800 text-surface-500 dark:text-surface-400 cursor-not-allowed'
                      : 'bg-surface-50 dark:bg-surface-800/50'
                  }`}
                  value={recordData.supportContent}
                  onChange={e => !isReadOnly && setRecordData({...recordData, supportContent: e.target.value})}
                  placeholder={isReadOnly ? '(기록 없음)' : '당일 활동에 대한 자유로운 의견, 제공한 서비스, 당사자의 건강 및 심리상태 등 다양한 정보를 장문으로 편하게 남겨주세요.'}
                />
              </div>

              <div className="p-5 border-t border-surface-100 dark:border-surface-800 flex justify-end gap-3 safe-area-pb">
                <button type="button" onClick={() => setActiveModal(null)} className="btn btn-outline flex-1 sm:flex-none">
                  {isReadOnly ? '닫기' : '취소'}
                </button>
                {!isReadOnly && (
                  <button type="submit" className="btn btn-primary flex-1 sm:flex-none">
                    일지 등록 완료
                  </button>
                )}
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
