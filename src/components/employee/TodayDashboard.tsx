import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { useTodayDashboard } from '../../hooks/useTodayDashboard';
import { useAuth } from '../../hooks/useAuth';
import { useScheduleExclusion } from '../../hooks/useScheduleExclusion';
import { format, addDays, isSameDay, isBefore, startOfDay, isWeekend } from 'date-fns';
import toast from 'react-hot-toast';
import type { ClassMatching } from '../../types/classMatching';
import type { ActivityRecord } from '../../types/activityRecord';
import { addActivityRecord, updateActivityRecord, deleteActivityRecord } from '../../lib/firestore/activityRecords';
import ConfirmModal from '../../components/common/ConfirmModal';

import TodayHeader from './TodayDashboard/TodayHeader';
import GroupTabs from './TodayDashboard/GroupTabs';
import BeneficiaryList from './TodayDashboard/BeneficiaryList';
import RecordModal, { ModalState, RecordFormData } from './TodayDashboard/RecordModal';
import NonWorkingDayNotice from './TodayDashboard/NonWorkingDayNotice';

export default function TodayDashboard() {
  const [activeModal, setActiveModal] = useState<ModalState | null>(null);
  const [selectedGroup, setSelectedGroup] = useState<string | null>(() => {
    return localStorage.getItem('employee_selectedGroup') || null;
  });

  useEffect(() => {
    if (selectedGroup) {
      localStorage.setItem('employee_selectedGroup', selectedGroup);
    } else {
      localStorage.removeItem('employee_selectedGroup');
    }
  }, [selectedGroup]);
  const [selectedDate, setSelectedDate] = useState<Date>(new Date());
  const [showCalendar, setShowCalendar] = useState(false);
  const [expandedBenId, setExpandedBenId] = useState<string | null>(null);
  const [calendarMonth, setCalendarMonth] = useState<Date>(new Date());
  const { isLoading, plans, beneficiaries, myMatchings, myGroups, todayRecords, holidays, templates, employees, monthlyActivities, refresh, fetchedDateStr } = useTodayDashboard(selectedDate);
  const { userData } = useAuth();
  const [currentTime, setCurrentTime] = useState(new Date());

  const today = startOfDay(new Date());
  const sevenDaysAgo = addDays(today, -7);
  const isTodayDate = isSameDay(selectedDate, today);
  const isReadOnly = isBefore(startOfDay(selectedDate), sevenDaysAgo);

  useEffect(() => {
    const timer = setInterval(() => setCurrentTime(new Date()), 60000);
    return () => clearInterval(timer);
  }, []);

  const selectedDateStr = format(selectedDate, 'yyyy-MM-dd');

  // 휴무일 판정은 기관 설정(주말·공휴일 제외 이력)을 따른다. 예전에는 isWeekend()가
  // 하드코딩돼 있어, 토요일에도 운영하는 기관의 직원은 이전/다음 버튼으로 토요일에
  // 도달할 수조차 없었다(달력에서 직접 고르는 수밖에).
  const { resolveExclusion, scheduleSettingsLoading } = useScheduleExclusion();

  const isNonWorkingDay = useCallback((date: Date): boolean => {
    const dateStr = format(date, 'yyyy-MM-dd');
    const { excludeWeekends, excludeHolidays } = resolveExclusion(dateStr.slice(0, 7));
    if (excludeWeekends && isWeekend(date)) return true;
    return excludeHolidays && !!holidays[dateStr];
  }, [holidays, resolveExclusion]);

  const findNextWorkingDay = useCallback((fromDate: Date, direction: 'prev' | 'next'): Date => {
    const step = direction === 'prev' ? -1 : 1;
    let candidate = addDays(fromDate, step);
    let maxIterations = 14;
    while (maxIterations > 0) {
      if (!isNonWorkingDay(candidate)) return candidate;
      candidate = addDays(candidate, step);
      maxIterations--;
    }
    return candidate;
  }, [isNonWorkingDay]);

  // 오늘이 휴무일이면 최근 운영일로 열어 준다. 빈 화면을 띄우고 사용자가 스스로
  // 원인을 짐작하게 두지 않는다 — 어떤 날짜를 왜 열었는지는 아래 안내 배너가 밝히고,
  // [오늘 보기]로 언제든 되돌아갈 수 있다.
  //
  // 휴일 맵·기관 설정이 비동기로 도착하므로 둘 다 준비된 뒤 한 번만 판정한다.
  // 사용자가 이미 날짜를 옮겼다면 건드리지 않는다.
  const autoAdjustedRef = useRef(false);
  const userPickedDateRef = useRef(false);
  // 배너는 "자동으로 옮겨 준 그 날짜를 보고 있을 때"만 띄운다. 사용자가 직접 다른 날로
  // 이동한 경우까지 띄우면 사실과 다른 설명이 된다.
  const [autoAdjustedTo, setAutoAdjustedTo] = useState<Date | null>(null);
  useEffect(() => {
    if (autoAdjustedRef.current || userPickedDateRef.current) return;
    // holidays 는 useTodayDashboard 가 비동기로 채운다. isLoading 이 풀리기 전에 판정하면
    // 공휴일(주말이 아닌 휴무일)을 놓쳐 그대로 빈 화면이 열린다.
    if (scheduleSettingsLoading || isLoading) return;
    autoAdjustedRef.current = true;
    const now = startOfDay(new Date());
    if (!isNonWorkingDay(now)) return;
    const fallbackDay = findNextWorkingDay(now, 'prev');
    setSelectedDate(fallbackDay);
    setAutoAdjustedTo(fallbackDay);
    // isNonWorkingDay/findNextWorkingDay 는 holidays 도착 시 갱신되지만, 이 효과는
    // 최초 1회만 도는 것이 의도다(autoAdjustedRef 가드).
  }, [scheduleSettingsLoading, isLoading, isNonWorkingDay, findNextWorkingDay]);

  const currentMinutes = currentTime.getHours() * 60 + currentTime.getMinutes();

  const [recordData, setRecordData] = useState<RecordFormData>({
    bodyTemp: '36.5',
    supportContent: '',
    notes: '',
    startTime: '',
    endTime: '',
    attendance: 'present',
  });

  const [recordToDelete, setRecordToDelete] = useState<string | null>(null);

  // memo 된 BeneficiaryList 에 넘기는 핸들러 — useCallback 으로 안정화해 불필요한 리렌더 방지
  const handleOpenMatchingModal = useCallback((match: ClassMatching) => {
    setActiveModal({
      mode: 'create',
      source: 'matching',
      beneficiaryId: match.beneficiaryId,
      defaultStartTime: '',
      defaultEndTime: ''
    });
    setRecordData({
      bodyTemp: '36.5',
      supportContent: '',
      notes: '',
      startTime: '',
      endTime: '',
      attendance: 'present',
    });
  }, [setRecordData]);

  const handleOpenEditModal = useCallback((record: ActivityRecord) => {
    setActiveModal({
      mode: 'edit',
      source: 'matching',
      beneficiaryId: record.beneficiaryId,
      recordId: record.id,
      defaultStartTime: record.startTime || '',
      defaultEndTime: record.endTime || '',
      originalStatus: record.status ?? undefined,
    });
    setRecordData({
      bodyTemp: record.bodyTemp || '36.5',
      supportContent: record.supportContent || '',
      notes: record.specialNote || '',
      startTime: record.startTime || '',
      endTime: record.endTime || '',
      attendance: record.status === 'absent' ? 'absent' : 'present',
    });
  }, [setRecordData]);

  const handleSaveRecord = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeModal || !userData?.organizationId || !userData?.id) return;

    try {
      const ben = beneficiaries[activeModal.beneficiaryId];
      const todayStrFormat = format(selectedDate, 'yyyy-MM-dd');
      
      const isAbsent = recordData.attendance === 'absent';

      // 상태 결정:
      //  - 결석: 항상 'absent'
      //  - 출석 신규: 'pending_review'(관리자 검토 대기)
      //  - 출석 편집 + 기존이 결석: 'pending_review'로 복귀
      //  - 출석 편집(그 외): 기존 상태 유지(status 미포함)
      let statusPayload: { status?: 'absent' | 'pending_review' } = {};
      if (isAbsent) {
        statusPayload = { status: 'absent' };
      } else if (activeModal.mode === 'create' || activeModal.originalStatus === 'absent') {
        statusPayload = { status: 'pending_review' };
      }

      const recordPayload = {
        beneficiaryId: activeModal.beneficiaryId,
        beneficiaryName: ben?.name || '알수없음',
        date: todayStrFormat,
        // 결석이면 등원/하원·활동내용은 비운다(무의미)
        startTime: isAbsent ? '' : recordData.startTime,
        endTime: isAbsent ? '' : recordData.endTime,
        programCategory: '',
        supportContent: isAbsent ? '' : recordData.supportContent,
        bodyTemp: recordData.bodyTemp,
        specialNote: recordData.notes, // 결석 사유도 여기에 저장
        paymentApproved: false,
        paymentModified: false,
        ...statusPayload,
      };

      const successMsg = isAbsent
        ? (activeModal.mode === 'edit' ? '결석 처리가 수정되었습니다.' : '결석으로 등록되었습니다.')
        : (activeModal.mode === 'edit' ? '활동 일지가 수정되었습니다.' : '활동 일지가 등록되었습니다.');

      if (activeModal.mode === 'edit' && activeModal.recordId) {
        await updateActivityRecord(activeModal.recordId, recordPayload);
        toast.success(successMsg);
      } else {
        await addActivityRecord(userData.organizationId, userData.id, recordPayload);
        toast.success(successMsg);
      }
      
      refresh();
      setActiveModal(null);
    } catch {
      toast.error('일지 저장에 실패했습니다.');
    }
  };

  const handleDeleteRecord = async () => {
    if (!recordToDelete) return;
    try {
      await deleteActivityRecord(recordToDelete);
      toast.success('활동 일지가 삭제되었습니다.');
      refresh();
    } catch {
      toast.error('일지 삭제에 실패했습니다.');
    } finally {
      setRecordToDelete(null);
    }
  };

  // memo 된 BeneficiaryList 에 넘기는 파생 컬렉션 — useMemo 로 참조 안정화 (조기 return 앞에서 계산해 hooks 규칙 준수)
  const filteredPlans = useMemo(
    () => (selectedGroup ? plans.filter(p => p.group === selectedGroup) : plans),
    [plans, selectedGroup]
  );
  const filteredMatchings = useMemo(
    () => (selectedGroup ? myMatchings.filter(m => m.group === selectedGroup) : myMatchings),
    [myMatchings, selectedGroup]
  );
  const matchingsByGroup = useMemo(
    () => filteredMatchings.reduce((acc, m) => {
      if (!acc[m.group]) acc[m.group] = [];
      acc[m.group].push(m);
      return acc;
    }, {} as Record<string, ClassMatching[]>),
    [filteredMatchings]
  );

  const isTransitioning = fetchedDateStr !== selectedDateStr;
  if (isLoading || isTransitioning) {
    return (
      <div className="flex justify-center items-center h-[50vh] animate-fade-in">
        <span className="animate-spin text-primary-500 text-3xl">⏳</span>
      </div>
    );
  }

  const markUserPicked = () => { userPickedDateRef.current = true; };
  const handlePrevDay = () => { markUserPicked(); setSelectedDate(findNextWorkingDay(selectedDate, 'prev')); };
  const handleNextDay = () => { markUserPicked(); setSelectedDate(findNextWorkingDay(selectedDate, 'next')); };
  const handleDateSelect = (date: Date) => {
    markUserPicked();
    setSelectedDate(startOfDay(date));
    setShowCalendar(false);
  };

  // 자동으로 열어 준 그 날짜를 그대로 보고 있을 때만 이유를 밝힌다.
  const showNonWorkingDayNotice = !!autoAdjustedTo && isSameDay(selectedDate, autoAdjustedTo);

  return (
    <div className="space-y-8 animate-fade-in pb-20">
      {showNonWorkingDayNotice && (
        <NonWorkingDayNotice
          today={today}
          shownDate={selectedDate}
          holidayName={holidays[format(today, 'yyyy-MM-dd')]}
          onGoToToday={() => handleDateSelect(today)}
        />
      )}

      <TodayHeader
        selectedDate={selectedDate}
        onPrevDay={handlePrevDay}
        onNextDay={handleNextDay}
        onDateSelect={handleDateSelect}
        isReadOnly={isReadOnly}
        sevenDaysAgo={sevenDaysAgo}
        today={today}
        showCalendar={showCalendar}
        setShowCalendar={setShowCalendar}
        calendarMonth={calendarMonth}
        setCalendarMonth={setCalendarMonth}
      />

      <GroupTabs 
        myGroups={myGroups} 
        selectedGroup={selectedGroup} 
        onSelectGroup={setSelectedGroup} 
      />

      <BeneficiaryList
        matchingsByGroup={matchingsByGroup}
        beneficiaries={beneficiaries}
        todayRecords={todayRecords}
        monthlyActivities={monthlyActivities}
        expandedBenId={expandedBenId}
        setExpandedBenId={setExpandedBenId}
        currentUserId={userData?.uid || userData?.id}
        templates={templates}
        filteredPlans={filteredPlans}
        isReadOnly={isReadOnly}
        handleOpenMatchingModal={handleOpenMatchingModal}
        handleOpenEditModal={handleOpenEditModal}
        setRecordToDelete={setRecordToDelete}
        employees={employees}
        isTodayDate={isTodayDate}
        currentMinutes={currentMinutes}
        targetDateStr={selectedDateStr}
      />

      {activeModal && (
        <RecordModal
          activeModal={activeModal}
          onClose={() => setActiveModal(null)}
          onSave={handleSaveRecord}
          isReadOnly={isReadOnly}
          recordData={recordData}
          setRecordData={setRecordData}
          beneficiaryName={beneficiaries[activeModal.beneficiaryId]?.name || '미지정'}
        />
      )}

      <ConfirmModal
        open={!!recordToDelete}
        onCancel={() => setRecordToDelete(null)}
        onConfirm={handleDeleteRecord}
        title="기록 삭제"
        message="이 활동 기록을 삭제하시겠습니까?"
        confirmText="삭제"
        cancelText="취소"
        confirmColor="danger"
      />
    </div>
  );
}
