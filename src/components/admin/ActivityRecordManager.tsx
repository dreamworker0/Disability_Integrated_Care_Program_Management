import { useState, useEffect, useRef, useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth';
import { format, addMonths, subMonths, startOfMonth, endOfMonth, 
  startOfWeek, endOfWeek, eachDayOfInterval, isSameMonth, isSameDay, parseISO,
  addWeeks, subWeeks, addDays, subDays
} from 'date-fns';
import { ko } from 'date-fns/locale';
import { FileSpreadsheet, ChevronLeft, ChevronRight, UserPlus, FileText, Calendar as CalendarIcon, X } from 'lucide-react';
import { getActivityPlansByMonth } from '../../lib/firestore/activityPlans';
import { getOrganizationMembers } from '../../lib/firestore/users';
import { getOrganization } from '../../lib/firestore/organizations';
import { getCustomHolidays } from '../../lib/firestore';
import { getClassMatchings } from '../../lib/firestore/classMatchings';
import { getVoucherPaymentsByMonth } from '../../lib/firestore/voucherPayments';
import { fetchPublicHolidays } from '../../lib/holidayApi';
import type { ActivityPlan } from '../../types/activityPlan';
import type { ActivityRecord } from '../../types/activityRecord';
import type { Organization } from '../../types/organization';
import type { Beneficiary } from '../../types/beneficiary';
import type { User as AppUser } from '../../types/user';
import type { ClassMatching } from '../../types/classMatching';
import type { VoucherPayment } from '../../types/voucherPayment';
import toast from 'react-hot-toast';
import ActivityRecordModal from './ActivityRecordModal';
import ActivityCalendarCell from './ActivityCalendarCell';
import type { StaffPopoverInfo } from './ActivityCalendarCell';
import { StaffRecordPopover } from './ActivityRecord/StaffRecordPopover';
import { useMonthlyActivityRecords } from '../../hooks/firestore/useActivityRecords';
import { useBeneficiaries } from '../../hooks/firestore/useBeneficiaries';
import { confirmActivityRecord, unconfirmActivityRecord } from '../../lib/firestore/activityRecords';

const REQUIRED_SLOTS = ['오전송영', '오전', '점심', '오후1', '오후2', '오후송영'];

export default function ActivityRecordManager() {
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
  const [loading, setLoading] = useState(false);

  const yearMonth = format(currentMonth, 'yyyy-MM');
  const { records, setRecords } = useMonthlyActivityRecords(userData?.organizationId || undefined, yearMonth);
  const { beneficiaries: rawBeneficiaries } = useBeneficiaries(userData?.organizationId || undefined);
  const beneficiaries = rawBeneficiaries.filter(b => b.isActive);

  const [filterTypes, setFilterTypes] = useState<string[]>(['all']);

  // pending_review 기록 총 건수 (탭 뱃지용)
  const pendingReviewCount = records.filter(r => r.status === 'pending_review').length;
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
      const [planData, voucherData] = await Promise.all([
        getActivityPlansByMonth(userData.organizationId, yearMonth),
        getVoucherPaymentsByMonth(userData.organizationId, yearMonth)
      ]);
      
      setVoucherPayments(voucherData);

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
      // records는 실시간 리스너가 별도로 관리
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
      
      // 파라미터에서 openDate를 제거하여 모달을 닫은 후 다른 작업을 할 때 다시 열리지 않게 함
      searchParams.delete('openDate');
      setSearchParams(searchParams, { replace: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openModalDate, focusUserId]);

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

  // 매 렌더링마다 O(N) 필터링하는 대신 O(1) 조회를 위해 Map/Record 구조로 캐싱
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

  // 반별 매칭된 이용자 목록 (useMemo 적용)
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

  // 직원 기록 태그 클릭: 팝오버 열기 + 우측 패널도 해당 이용자로 업데이트
  const handleStaffRecordClick = (info: StaffPopoverInfo) => {
    // 달력 콘테이너 우측 경계 계산
    let maxRight: number | undefined;
    if (calendarContainerRef.current) {
      maxRight = calendarContainerRef.current.getBoundingClientRect().right;
    }
    setStaffPopover(maxRight !== undefined ? { ...info, maxRight } as StaffPopoverInfo & { maxRight: number } : info);
    // 우측 패널도 해당 이용자로 업데이트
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
      console.error(err);
      toast.error('상태 변경에 실패했습니다.');
    }
  };

  // 빈 셀 클릭 → 팝오버 표시 (이미 기록 있는 이용자 제외한 나머지 선택)
  const handleCellClick = (e: React.MouseEvent<HTMLDivElement>, dateStr: string) => {
    // 버튼 클릭이면 무시 (이미 openModal 처리됨)
    if ((e.target as HTMLElement).closest('button')) return;
    
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    setPopoverDate(dateStr);
    setPopoverAnchor({ top: rect.bottom + window.scrollY + 4, left: rect.left + window.scrollX });
    setSearchTerm('');
  };

  return (
    <div className="space-y-6 animate-fade-in relative">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 relative">
        <div className="sm:w-1/3">
          <h1 className="text-2xl font-bold text-surface-900 dark:text-surface-50 flex items-center gap-2">
            <FileSpreadsheet className="w-6 h-6 text-primary-500" />
            활동기록 관리
          </h1>
          <p className="text-sm text-surface-500 dark:text-surface-400 mt-1">
            활동기록을 조회하고 관리합니다. 빈 날짜를 클릭해 이용자를 추가하세요.
          </p>
        </div>
      </div>

      <div className="flex flex-col xl:flex-row gap-6">
        <div className="flex-1 flex flex-col gap-4 min-w-0">
          {/* 상단 통합 제어 영역 (필터 + 날짜 + 뷰 모드) */}
          <div className="flex flex-col sm:flex-row justify-between items-center gap-4 bg-white dark:bg-surface-900 p-3 rounded-2xl border border-surface-200 dark:border-surface-700 shadow-sm">
            {/* 왼쪽: 상태 필터 영역 */}
            <div className="flex flex-1 justify-start items-center gap-3 overflow-x-auto w-full sm:w-auto">
              <div className="flex items-center gap-2 shrink-0">
                {[
                  { id: 'all', label: '전체' },
                  { id: 'pending_review', label: '미확인', color: 'bg-amber-400' },
                  { id: 'completed', label: '기록반영', color: 'bg-emerald-500' },
                  { id: 'unrecorded', label: '계획대로', color: 'bg-surface-400' },
                ].map(f => (
                  <button
                    key={f.id}
                    onClick={() => toggleFilter(f.id)}
                    className={`whitespace-nowrap px-3 py-1.5 rounded-full text-sm font-medium transition-colors border flex items-center gap-1.5 ${
                      filterTypes.includes(f.id)
                        ? 'border-primary-500 bg-primary-50 text-primary-700 dark:bg-primary-900/20 dark:border-primary-500 dark:text-primary-300 shadow-sm' 
                        : 'border-surface-200 dark:border-surface-700 bg-white dark:bg-surface-800 hover:bg-surface-50 dark:hover:bg-surface-700 text-surface-600 dark:text-surface-400'
                    }`}
                  >
                    {f.id !== 'all' && (
                      <span className={`inline-block w-2 h-2 rounded-full shrink-0 ${f.color}`}></span>
                    )}
                    {f.label}
                    {f.id === 'pending_review' && pendingReviewCount > 0 && (
                      <span className="inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full text-[10px] font-bold bg-amber-500 text-white">
                        {pendingReviewCount}
                      </span>
                    )}
                  </button>

                ))}
                {focusUserId && (
                  <button
                    onClick={() => {
                      searchParams.delete('focusUserId');
                      setSearchParams(searchParams);
                    }}
                    className="whitespace-nowrap px-3 py-1.5 rounded-full text-sm font-medium transition-colors border border-primary-500 bg-primary-50 text-primary-700 dark:bg-primary-900/30 dark:border-primary-500/50 dark:text-primary-300 shadow-sm flex items-center gap-1 hover:bg-primary-100 dark:hover:bg-primary-900/50"
                  >
                    <span>{beneficiaries.find(b => b.id === focusUserId)?.name || '선택된 이용자'}만 보기 중</span>
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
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
                    { id: 'day', label: '일' }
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

        <div ref={calendarContainerRef} className="card p-0 overflow-hidden shadow-sm border border-surface-200 dark:border-surface-700 rounded-2xl min-w-0">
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
        <div className={`grid ${viewType === 'day' ? 'grid-cols-1' : gridColsClass} auto-rows-[minmax(100px,auto)] relative bg-surface-200 dark:bg-surface-700 gap-[1px]`}>
          {loading && (
            <div className="absolute inset-0 bg-white/50 dark:bg-surface-900/50 z-10 flex items-center justify-center backdrop-blur-sm">
              <span className="animate-spin text-primary-500 text-3xl">⏳</span>
            </div>
          )}
          {displayDays.map((day) => {
            const isCurrentMonth = isSameMonth(day, currentMonth);
            const isToday = isSameDay(day, new Date());
            const dateStr = format(day, 'yyyy-MM-dd');
            const dayPlans = plansByDate[dateStr] || [];
            const dayRecords = recordsByDate[dateStr] || [];
            const isHoliday = !!holidays[dateStr];

            return (
              <ActivityCalendarCell
                key={day.toString()}
                day={day}
                isCurrentMonth={isCurrentMonth}
                isToday={isToday}
                dateStr={dateStr}
                dayPlans={dayPlans}
                dayRecords={dayRecords}
                isHoliday={isHoliday}
                holidayName={holidays[dateStr]}
                activeClients={activeClients}
                filterTypes={filterTypes}
                orgSettings={orgSettings}
                dynamicSlots={dynamicSlots}
                getUserGroup={getUserGroup}
                openModal={openModal}
                handleCellClick={handleCellClick}
                onStaffRecordClick={handleStaffRecordClick}
              />
            );
          })}
        </div>
        </div>
      </div>

      {/* 이용자 선택 팝오버 */}
      {popoverDate && popoverAnchor && (
        <div
          ref={popoverRef}
          style={{ top: popoverAnchor.top, left: popoverAnchor.left }}
          className="fixed z-50 bg-white dark:bg-surface-800 border border-surface-200 dark:border-surface-700 rounded-xl shadow-xl p-3 w-56 animate-fade-in"
        >
          <div className="text-xs font-bold text-surface-500 dark:text-surface-400 mb-2 px-1">
            📅 {popoverDate} — 이용자 선택
          </div>
          <div className="mb-2">
            <input
              type="text"
              placeholder="이름 검색..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full text-sm py-1.5 px-3 rounded-lg border border-surface-200 dark:border-surface-700 bg-surface-50 dark:bg-surface-900 focus:outline-none focus:ring-1 focus:ring-primary-500 transition-colors"
              autoFocus
            />
          </div>
          <div className="max-h-56 overflow-y-auto space-y-0.5">
            {activeClients.length === 0 ? (
              <p className="text-xs text-surface-400 px-1 py-2">이번 달 매칭된 이용자가 없습니다.</p>
            ) : (
              activeClients
                .filter(ben => ben.name.toLowerCase().includes(searchTerm.toLowerCase()))
                .map(ben => {
                  const dayRecords = recordsByDate[popoverDate] || [];
                  const hasRecord = dayRecords.some(r => r.status !== 'hidden');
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

      {/* 우측 사이드 패널 */}
      <div className="w-full xl:w-[380px] shrink-0 sticky top-24">
        <ActivityRecordModal 
          isOpen={isModalOpen}
          onClose={() => setIsModalOpen(false)}
          selectedDate={selectedDate}
          selectedClient={selectedClient}
          clientGroup={getUserGroup(selectedClient) || ''}
          plans={plans}
          records={records}
          setRecords={setRecords}
          beneficiaries={beneficiaries}
          employees={employees}
          organizationId={userData?.organizationId || ''}
          userId={userData?.id || ''}
          dailyPlanTemplate={orgSettings.dailyPlanTemplate}
          voucherPayments={voucherPayments}
        />
      </div>

      {/* 직원 기록 팝오버 (구글 캘린더 스타일) */}
      {staffPopover && (() => {
        const popClient = beneficiaries.find(b => b.id === staffPopover.clientId);
        // pending_review 이거나 timeSlot 없는(직원 직접 기록) 데이터만 팝오버에 표시
        const staffRecordsForPopover = records.filter(
          r =>
            r.date === staffPopover.dateStr &&
            r.beneficiaryId === staffPopover.clientId &&
            r.status !== 'hidden' &&
            (r.status === 'pending_review' || !r.timeSlot)
        );
        return (
          <StaffRecordPopover
            anchor={staffPopover.anchor}
            clientName={popClient?.name || ''}
            date={staffPopover.dateStr}
            records={staffRecordsForPopover}
            employees={employees}
            onClose={() => setStaffPopover(null)}
            onToggleConfirm={handlePopoverToggleConfirm}
            maxRight={(staffPopover as StaffPopoverInfo & { maxRight?: number }).maxRight}
          />
        );
      })()}
    </div>
  </div>
  );
}
