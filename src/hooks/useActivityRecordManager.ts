import { useState, useEffect, useMemo, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import { format, addMonths, subMonths, startOfMonth, endOfMonth, startOfWeek, endOfWeek, eachDayOfInterval, isSameMonth, parseISO, addWeeks, subWeeks, addDays, subDays } from 'date-fns';
import { useAuth } from './useAuth';
import { getActivityPlansByMonth } from '../lib/firestore/activityPlans';
import { getOrganizationMembers } from '../lib/firestore/users';
import { getOrganization } from '../lib/firestore/organizations';
import { getCustomHolidays } from '../lib/firestore';
import { getClassMatchings } from '../lib/firestore/classMatchings';
import { getVoucherPaymentsByMonth } from '../lib/firestore/voucherPayments';
import { getDailyPlanTemplates } from '../lib/firestore/dailyPlanTemplates';
import { getBeneficiaryMonthlyActivitiesByMonth } from '../lib/firestore/beneficiaryMonthlyActivities';
import { fetchPublicHolidays } from '../lib/holidayApi';
import { useMonthlyActivityRecords } from './firestore/useActivityRecords';
import { useBeneficiaries } from './firestore/useBeneficiaries';
import { confirmActivityRecord, unconfirmActivityRecord, batchUpdateProgramByDateAndSlots } from '../lib/firestore/activityRecords';
import toast from 'react-hot-toast';
import type { ActivityPlan } from '../types/activityPlan';
import type { ClassMatching } from '../types/classMatching';
import type { User as AppUser } from '../types/user';
import type { VoucherPayment } from '../types/voucherPayment';
import type { ActivityRecord } from '../types/activityRecord';
import type { Organization } from '../types/organization';
import type { StaffPopoverInfo } from '../components/admin/ActivityCalendarCell';
import type { BeneficiaryMonthlyActivity } from '../types/beneficiaryMonthlyActivity';
import { logger } from '../lib/logger';

const REQUIRED_SLOTS = ['오전송영', '오전', '점심', '오후1', '오후2', '오후송영'];

export function useActivityRecordManager() {
  const { userData } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const focusUserId = searchParams.get('focusUserId');
  const focusMonth = searchParams.get('month');
  const openModalDate = searchParams.get('openDate');
  
  const [currentMonth, setCurrentMonth] = useState(() => {
    if (focusMonth) {
      const parsedDate = parseISO(focusMonth + '-01');
      if (!isNaN(parsedDate.getTime())) {
        return parsedDate;
      }
    }
    return new Date();
  });
  const [plans, setPlans] = useState<ActivityPlan[]>([]);
  const [classMatchings, setClassMatchings] = useState<ClassMatching[]>([]);
  const [employees, setEmployees] = useState<AppUser[]>([]);
  const [holidays, setHolidays] = useState<Record<string, string>>({});
  const [orgSettings, setOrgSettings] = useState<{ excludeWeekends: boolean; excludeHolidays: boolean; dailyPlanTemplate?: { id: string; name: string; startTime: string; endTime: string; }[] }>({ excludeWeekends: true, excludeHolidays: true });
  const [voucherPayments, setVoucherPayments] = useState<VoucherPayment[]>([]);
  const [dailyPlanTemplatesData, setDailyPlanTemplatesData] = useState<import('../types/dailyPlanTemplate').DailyPlanTemplate[]>([]);
  const [monthlyActivities, setMonthlyActivities] = useState<BeneficiaryMonthlyActivity[]>([]);
  const [loading, setLoading] = useState(false);

  const yearMonth = format(currentMonth, 'yyyy-MM');
  const { records, setRecords } = useMonthlyActivityRecords(userData?.organizationId || undefined, yearMonth);
  const { beneficiaries: rawBeneficiaries } = useBeneficiaries(userData?.organizationId || undefined);
  const beneficiaries = rawBeneficiaries.filter(b => b.isActive);

  const [filterTypes, setFilterTypes] = useState<string[]>(['all']);

  // pending_review 기록 총 건수 (탭 뱃지용)
  const pendingReviewCount = records.filter(r => r.status !== 'completed' && r.status !== 'hidden').length;
  const [viewType, setViewType] = useState<'month' | 'week' | 'day'>('month');

  const toggleFilter = (id: string) => {
    if (id === 'all') {
      setFilterTypes(['all']);
    } else {
      let newFilters = filterTypes.filter(f => f !== 'all');
      if (newFilters.includes(id)) {
        newFilters = newFilters.filter(f => f !== id);
      } else {
        newFilters.push(id);
      }
      if (newFilters.length === 0) {
        newFilters = ['all'];
      }
      setFilterTypes(newFilters);
    }
  };

  // 기록 입력 모달
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [selectedDate, setSelectedDate] = useState('');
  const [selectedClient, setSelectedClient] = useState('');

  // 공통 프로그램 변경 모달
  const [isCommonProgramModalOpen, setIsCommonProgramModalOpen] = useState(false);

  // 이용자 선택 팝오버
  const [popoverDate, setPopoverDate] = useState<string | null>(null);
  const [popoverAnchor, setPopoverAnchor] = useState<{ top: number; left: number } | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const popoverRef = useRef<HTMLDivElement>(null);

  // 직원 기록 팝오버
  const [staffPopover, setStaffPopover] = useState<StaffPopoverInfo | null>(null);
  // 달력 콘테이너 ref (팝오버 우측 경계 제한용)
  const calendarContainerRef = useRef<HTMLDivElement>(null);

  const fetchData = async () => {
    if (!userData?.organizationId) return;
    try {
      setLoading(true);
      const yearMonth = format(currentMonth, 'yyyy-MM');
      const [planData, voucherData, tmplData, monthlyActivitiesData] = await Promise.all([
        getActivityPlansByMonth(userData.organizationId, yearMonth),
        getVoucherPaymentsByMonth(userData.organizationId, yearMonth),
        getDailyPlanTemplates(userData.organizationId),
        getBeneficiaryMonthlyActivitiesByMonth(userData.organizationId, yearMonth)
      ]);
      
      setVoucherPayments(voucherData);
      setDailyPlanTemplatesData(tmplData);
      setMonthlyActivities(monthlyActivitiesData);

      const matchingData = await getClassMatchings(userData.organizationId, yearMonth);
      setClassMatchings(matchingData);

      const orgData = await getOrganization(userData.organizationId) as Organization;
      setOrgSettings({
        excludeWeekends: orgData?.excludeWeekends ?? true,
        excludeHolidays: orgData?.excludeHolidays ?? true,
        dailyPlanTemplate: orgData?.dailyPlanTemplate,
      });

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
      logger.error('Error fetching data:', error);
        toast.error('데이터를 불러오지 못했습니다.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentMonth, userData?.organizationId]);

  useEffect(() => {
    if (focusMonth) {
      const parsedDate = parseISO(focusMonth + '-01');
      if (!isNaN(parsedDate.getTime()) && !isSameMonth(parsedDate, currentMonth)) {
        setCurrentMonth(parsedDate);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusMonth]);

  useEffect(() => {
    if (openModalDate && focusUserId && !isModalOpen) {
      setSelectedDate(openModalDate);
      setSelectedClient(focusUserId);
      setIsModalOpen(true);
      
      searchParams.delete('openDate');
      setSearchParams(searchParams, { replace: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openModalDate, focusUserId]);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (popoverRef.current && !popoverRef.current.contains(e.target as Node)) {
        setPopoverDate(null);
      }
    };
    if (popoverDate) document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [popoverDate]);

  const handlePrevMonth = () => {
    if (viewType === 'month') setCurrentMonth(subMonths(currentMonth, 1));
    else if (viewType === 'week') setCurrentMonth(subWeeks(currentMonth, 1));
    else setCurrentMonth(subDays(currentMonth, 1));
  };
  const handleNextMonth = () => {
    if (viewType === 'month') setCurrentMonth(addMonths(currentMonth, 1));
    else if (viewType === 'week') setCurrentMonth(addWeeks(currentMonth, 1));
    else setCurrentMonth(addDays(currentMonth, 1));
  };

  /** 공통 프로그램 일괄 변경 핸들러 */
  const handleCommonProgramSubmit = async (date: string, timeSlots: string[], program: string) => {
    if (!userData?.organizationId) return;
    try {
      const count = await batchUpdateProgramByDateAndSlots(
        userData.organizationId,
        date,
        timeSlots,
        program
      );
      if (count === 0) {
        toast.error('해당 날짜/시간대에 변경할 기록이 없습니다.');
      } else {
        toast.success(`${count}건의 활동기록 프로그램이 변경되었습니다.`);
        setIsCommonProgramModalOpen(false);
        // records 실시간 리스너가 자동으로 갱신하므로 별도 fetch 불필요
      }
    } catch (error) {
      logger.error('공통 프로그램 변경 오류:', error);
      toast.error('프로그램 변경에 실패했습니다.');
    }
  };

  /** 기존 기록에서 프로그램명 고유 목록 추출 (자동완성용) */
  const programNames = Array.from(
    new Set(records.filter(r => r.programCategory).map(r => r.programCategory))
  );

  const displayDays = useMemo(() => {
    let startDay, endDay;
    if (viewType === 'month') {
      startDay = startOfWeek(startOfMonth(currentMonth), { weekStartsOn: 0 });
      endDay = endOfWeek(endOfMonth(currentMonth), { weekStartsOn: 0 });
    } else if (viewType === 'week') {
      startDay = startOfWeek(currentMonth, { weekStartsOn: 0 });
      endDay = endOfWeek(currentMonth, { weekStartsOn: 0 });
    } else {
      startDay = currentMonth;
      endDay = currentMonth;
    }
    
    const days = eachDayOfInterval({ start: startDay, end: endDay });
    return days.filter(day => {
      if (orgSettings.excludeWeekends) {
        const dayOfWeek = day.getDay();
        return dayOfWeek !== 0 && dayOfWeek !== 6;
      }
      return true;
    });
  }, [currentMonth, viewType, orgSettings.excludeWeekends]);

  const WEEKDAYS = orgSettings.excludeWeekends ? ['월', '화', '수', '목', '금'] : ['일', '월', '화', '수', '목', '금', '토'];
  const gridColsClass = orgSettings.excludeWeekends ? 'grid-cols-5' : 'grid-cols-7';
  const colsCount = orgSettings.excludeWeekends ? 5 : 7;

  const plansByDate = useMemo(() => {
    const map: Record<string, ActivityPlan[]> = {};
    plans.forEach(p => {
      if (!map[p.date]) map[p.date] = [];
      map[p.date].push(p);
    });
    return map;
  }, [plans]);

  const recordsByDate = useMemo(() => {
    const map: Record<string, ActivityRecord[]> = {};
    records.forEach(r => {
      if (!map[r.date]) map[r.date] = [];
      map[r.date].push(r);
    });
    return map;
  }, [records]);

  const activeClients = useMemo(() => {
    const matchedBeneficiaryIds = new Set(classMatchings.filter(m => m.group).map(m => m.beneficiaryId));
    let clients = beneficiaries.filter(b => matchedBeneficiaryIds.has(b.id));
    if (focusUserId) {
      clients = clients.filter(b => b.id === focusUserId);
    }
    return clients;
  }, [classMatchings, beneficiaries, focusUserId]);

  const getUserGroup = useMemo(() => {
    const groupMap = new Map(classMatchings.map(m => [m.beneficiaryId, m.group]));
    return (clientId: string) => groupMap.get(clientId);
  }, [classMatchings]);

  const dynamicSlots = useMemo(() => {
    return orgSettings.dailyPlanTemplate?.length 
      ? orgSettings.dailyPlanTemplate.map(t => t.name) 
      : REQUIRED_SLOTS;
  }, [orgSettings.dailyPlanTemplate]);

  const openModal = (dateStr: string, clientId: string) => {
    setSelectedDate(dateStr);
    setSelectedClient(clientId);
    setPopoverDate(null);
    setIsModalOpen(true);
  };

  const handleStaffRecordClick = (info: StaffPopoverInfo) => {
    let maxRight: number | undefined;
    if (calendarContainerRef.current) {
      maxRight = calendarContainerRef.current.getBoundingClientRect().right;
    }
    setStaffPopover(maxRight !== undefined ? { ...info, maxRight } as StaffPopoverInfo & { maxRight: number } : info);
    setSelectedDate(info.dateStr);
    setSelectedClient(info.clientId);
    setPopoverDate(null);
    setIsModalOpen(true);
  };

  const handlePopoverToggleConfirm = async (recordId: string, currentStatus: string) => {
    try {
      if (currentStatus === 'completed') {
        await unconfirmActivityRecord(recordId);
        setRecords(prev => prev.map(r => r.id === recordId ? { ...r, status: 'pending_review' } : r));
        toast.success('확인이 취소되었습니다.');
      } else {
        await confirmActivityRecord(recordId);
        setRecords(prev => prev.map(r => r.id === recordId ? { ...r, status: 'completed' } : r));
        toast.success('확인 처리되었습니다.');
      }
    } catch (err) {
      logger.error(err);
        toast.error('상태 변경에 실패했습니다.');
    }
  };

  const handleCellClick = (e: React.MouseEvent<HTMLDivElement>, dateStr: string) => {
    if ((e.target as HTMLElement).closest('button')) return;
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    setPopoverDate(dateStr);
    setPopoverAnchor({ top: rect.bottom + window.scrollY + 4, left: rect.left + window.scrollX });
    setSearchTerm('');
  };

  return {
    userData,
    searchParams,
    setSearchParams,
    focusUserId,
    currentMonth,
    setCurrentMonth,
    plans,
    classMatchings,
    employees,
    holidays,
    orgSettings,
    voucherPayments,
    loading,
    records,
    setRecords,
    beneficiaries,
    filterTypes,
    toggleFilter,
    pendingReviewCount,
    viewType,
    setViewType,
    isModalOpen,
    setIsModalOpen,
    selectedDate,
    setSelectedDate,
    selectedClient,
    setSelectedClient,
    popoverDate,
    setPopoverDate,
    popoverAnchor,
    setPopoverAnchor,
    searchTerm,
    setSearchTerm,
    popoverRef,
    staffPopover,
    setStaffPopover,
    calendarContainerRef,
    displayDays,
    WEEKDAYS,
    gridColsClass,
    colsCount,
    plansByDate,
    recordsByDate,
    activeClients,
    dynamicSlots,
    getUserGroup,
    openModal,
    handleStaffRecordClick,
    handlePopoverToggleConfirm,
    handleCellClick,
    handlePrevMonth,
    handleNextMonth,
    dailyPlanTemplatesData,
    monthlyActivities,
    isCommonProgramModalOpen,
    setIsCommonProgramModalOpen,
    handleCommonProgramSubmit,
    programNames
  };
}
