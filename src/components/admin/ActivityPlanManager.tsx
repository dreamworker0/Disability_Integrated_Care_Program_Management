import { useState, useEffect, useRef } from 'react';
import { useAuth } from '../../hooks/useAuth';
import { 
  format, addMonths, subMonths, startOfMonth, endOfMonth, 
  startOfWeek, endOfWeek, eachDayOfInterval, isSameMonth, isSameDay, parseISO
} from 'date-fns';
import { ko } from 'date-fns/locale';
import { ChevronLeft, ChevronRight, Plus, X, Calendar as CalendarIcon, Clock, User, FileText, Trash2, Edit2, Shield, Upload, Download, FileSpreadsheet, Loader2 } from 'lucide-react';
import { getActivityPlansByMonth, addActivityPlan, updateActivityPlan, deleteActivityPlan, replaceGroupActivityPlansBatch, uploadExcelActivityPlansBatch } from '../../lib/firestore/activityPlans';
import { getBeneficiaries } from '../../lib/firestore/beneficiaries';
import { getOrganizationMembers } from '../../lib/firestore/users';
import { getCustomHolidays } from '../../lib/firestore';
import { getOrganization } from '../../lib/firestore/organizations';
import { getPrograms } from '../../lib/firestore/programs';
import { fetchPublicHolidays } from '../../lib/holidayApi';
import { TIME_SLOTS } from '../../types/activityPlan';
import { downloadActivityPlanTemplateExcel } from '../../lib/excelExport';
import type { ActivityPlan, ActivityPlanFormData, TimeSlot } from '../../types/activityPlan';
import type { Beneficiary } from '../../types/beneficiary';
import type { User as AppUser } from '../../types/user';
import type { Organization } from '../../types/organization';
import ActivityPlanDirectInputModal from './ActivityPlanDirectInputModal';
import { useConfirmStore } from '../../store/useConfirmStore';
import toast from 'react-hot-toast';

export default function ActivityPlanManager() {
  const { userData } = useAuth();
  const confirm = useConfirmStore(state => state.confirm);

  const [currentMonth, setCurrentMonth] = useState(new Date());
  const [plans, setPlans] = useState<ActivityPlan[]>([]);
  const [beneficiaries, setBeneficiaries] = useState<Beneficiary[]>([]);
  const [allGroups, setAllGroups] = useState<string[]>([]);
  const [employees, setEmployees] = useState<AppUser[]>([]);
  const [programs, setPrograms] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [holidays, setHolidays] = useState<Record<string, string>>({});

  // Modal states
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [selectedDate, setSelectedDate] = useState<Date>(new Date());
  const [editingId, setEditingId] = useState<string | null>(null);
  const [planType, setPlanType] = useState<'1:1' | 'group'>('1:1');
  const [formData, setFormData] = useState<Partial<ActivityPlanFormData>>({
    date: format(new Date(), 'yyyy-MM-dd'),
    activityType: '신체활동지원',
    startTime: '09:00',
    endTime: '12:00',
    beneficiaryId: '',
    staffUid: '',
    group: '',
    program: '',
    timeSlot: '오전',
  });

  // Group Modal & Excel states
  const [isGroupModalOpen, setIsGroupModalOpen] = useState(false);
  const [selectedGroupModal, setSelectedGroupModal] = useState<{date: Date, group: string} | null>(null);
  const [groupFormData, setGroupFormData] = useState<Record<string, string>>({});
  
  // Bulk Excel Upload states
  const [isBulkModalOpen, setIsBulkModalOpen] = useState(false);
  const [isDirectInputModalOpen, setIsDirectInputModalOpen] = useState(false);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const REQUIRED_SLOTS = ['오전송영', '오전', '점심', '오후1', '오후2', '오후송영'];

  // Excel Template Options
  const [excelStartDate, setExcelStartDate] = useState(format(startOfMonth(new Date()), 'yyyy-MM-dd'));
  const [excelEndDate, setExcelEndDate] = useState(format(endOfMonth(new Date()), 'yyyy-MM-dd'));
  const [excelExcludeWeekends, setExcelExcludeWeekends] = useState(true);
  const [excelExcludeHolidays, setExcelExcludeHolidays] = useState(true);



  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      setSelectedFile(file);
    }
  };

  const handleExcelUpload = async () => {
    if (!selectedFile || !userData?.organizationId || !userData?.id) return;
    try {
      setLoading(true);
      const XLSX = await import('xlsx');
      const buffer = await selectedFile.arrayBuffer();
      const wb = XLSX.read(buffer, { type: 'array' });
      const ws = wb.Sheets[wb.SheetNames[0]];
      const rawData = XLSX.utils.sheet_to_json(ws);
      const newPlans: ActivityPlanFormData[] = [];
      for (const row of rawData as Record<string, string | number>[]) {
        // 날짜 파싱 (예: "2026-05-01 (금)" 형식에서 "2026-05-01"만 추출)
        const dateStr = row['날짜'] ? String(row['날짜']).substring(0, 10) : undefined;
        const group = row['배정반'] ? String(row['배정반']) : undefined;
        const timeSlot = row['오전/오후'] ? String(row['오전/오후']) : undefined;
        const program = row['프로그램'] ? String(row['프로그램']) : undefined;
        if (!dateStr || !group || !timeSlot || !program) continue;
        newPlans.push({
          date: dateStr, group, timeSlot: timeSlot as TimeSlot, program,
        });
      }
      if (newPlans.length === 0) {
        toast.error('유효한 데이터가 없습니다. 엑셀 양식을 확인해주세요.');
        return;
      }
      await uploadExcelActivityPlansBatch(userData.organizationId, userData.id, newPlans);
      toast.success(`${newPlans.length}건의 일정이 업로드되었습니다.`);
      setIsBulkModalOpen(false);
      setSelectedFile(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
      fetchData();
    } catch (err) {
      console.error(err);
      toast.error('엑셀 업로드에 실패했습니다. 양식을 확인해주세요.');
    } finally {
      setLoading(false);
    }
  };

  const handleGroupClick = (e: React.MouseEvent, date: Date, group: string) => {
    e.stopPropagation();
    const dateStr = format(date, 'yyyy-MM-dd');
    const dayPlans = plans.filter(p => p.date === dateStr && p.group === group);
    const initData: Record<string, string> = {};
    REQUIRED_SLOTS.forEach(slot => {
      const p = dayPlans.find(x => x.timeSlot === slot);
      initData[slot] = p ? (p.program || '') : '';
    });
    setSelectedGroupModal({ date, group });
    setGroupFormData(initData);
    setIsGroupModalOpen(true);
  };

  const handleGroupSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedGroupModal || !userData?.organizationId || !userData?.id) return;
    const dateStr = format(selectedGroupModal.date, 'yyyy-MM-dd');
    const group = selectedGroupModal.group;
    const newPlans: ActivityPlanFormData[] = [];
    for (const slot of REQUIRED_SLOTS) {
      const program = groupFormData[slot];
      if (program && program.trim() !== '') {
        newPlans.push({ date: dateStr, group, timeSlot: slot as TimeSlot, program: program.trim() });
      }
    }
    try {
      await replaceGroupActivityPlansBatch(userData.organizationId, dateStr, group, newPlans, userData.id);
      toast.success(group + '반 일정이 저장되었습니다.');
      setIsGroupModalOpen(false);
      fetchData();
    } catch (err) {
      console.error(err);
      toast.error('일정 저장에 실패했습니다.');
    }
  };

  const fetchData = async () => {
    if (!userData?.organizationId) return;
    try {
      setLoading(true);
      const yearMonth = format(currentMonth, 'yyyy-MM');
      // 1. 월간 활동계획
      const planData = await getActivityPlansByMonth(userData.organizationId, yearMonth);
      setPlans(planData); // 관리자는 소속 기관 전체 직원의 계획 조회
      
      // 2. 당사자 목록
      const benData = await getBeneficiaries(userData.organizationId);
      setBeneficiaries(benData.filter(b => b.isActive));

      // 2-1. 반 목록 (organization.beneficiaryGroups에서 가져오기)
      const orgData = await getOrganization(userData.organizationId);
      setAllGroups((orgData as Organization)?.beneficiaryGroups || []);

      // 3. 소속 직원 목록
      const empData = await getOrganizationMembers(userData.organizationId);
      setEmployees((empData as unknown as AppUser[]).filter(e => !e.disabledAt));

      // 4. 공휴일 목록
      const year = currentMonth.getFullYear();
      const [publicHolidays, customHolidays, programsData] = await Promise.all([
        fetchPublicHolidays(year),
        getCustomHolidays(userData.organizationId),
        getPrograms(userData.organizationId)
      ]);
      
      const holidayMap: Record<string, string> = { ...publicHolidays };
      customHolidays.forEach((h) => {
        holidayMap[h.date] = h.name;
      });
      setHolidays(holidayMap);

      // 프로그램 목록 (분류표의 소분류만 추출하여 중복 제거)
      const progNames = Array.from(new Set(programsData.filter(p => p.isActive).map(p => p.subCategory)));
      setPrograms(progNames);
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

  const handlePrevMonth = () => setCurrentMonth(subMonths(currentMonth, 1));
  const handleNextMonth = () => setCurrentMonth(addMonths(currentMonth, 1));

  // Calendar Days
  const startDay = startOfWeek(startOfMonth(currentMonth), { weekStartsOn: 0 });
  const endDay = endOfWeek(endOfMonth(currentMonth), { weekStartsOn: 0 });
  const days = eachDayOfInterval({ start: startDay, end: endDay });

  const getPlansForDay = (date: Date) => {
    const dateStr = format(date, 'yyyy-MM-dd');
    return plans.filter(p => p.date === dateStr);
  };

  const handleDayClick = (date: Date) => {
    setSelectedDate(date);
    setEditingId(null);
    setPlanType('1:1');
    setFormData({
      date: format(date, 'yyyy-MM-dd'),
      activityType: '신체활동지원',
      startTime: '09:00',
      endTime: '12:00',
      beneficiaryId: beneficiaries.length > 0 ? beneficiaries[0].id : '',
      staffUid: employees.length > 0 ? (employees[0].id || employees[0].uid || '') : '', // 기본 직원 선택
      group: '',
      program: '',
      timeSlot: '오전',
    });
    setIsModalOpen(true);
  };

  const handleEditPlan = (e: React.MouseEvent, plan: ActivityPlan) => {
    e.stopPropagation();
    setSelectedDate(parseISO(plan.date));
    setEditingId(plan.id);
    setPlanType(plan.group ? 'group' : '1:1');
    setFormData({
      date: plan.date,
      activityType: plan.activityType || '신체활동지원',
      startTime: plan.startTime || '09:00',
      endTime: plan.endTime || '12:00',
      beneficiaryId: plan.beneficiaryId || '',
      staffUid: plan.staffUid || '',
      group: plan.group || '',
      program: plan.program || '',
      timeSlot: plan.timeSlot || '오전',
    });
    setIsModalOpen(true);
  };

  const handleDeletePlan = async (e: React.MouseEvent, id: string) => {
    e.stopPropagation();
    const ok = await confirm({
      title: '일정 삭제',
      message: '이 일정을 삭제하시겠습니까?',
      confirmText: '삭제',
      confirmColor: 'danger',
    });
    if (ok) {
      try {
        await deleteActivityPlan(id);
        toast.success('일정이 삭제되었습니다.');
        fetchData();
      } catch (err) {
        console.error(err);
        toast.error('삭제에 실패했습니다.');
      }
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!userData?.organizationId || !userData?.id) return;
    if (!formData.beneficiaryId) {
      toast.error('당사자를 선택해주세요.');
      return;
    }
    if (!formData.staffUid) {
      toast.error('담당 직원을 선택해주세요.');
      return;
    }

    try {
      const planData = {
        ...formData,
      } as ActivityPlanFormData;

      if (planType === '1:1') {
        delete planData.group;
        delete planData.program;
        delete planData.timeSlot;
      } else {
        delete planData.startTime;
        delete planData.endTime;
        delete planData.activityType;
      }

      if (editingId) {
        await updateActivityPlan(editingId, planData);
        toast.success('일정이 수정되었습니다.');
      } else {
        // 관리자가 추가하는 경우에도 createdBy는 로그인한 관리자, staffUid는 선택한 직원
        await addActivityPlan(userData.organizationId, userData.id, planData);
        toast.success('일정이 등록되었습니다.');
      }
      setIsModalOpen(false);
      fetchData();
    } catch (err) {
      console.error(err);
      toast.error('일정 저장에 실패했습니다.');
    }
  };

  const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'];

  const getStaffName = (uid?: string) => {
    if (!uid) return '직원 미지정';
    const emp = employees.find(e => (e.id || e.uid) === uid);
    return emp ? emp.name : '알수없음';
  };

  return (
    <div className="space-y-6 animate-fade-in">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 relative">
        <div className="sm:w-1/3">
          <h1 className="text-2xl font-bold text-surface-900 dark:text-surface-50 flex items-center gap-2">
            <CalendarIcon className="w-6 h-6 text-primary-500" />
            기관 전체 활동계획 관리
          </h1>
          <p className="text-sm text-surface-500 dark:text-surface-400 mt-1">소속 직원들의 모든 활동 일정을 조회하고 관리합니다.</p>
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

        <div className="flex items-center justify-end gap-2 w-full sm:w-1/3">
          <button 
            onClick={() => setIsDirectInputModalOpen(true)} 
            className="btn btn-outline w-full sm:w-auto shadow-sm"
          >
            <Edit2 className="w-4 h-4 mr-2" />
            일괄 입력
          </button>
          <button 
            onClick={() => { setSelectedFile(null); setIsBulkModalOpen(true); }} 
            className="btn btn-outline w-full sm:w-auto shadow-sm"
          >
            <FileSpreadsheet className="w-4 h-4 mr-2" />
            일괄 업로드
          </button>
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
        <div className="grid grid-cols-7 auto-rows-[minmax(120px,auto)] relative">
          {loading && (
            <div className="absolute inset-0 bg-white/50 dark:bg-surface-900/50 z-10 flex items-center justify-center backdrop-blur-sm">
              <span className="animate-spin text-primary-500 text-3xl">⏳</span>
            </div>
          )}
          {days.map((day, idx) => {
            const isCurrentMonth = isSameMonth(day, currentMonth);
            const isToday = isSameDay(day, new Date());
            const dayPlans = getPlansForDay(day);
            const dateStr = format(day, 'yyyy-MM-dd');
            const isHoliday = !!holidays[dateStr];

            return (
              <div 
                key={day.toString()} 
                onClick={() => handleDayClick(day)}
                className={`
                  min-h-[120px] border-b border-r border-surface-100 dark:border-surface-800 p-2 cursor-pointer transition-colors hover:bg-surface-50 dark:hover:bg-surface-800/50
                  ${!isCurrentMonth ? 'bg-surface-50/50 dark:bg-surface-900/50' : 'bg-white dark:bg-surface-900'}
                  ${idx % 7 === 6 ? 'border-r-0' : ''}
                `}
              >
                <div className="flex justify-between items-start mb-1">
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
                </div>

                <div className="flex flex-col gap-1.5 mt-2">
                  {/* 반별 뱃지 (O/X) */}
                  {allGroups.length > 0 && (
                    <div className="flex flex-wrap gap-1">
                      {allGroups.map(grp => {
                        const groupPlans = dayPlans.filter(p => p.group === grp);
                        if (groupPlans.length === 0) {
                          return (
                            <div key={grp} onClick={(e) => handleGroupClick(e, day, grp)} className="text-[10px] px-1.5 py-0.5 rounded bg-surface-100 dark:bg-surface-800 text-surface-400 dark:text-surface-500 cursor-pointer hover:bg-surface-200 dark:hover:bg-surface-700 flex items-center gap-1 transition-colors border border-transparent">
                              <span>{grp}</span>
                              <span className="font-normal">-</span>
                            </div>
                          );
                        }
                        const counts: Record<string, number> = {};
                        REQUIRED_SLOTS.forEach(s => counts[s] = 0);
                        groupPlans.forEach(p => { if (p.timeSlot && counts[p.timeSlot] !== undefined) counts[p.timeSlot]++; });
                        
                        const CORE_SLOTS = ['오전', '오후1', '오후2'];
                        const hasMissing = CORE_SLOTS.some(s => counts[s] === 0);
                        const hasDuplicate = CORE_SLOTS.some(s => counts[s] > 1);
                        const isOk = !hasMissing && !hasDuplicate;
                        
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
                        title={`${plan.startTime}~${plan.endTime} ${ben?.name} - ${plan.activityType} | 담당: ${getStaffName(plan.staffUid)}`}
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
                        <div className="truncate font-medium">{getStaffName(plan.staffUid)}</div>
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

      {/* Group Plan Modal */}
      {isGroupModalOpen && selectedGroupModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm animate-fade-in">
          <div className="bg-white dark:bg-surface-900 rounded-2xl shadow-xl w-full max-w-md overflow-hidden flex flex-col max-h-[90vh]">
            <div className="p-5 border-b border-surface-100 dark:border-surface-800 flex justify-between items-center bg-surface-50/50 dark:bg-surface-800/30">
              <h3 className="text-lg font-bold text-surface-900 dark:text-surface-50 flex items-center gap-2">
                <Edit2 className="w-5 h-5 text-primary-500" />
                {format(selectedGroupModal.date, 'M월 d일 (E)', { locale: ko })} - {selectedGroupModal.group}반
              </h3>
              <button onClick={() => setIsGroupModalOpen(false)} className="p-1 text-surface-400 hover:text-surface-600 rounded-lg hover:bg-surface-100 dark:hover:bg-surface-800">
                <X className="w-5 h-5" />
              </button>
            </div>
            
            <form id="group-plan-form" onSubmit={handleGroupSubmit} className="p-5 overflow-y-auto space-y-4">
              <div className="p-3 bg-blue-50 dark:bg-blue-900/20 text-blue-800 dark:text-blue-300 text-sm rounded-lg mb-4 flex gap-2">
                <span className="shrink-0 mt-0.5">💡</span>
                <span>시간대별 프로그램을 입력하세요. 비워두면 일정이 저장되지 않습니다. (O가 되려면 오전, 오후1, 오후2가 필수로 채워져야 합니다.)</span>
              </div>
              {REQUIRED_SLOTS.map(slot => (
                <div key={slot} className="flex items-center gap-3">
                  <label className="w-20 text-sm font-bold text-surface-700 dark:text-surface-300 text-right shrink-0">
                    {slot}
                  </label>
                  <input 
                    type="text" 
                    placeholder="프로그램명 (예: 미술교실)"
                    className="input flex-1 bg-white dark:bg-surface-900 border-surface-300"
                    value={groupFormData[slot] || ''}
                    onChange={e => setGroupFormData({...groupFormData, [slot]: e.target.value})}
                    list="program-suggestions"
                  />
                </div>
              ))}
            </form>

            <div className="p-5 border-t border-surface-100 dark:border-surface-800 bg-surface-50 dark:bg-surface-800/30 flex justify-end gap-3">
              <button type="button" onClick={() => setIsGroupModalOpen(false)} className="btn btn-outline">취소</button>
              <button type="submit" form="group-plan-form" className="btn btn-primary">전체 저장</button>
            </div>
          </div>
        </div>
      )}

      {/* Plan Modal */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm animate-fade-in">
          <div className="bg-white dark:bg-surface-900 rounded-2xl shadow-xl w-full max-w-md overflow-hidden flex flex-col">
            <div className="p-5 border-b border-surface-100 dark:border-surface-800 flex justify-between items-center bg-surface-50/50 dark:bg-surface-800/30">
              <h3 className="text-lg font-bold text-surface-900 dark:text-surface-50 flex items-center gap-2">
                {editingId ? <Edit2 className="w-5 h-5 text-primary-500" /> : <Plus className="w-5 h-5 text-primary-500" />}
                {format(selectedDate, 'M월 d일 (E)', { locale: ko })} 일정 {editingId ? '수정' : '등록'}
              </h3>
              <button onClick={() => setIsModalOpen(false)} className="p-1 text-surface-400 hover:text-surface-600 rounded-lg hover:bg-surface-100 dark:hover:bg-surface-800">
                <X className="w-5 h-5" />
              </button>
            </div>
            
            <form id="plan-form" onSubmit={handleSubmit} className="p-5 space-y-4">
              <div className="flex bg-surface-100 dark:bg-surface-800 p-1 rounded-lg">
                <button
                  type="button"
                  className={`flex-1 py-1.5 text-sm font-medium rounded-md transition-colors ${planType === '1:1' ? 'bg-white dark:bg-surface-700 shadow text-primary-600 dark:text-primary-400' : 'text-surface-500 dark:text-surface-400 hover:text-surface-700 dark:hover:text-surface-300'}`}
                  onClick={() => setPlanType('1:1')}
                >
                  1:1 활동지원
                </button>
                <button
                  type="button"
                  className={`flex-1 py-1.5 text-sm font-medium rounded-md transition-colors ${planType === 'group' ? 'bg-white dark:bg-surface-700 shadow text-amber-600 dark:text-amber-400' : 'text-surface-500 dark:text-surface-400 hover:text-surface-700 dark:hover:text-surface-300'}`}
                  onClick={() => setPlanType('group')}
                >
                  집단 주간활동
                </button>
              </div>

              <div className="space-y-1.5">
                <label className="text-sm font-medium text-surface-700 dark:text-surface-300 flex items-center gap-1">
                  <Shield className="w-4 h-4" />
                  담당 직원 선택 *
                </label>
                <select 
                  required 
                  className="input w-full bg-white dark:bg-surface-900 border-primary-200 dark:border-primary-800 focus:ring-primary-500"
                  value={formData.staffUid}
                  onChange={e => setFormData({...formData, staffUid: e.target.value})}
                >
                  <option value="" disabled>직원을 선택하세요</option>
                  {employees.map(e => (
                    <option key={e.id || e.uid} value={e.id || e.uid}>{e.name} ({e.email})</option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <label className="text-sm font-medium text-surface-700 dark:text-surface-300 flex items-center gap-1">
                  <User className="w-4 h-4" />
                  당사자 선택 *
                </label>
                <select 
                  required 
                  className="input w-full bg-white dark:bg-surface-900"
                  value={formData.beneficiaryId}
                  onChange={e => setFormData({...formData, beneficiaryId: e.target.value})}
                >
                  <option value="" disabled>당사자를 선택하세요</option>
                  {beneficiaries.map(b => (
                    <option key={b.id} value={b.id}>{b.name} ({b.disabilityType}장애)</option>
                  ))}
                </select>
              </div>

              {planType === '1:1' ? (
                <>
                  <div className="grid grid-cols-2 gap-4">
                    <div className="space-y-1.5">
                      <label className="text-sm font-medium text-surface-700 dark:text-surface-300 flex items-center gap-1">
                        <Clock className="w-4 h-4" />
                        시작 시간 *
                      </label>
                      <input 
                        type="time" 
                        required 
                        className="input w-full"
                        value={formData.startTime}
                        onChange={e => setFormData({...formData, startTime: e.target.value})}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label className="text-sm font-medium text-surface-700 dark:text-surface-300 flex items-center gap-1">
                        <Clock className="w-4 h-4" />
                        종료 시간 *
                      </label>
                      <input 
                        type="time" 
                        required 
                        className="input w-full"
                        value={formData.endTime}
                        onChange={e => setFormData({...formData, endTime: e.target.value})}
                      />
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-sm font-medium text-surface-700 dark:text-surface-300 flex items-center gap-1">
                      <FileText className="w-4 h-4" />
                      활동 유형 *
                    </label>
                    <select 
                      required 
                      className="input w-full"
                      value={formData.activityType}
                      onChange={e => setFormData({...formData, activityType: e.target.value})}
                    >
                      <option value="신체활동지원">신체활동지원 (목욕, 세면, 식사 등)</option>
                      <option value="가사활동지원">가사활동지원 (청소, 세탁, 취사 등)</option>
                      <option value="사회활동지원">사회활동지원 (등하교, 출퇴근, 외출 동행 등)</option>
                      <option value="기타활동지원">기타활동지원</option>
                    </select>
                  </div>
                </>
              ) : (
                <>
                  <div className="space-y-1.5">
                    <label className="text-sm font-medium text-surface-700 dark:text-surface-300 flex items-center gap-1">
                      <Clock className="w-4 h-4" />
                      시간대 *
                    </label>
                    <select 
                      required 
                      className="input w-full bg-white dark:bg-surface-900"
                      value={formData.timeSlot}
                      onChange={e => setFormData({...formData, timeSlot: e.target.value as TimeSlot})}
                    >
                      {TIME_SLOTS.map(slot => (
                        <option key={slot} value={slot}>{slot}</option>
                      ))}
                    </select>
                  </div>
                  
                  <div className="space-y-1.5">
                    <label className="text-sm font-medium text-surface-700 dark:text-surface-300 flex items-center gap-1">
                      <User className="w-4 h-4" />
                      반 이름 *
                    </label>
                    <input 
                      type="text" 
                      required 
                      placeholder="예: A, 하늘, 햇살 등"
                      className="input w-full"
                      value={formData.group}
                      onChange={e => setFormData({...formData, group: e.target.value})}
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-sm font-medium text-surface-700 dark:text-surface-300 flex items-center gap-1">
                      <FileText className="w-4 h-4" />
                      프로그램명 *
                    </label>
                    <input 
                      type="text" 
                      required 
                      placeholder="예: 미술교실, 딸기따기체험 등"
                      className="input w-full bg-white dark:bg-surface-900 border-surface-300"
                      value={formData.program}
                      onChange={e => setFormData({...formData, program: e.target.value})}
                      list="program-suggestions"
                    />
                  </div>
                </>
              )}
            </form>

            <div className="p-5 border-t border-surface-100 dark:border-surface-800 bg-surface-50 dark:bg-surface-800/30 flex justify-end gap-3">
              <button type="button" onClick={() => setIsModalOpen(false)} className="btn btn-outline">
                취소
              </button>
              <button type="submit" form="plan-form" className="btn btn-primary">
                {editingId ? '수정 내용 저장' : '일정 등록'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Direct Input Modal */}
      <ActivityPlanDirectInputModal
        isOpen={isDirectInputModalOpen}
        onClose={() => setIsDirectInputModalOpen(false)}
        allGroups={allGroups}
        programs={programs}
        holidays={holidays}
        organizationId={userData?.organizationId || ''}
        userId={userData?.id || ''}
        onSuccess={fetchData}
        existingPlans={plans}
        currentMonth={currentMonth}
      />

      {/* Excel Bulk Upload Modal */}
      {isBulkModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm animate-fade-in">
          <div className="bg-white dark:bg-surface-900 rounded-2xl shadow-xl w-full max-w-lg overflow-hidden flex flex-col">
            {/* 헤더 */}
            <div className="px-6 py-4 bg-primary-600 flex items-center justify-between">
              <h2 className="text-lg font-bold text-white flex items-center gap-2">
                <FileSpreadsheet className="w-5 h-5" />
                활동계획 엑셀 일괄 업로드
              </h2>
              <button
                onClick={() => { setIsBulkModalOpen(false); setSelectedFile(null); }}
                className="text-white/80 hover:text-white transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            
            <div className="p-6 space-y-6 overflow-y-auto max-h-[70vh]">
              {/* Step 1 */}
              <div className="flex gap-4">
                <div className="flex-shrink-0 w-7 h-7 rounded-full bg-primary-100 dark:bg-primary-900/40 text-primary-600 dark:text-primary-400 flex items-center justify-center text-sm font-bold">
                  1
                </div>
                <div className="flex-1 space-y-3">
                  <p className="font-semibold text-surface-900 dark:text-surface-50">엑셀 양식 다운로드 (자동 생성)</p>
                  <p className="text-sm text-surface-500 dark:text-surface-400">기간을 지정하면 해당 날짜별, 반별, 시간대별 행이 미리 생성된 양식을 받을 수 있습니다.</p>
                  
                  <div className="bg-surface-50 dark:bg-surface-800/50 p-3 rounded-lg border border-surface-200 dark:border-surface-700 space-y-3 mt-2">
                    <div className="flex flex-col gap-3">
                      <div className="flex items-center gap-2">
                        <input
                          type="date"
                          value={excelStartDate}
                          onChange={(e) => setExcelStartDate(e.target.value)}
                          className="input flex-1 text-sm py-1.5 px-2 bg-white dark:bg-surface-900"
                        />
                        <span className="text-surface-500 font-medium">~</span>
                        <input
                          type="date"
                          value={excelEndDate}
                          onChange={(e) => setExcelEndDate(e.target.value)}
                          className="input flex-1 text-sm py-1.5 px-2 bg-white dark:bg-surface-900"
                        />
                      </div>
                      <div className="flex items-center gap-4">
                        <label className="flex items-center gap-2 text-sm text-surface-700 dark:text-surface-300 cursor-pointer select-none w-fit">
                          <input
                            type="checkbox"
                            checked={excelExcludeWeekends}
                            onChange={(e) => setExcelExcludeWeekends(e.target.checked)}
                            className="rounded border-surface-300 text-primary-600 focus:ring-primary-500 w-4 h-4"
                          />
                          <span>주말(토/일) 제외하기</span>
                        </label>
                        <label className="flex items-center gap-2 text-sm text-surface-700 dark:text-surface-300 cursor-pointer select-none w-fit">
                          <input
                            type="checkbox"
                            checked={excelExcludeHolidays}
                            onChange={(e) => setExcelExcludeHolidays(e.target.checked)}
                            className="rounded border-surface-300 text-primary-600 focus:ring-primary-500 w-4 h-4"
                          />
                          <span>공휴일 제외하기</span>
                        </label>
                      </div>
                    </div>
                  </div>

                  <button
                    onClick={() => downloadActivityPlanTemplateExcel('활동계획_업로드양식', {
                      groups: allGroups,
                      programs: programs,
                      startDate: new Date(excelStartDate),
                      endDate: new Date(excelEndDate),
                      excludeWeekends: excelExcludeWeekends,
                      excludeHolidays: excelExcludeHolidays,
                      holidays: holidays
                    })}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-primary-600 hover:bg-primary-700 text-white text-sm font-medium transition-colors shadow-sm mt-2"
                  >
                    <Download className="w-4 h-4" />
                    기간 지정 양식 받기
                  </button>
                </div>
              </div>

              <div className="border-t border-surface-100 dark:border-surface-800" />

              {/* Step 2 */}
              <div className="flex gap-4">
                <div className="flex-shrink-0 w-7 h-7 rounded-full bg-primary-100 dark:bg-primary-900/40 text-primary-600 dark:text-primary-400 flex items-center justify-center text-sm font-bold">
                  2
                </div>
                <div className="flex-1 space-y-3">
                  <p className="font-semibold text-surface-900 dark:text-surface-50">안내 사항</p>
                  <p className="text-sm text-surface-500 dark:text-surface-400">각 열을 아래 형식에 맞게 작성하세요. <span className="font-medium text-surface-700 dark:text-surface-300">모든 항목은 필수입니다.</span></p>
                  <div className="overflow-x-auto rounded-lg border border-surface-200 dark:border-surface-700">
                    <table className="w-full text-xs">
                      <thead>
                        <tr className="bg-surface-50 dark:bg-surface-800">
                          {['날짜', '배정반', '오전/오후', '프로그램'].map(h => (
                            <th key={h} className="px-3 py-2 text-left font-semibold text-surface-600 dark:text-surface-300 border-b border-surface-200 dark:border-surface-700">{h}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        <tr className="text-surface-500 dark:text-surface-400">
                          <td className="px-3 py-2">2024-05-01</td>
                          <td className="px-3 py-2">A</td>
                          <td className="px-3 py-2">오전</td>
                          <td className="px-3 py-2">미술교실</td>
                        </tr>
                        <tr className="text-surface-400 dark:text-surface-500 bg-surface-50/50 dark:bg-surface-800/30">
                          <td className="px-3 py-2">2024-05-01</td>
                          <td className="px-3 py-2">B</td>
                          <td className="px-3 py-2">점심</td>
                          <td className="px-3 py-2">점심식사</td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                  <p className="text-xs text-surface-400">오전/오후 가능 값: <code className="bg-surface-100 dark:bg-surface-800 px-1 rounded">오전송영</code>, <code className="bg-surface-100 dark:bg-surface-800 px-1 rounded">오전</code>, <code className="bg-surface-100 dark:bg-surface-800 px-1 rounded">점심</code>, <code className="bg-surface-100 dark:bg-surface-800 px-1 rounded">오후1</code>, <code className="bg-surface-100 dark:bg-surface-800 px-1 rounded">오후2</code>, <code className="bg-surface-100 dark:bg-surface-800 px-1 rounded">오후송영</code></p>
                  <p className="text-xs text-amber-600 dark:text-amber-400">※ 필수 항목 누락 시 해당 줄은 무시됩니다.</p>
                </div>
              </div>

              <div className="border-t border-surface-100 dark:border-surface-800" />

              {/* Step 3 */}
              <div className="flex gap-4">
                <div className="flex-shrink-0 w-7 h-7 rounded-full bg-primary-100 dark:bg-primary-900/40 text-primary-600 dark:text-primary-400 flex items-center justify-center text-sm font-bold">
                  3
                </div>
                <div className="flex-1 space-y-3">
                  <p className="font-semibold text-surface-900 dark:text-surface-50">작성된 엑셀 업로드</p>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className={`w-full rounded-xl border-2 border-dashed p-6 flex flex-col items-center gap-3 cursor-pointer transition-all ${
                      selectedFile
                        ? 'border-primary-400 bg-primary-50 dark:bg-primary-900/20'
                        : 'border-surface-300 dark:border-surface-600 bg-surface-50 dark:bg-surface-800/50 hover:border-primary-400 hover:bg-primary-50 dark:hover:bg-primary-900/20'
                    }`}
                  >
                    {selectedFile ? (
                      <>
                        <FileSpreadsheet className="w-8 h-8 text-primary-500" />
                        <div className="text-center">
                          <p className="text-sm font-semibold text-primary-600 dark:text-primary-400">{selectedFile.name}</p>
                          <p className="text-xs text-primary-500 dark:text-primary-500 mt-0.5">클릭하여 다른 파일로 변경</p>
                        </div>
                      </>
                    ) : (
                      <>
                        <Upload className="w-8 h-8 text-surface-400" />
                        <div className="text-center">
                          <p className="text-sm font-semibold text-surface-700 dark:text-surface-300">파일 첨부하기</p>
                          <p className="text-xs text-surface-400 mt-0.5">.xlsx 또는 .xls 파일을 클릭하여 선택하세요</p>
                        </div>
                      </>
                    )}
                  </button>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".xlsx,.xls"
                    onChange={handleFileSelect}
                    className="hidden"
                  />
                </div>
              </div>
            </div>

            {/* 푸터 */}
            <div className="px-6 py-4 border-t border-surface-100 dark:border-surface-800 bg-surface-50 dark:bg-surface-800/30 flex justify-end gap-3">
              <button
                type="button"
                onClick={() => { setIsBulkModalOpen(false); setSelectedFile(null); }}
                className="btn btn-outline"
                disabled={loading}
              >
                취소
              </button>
              <button
                type="button"
                onClick={handleExcelUpload}
                disabled={!selectedFile || loading}
                className="btn btn-primary"
              >
                {loading ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : <Upload className="w-4 h-4 mr-2" />}
                {loading ? '업로드 중...' : '업로드'}
              </button>
            </div>
          </div>
        </div>
      )}

      <datalist id="program-suggestions">
        {programs.map(p => <option key={p} value={p} />)}
      </datalist>
    </div>
  );
}
