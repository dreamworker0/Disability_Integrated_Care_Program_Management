import React, { useState, useEffect, useCallback } from 'react';
import { useTodayDashboard } from '../../hooks/useTodayDashboard';
import { useAuth } from '../../hooks/useAuth';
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

  const isNonWorkingDay = useCallback((date: Date): boolean => {
    if (isWeekend(date)) return true;
    const dateStr = format(date, 'yyyy-MM-dd');
    return !!holidays[dateStr];
  }, [holidays]);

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

  const currentMinutes = currentTime.getHours() * 60 + currentTime.getMinutes();

  const [recordData, setRecordData] = useState<RecordFormData>({
    bodyTemp: '36.5',
    supportContent: '',
    notes: '',
    startTime: '',
    endTime: '',
  });

  const [recordToDelete, setRecordToDelete] = useState<string | null>(null);

  const handleOpenMatchingModal = (match: ClassMatching) => {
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
    });
  };

  const handleOpenEditModal = (record: ActivityRecord) => {
    setActiveModal({
      mode: 'edit',
      source: 'matching',
      beneficiaryId: record.beneficiaryId,
      recordId: record.id,
      defaultStartTime: record.startTime || '',
      defaultEndTime: record.endTime || '',
    });
    setRecordData({
      bodyTemp: record.bodyTemp || '36.5',
      supportContent: record.supportContent || '',
      notes: record.specialNote || '',
      startTime: record.startTime || '',
      endTime: record.endTime || '',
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
        programCategory: '',
        supportContent: recordData.supportContent,
        bodyTemp: recordData.bodyTemp,
        specialNote: recordData.notes,
        paymentApproved: false,
        paymentModified: false,
        ...(activeModal.mode === 'create' && { status: 'pending_review' as const }),
      };

      if (activeModal.mode === 'edit' && activeModal.recordId) {
        await updateActivityRecord(activeModal.recordId, recordPayload);
        toast.success('활동 일지가 수정되었습니다.');
      } else {
        await addActivityRecord(userData.organizationId, userData.id, recordPayload);
        toast.success('활동 일지가 등록되었습니다.');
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

  const isTransitioning = fetchedDateStr !== selectedDateStr;
  if (isLoading || isTransitioning) {
    return (
      <div className="flex justify-center items-center h-[50vh] animate-fade-in">
        <span className="animate-spin text-primary-500 text-3xl">⏳</span>
      </div>
    );
  }

  const handlePrevDay = () => setSelectedDate(findNextWorkingDay(selectedDate, 'prev'));
  const handleNextDay = () => setSelectedDate(findNextWorkingDay(selectedDate, 'next'));
  const handleDateSelect = (date: Date) => {
    setSelectedDate(startOfDay(date));
    setShowCalendar(false);
  };

  const filteredPlans = selectedGroup ? plans.filter(p => p.group === selectedGroup) : plans;
  const filteredMatchings = selectedGroup ? myMatchings.filter(m => m.group === selectedGroup) : myMatchings;

  const matchingsByGroup = filteredMatchings.reduce((acc, m) => {
    if (!acc[m.group]) acc[m.group] = [];
    acc[m.group].push(m);
    return acc;
  }, {} as Record<string, ClassMatching[]>);

  return (
    <div className="space-y-8 animate-fade-in pb-20">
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
