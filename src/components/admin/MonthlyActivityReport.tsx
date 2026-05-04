import React, { useState, useEffect, useRef } from 'react';
import { useAuth } from '../../hooks/useAuth';
import { format, startOfMonth, endOfMonth, eachDayOfInterval, differenceInMinutes, parse, isWeekend } from 'date-fns';
import { ko } from 'date-fns/locale';
import { FileText, Printer, ChevronLeft, ChevronRight, Search, Download } from 'lucide-react';
import { getActivityPlansByMonth } from '../../lib/firestore/activityPlans';
import { getBeneficiaries } from '../../lib/firestore/beneficiaries';
import { getOrganizationMembers } from '../../lib/firestore/users';
import { getPrograms } from '../../lib/firestore/programs';
import { getClassMatchings } from '../../lib/firestore/classMatchings';
import { fetchPublicHolidays } from '../../lib/holidayApi';
import type { ActivityPlan } from '../../types/activityPlan';
import type { Beneficiary } from '../../types/beneficiary';
import type { User as AppUser } from '../../types/user';
import type { Program } from '../../types/program';
import type { ClassMatching } from '../../types/classMatching';
import { downloadMonthlyActivityRecordExcel } from '../../lib/excelExport';
import toast from 'react-hot-toast';

const REQUIRED_SLOTS = ['오전송영', '오전', '점심', '오후1', '오후2', '오후송영'];

const DEFAULT_TIMES: Record<string, { start: string, end: string }> = {
  '오전송영': { start: '09:00', end: '09:30' },
  '오전': { start: '09:30', end: '12:00' },
  '점심': { start: '12:00', end: '13:00' },
  '오후1': { start: '13:00', end: '15:00' },
  '오후2': { start: '15:00', end: '17:30' },
  '오후송영': { start: '17:30', end: '18:00' }
};

const calculateDurationHours = (start: string, end: string) => {
  if (!start || !end) return 0;
  try {
    const s = parse(start, 'HH:mm', new Date());
    const e = parse(end, 'HH:mm', new Date());
    const diff = differenceInMinutes(e, s);
    return diff > 0 ? diff / 60 : 0;
  } catch {
    return 0;
  }
};

export default function MonthlyActivityReport() {
  const { userData } = useAuth();
  
  const [currentMonth, setCurrentMonth] = useState(new Date());
  const [selectedClient, setSelectedClient] = useState('');
  
  const [plans, setPlans] = useState<ActivityPlan[]>([]);
  const [beneficiaries, setBeneficiaries] = useState<Beneficiary[]>([]);
  const [classMatchings, setClassMatchings] = useState<ClassMatching[]>([]);
  const [programs, setPrograms] = useState<Program[]>([]);
  const [employees, setEmployees] = useState<AppUser[]>([]);
  const [holidays, setHolidays] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(false);

  const printRef = useRef<HTMLDivElement>(null);

  const fetchData = async () => {
    if (!userData?.organizationId) return;
    try {
      setLoading(true);
      const yearMonth = format(currentMonth, 'yyyy-MM');
      
      const [planData, benData, matchData, progData, empData, holidayData] = await Promise.all([
        getActivityPlansByMonth(userData.organizationId, yearMonth),
        getBeneficiaries(userData.organizationId),
        getClassMatchings(userData.organizationId, yearMonth),
        getPrograms(userData.organizationId),
        getOrganizationMembers(userData.organizationId),
        fetchPublicHolidays(currentMonth.getFullYear())
      ]);
      
      setPlans(planData);
      setBeneficiaries(benData.filter(b => b.isActive));
      setClassMatchings(matchData);
      setPrograms(progData);
      setEmployees(empData as unknown as AppUser[]);
      setHolidays(holidayData);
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

  const handlePrevMonth = () => setCurrentMonth(new Date(currentMonth.getFullYear(), currentMonth.getMonth() - 1, 1));
  const handleNextMonth = () => setCurrentMonth(new Date(currentMonth.getFullYear(), currentMonth.getMonth() + 1, 1));

  const handlePrint = () => {
    if (!selectedClient) {
      toast.error('이용자를 먼저 선택해주세요.');
      return;
    }
    window.print();
  };

  const handleExcelDownload = async () => {
    if (!selectedClient || !client) {
      toast.error('이용자를 먼저 선택해주세요.');
      return;
    }
    
    // Create the data payload for Excel export using calculated variables
    const excelData = {
      month: format(currentMonth, 'yyyy-MM'),
      clientName: client.name,
      providerName: assignedStaff?.name || '',
      allottedHours: client.allottedHours || 0,
      totalInternalTime,
      totalExternalTime,
      totalCoopTime,
      totalTransTime,
      totalPlannedTime,
      totalActivityTime,
      rows: rows.filter(r => r)
    };

    await downloadMonthlyActivityRecordExcel(excelData as any, `월별활동기록지_${client.name}_${format(currentMonth, 'yyyy-MM')}`, {
      onError: (msg) => toast.error(msg)
    });
  };

  // 반별 매칭된 이용자 목록
  const matchedBeneficiaryIds = new Set(classMatchings.filter(m => m.group).map(m => m.beneficiaryId));
  const activeClients = beneficiaries.filter(b => matchedBeneficiaryIds.has(b.id));

  const client = beneficiaries.find(b => b.id === selectedClient);
  const matching = classMatchings.find(m => m.beneficiaryId === selectedClient);
  const assignedStaff = employees.find(e => e.id === matching?.staffId);

  const daysInMonth = eachDayOfInterval({
    start: startOfMonth(currentMonth),
    end: endOfMonth(currentMonth)
  });

  const getSlotCategory = (programName: string) => {
    if (!programName) return '내부';
    const cleanName = programName.trim();
    if (cleanName.includes('송영')) return '송영';
    if (cleanName.includes('(협)')) return '협력';
    if (cleanName.includes('(외부)') || cleanName.includes('(외)')) return '외부';
    if (cleanName.includes('(내부)') || cleanName.includes('(내)')) return '내부';
    
    const matchedProgram = programs.find(p => p.subCategory.trim() === cleanName);
    if (matchedProgram) {
      if (matchedProgram.mainCategory === '직접제공_외부') return '외부';
      // 엑셀 기존 수식과 동일하게 '기타'(예: 점심식사) 분류도 '내부' 시간에 포함
      if (matchedProgram.mainCategory === '기타') return '내부';
      return '내부';
    }
    return '내부';
  };

  let totalPlannedTime = 0;
  let totalInternalTime = 0;
  let totalExternalTime = 0;
  let totalCoopTime = 0;
  let totalTransTime = 0;

  const filteredDays = daysInMonth.filter(day => {
    if (isWeekend(day)) return false;
    // 공휴일도 표에 노출하기 위해 필터링에서 제외
    return true;
  });

  const rows = filteredDays.map(day => {
    const dateStr = format(day, 'yyyy-MM-dd');
    const dayPlans = plans.filter(p => p.date === dateStr);
    
    const holidayName = holidays[dateStr];
    const hasRealRecord = dayPlans.some(p => p.clientId === selectedClient && (p.status === 'completed' || p.note));

    if (holidayName && !hasRealRecord) {
      return {
        date: day,
        dayStr: format(day, 'd'),
        dayOfWeek: format(day, 'EEE', { locale: ko }),
        provider: assignedStaff?.name || '',
        planText: '',
        recordText: '',
        noteText: `(결)${holidayName}`,
        dailyInternal: 0,
        dailyExternal: 0,
        dailyCoop: 0,
        dailyTrans: 0
      };
    }
    
    // Sort logic to match default times if no startTime is specified
    const sortedSlots = [...REQUIRED_SLOTS].map(slot => {
      const record = dayPlans.find(p => p.timeSlot === slot && p.clientId === selectedClient);
      const groupPlan = dayPlans.find(p => p.timeSlot === slot && p.group === matching?.group && !p.clientId);
      return { slot, record, groupPlan };
    }).filter(s => s.record || s.groupPlan || s.slot === '오전송영' || s.slot === '오후송영' || s.slot === '점심');

    const dailyNoteRecord = dayPlans.find(p => p.timeSlot === '기타' && p.clientId === selectedClient);
    const noteText = dailyNoteRecord?.note || '';
    const hasNote = !!noteText;

    const planTexts: string[] = [];
    let recordTexts: string[] = [];
    
    let dailyInternal = 0;
    let dailyExternal = 0;
    let dailyCoop = 0;
    let dailyTrans = 0;
    let dailyPlannedTime = 0;

    let planInternal = 0;
    let planExternal = 0;
    let planCoop = 0;
    let planTrans = 0;

    sortedSlots.forEach(({ slot, record, groupPlan }) => {
      const defaultTime = DEFAULT_TIMES[slot] || { start: '09:00', end: '10:00' };
      
      // [1] 활동계획(Plan) 산정
      const planStartTime = groupPlan?.startTime || record?.startTime || defaultTime.start;
      const planEndTime = groupPlan?.endTime || record?.endTime || defaultTime.end;
      let planProgram = groupPlan?.program || groupPlan?.planTitle || record?.planTitle || '';
      
      if (!planProgram && (slot === '오전송영' || slot === '오후송영')) {
        planProgram = '송영서비스';
      } else if (!planProgram && slot === '점심') {
        planProgram = '점심식사';
      }
      
      const planTimeStr = (planStartTime && planEndTime) ? `${planStartTime}~${planEndTime}` : '';
      const planHours = calculateDurationHours(planStartTime, planEndTime);
      
      if (planTimeStr && planProgram) {
        planTexts.push(`${planTimeStr} ${planProgram}`);
        dailyPlannedTime += planHours;
        
        const cat = getSlotCategory(planProgram);
        if (cat === '송영') planTrans += planHours;
        else if (cat === '외부') planExternal += planHours;
        else if (cat === '협력') planCoop += planHours;
        else if (cat === '내부') planInternal += planHours;
      }

      // [2] 활동기록(Record) 산정
      // 명시적으로 삭제(hidden) 처리된 슬롯은 기록에 표시하지 않음
      if (record?.status === 'hidden') return;

      const recStartTime = record?.startTime || planStartTime;
      const recEndTime = record?.endTime || planEndTime;
      const recProgram = record?.program || planProgram;
      
      const recTimeStr = (recStartTime && recEndTime) ? `${recStartTime}~${recEndTime}` : '';
      const recHours = calculateDurationHours(recStartTime, recEndTime);
      
      // 예전에는 status === 'completed' 일 때만 넣었으나, 
      // 특이사항이 있으면 수정된 기록을 그대로 노출하기 위해 조건 완화
      if (recTimeStr && recProgram) {
        recordTexts.push(`${recTimeStr} ${recProgram}`);
        
        const cat = getSlotCategory(recProgram);
        if (cat === '송영') dailyTrans += recHours;
        else if (cat === '외부') dailyExternal += recHours;
        else if (cat === '협력') dailyCoop += recHours;
        else if (cat === '내부') dailyInternal += recHours;
      }
    });

    // 개별 특이사항이 없다면, 활동계획 내용을 그대로 활동기록에 덮어쓰기
    if (!hasNote) {
      recordTexts = [...planTexts];
      dailyInternal = planInternal;
      dailyExternal = planExternal;
      dailyCoop = planCoop;
      dailyTrans = planTrans;
    }

    totalInternalTime += dailyInternal;
    totalExternalTime += dailyExternal;
    totalCoopTime += dailyCoop;
    totalTransTime += dailyTrans;
    totalPlannedTime += dailyPlannedTime;

    return {
      date: day,
      dayStr: format(day, 'd'),
      dayOfWeek: format(day, 'EEE', { locale: ko }),
      provider: dailyNoteRecord?.substituteStaffName || assignedStaff?.name || '',
      planText: planTexts.join('\n'),
      recordText: recordTexts.join('\n'),
      noteText: noteText,
      dailyInternal,
      dailyExternal,
      dailyCoop,
      dailyTrans
    };
  });

  const totalActivityTime = totalInternalTime + totalExternalTime + totalCoopTime + totalTransTime;
  const programTime = totalInternalTime + totalExternalTime + totalCoopTime;

  return (
    <div className="space-y-6">
      {/* 화면상에서만 보이는 컨트롤 영역 */}
      <div className="print:hidden flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 bg-white dark:bg-surface-900 p-4 rounded-xl shadow-sm border border-surface-200 dark:border-surface-800">
        <div className="flex items-center gap-4 w-full sm:w-auto">
          <div className="flex items-center bg-surface-100 dark:bg-surface-800 p-1 rounded-lg">
            <button onClick={handlePrevMonth} className="p-1.5 hover:bg-white dark:hover:bg-surface-700 rounded-md transition-colors">
              <ChevronLeft className="w-5 h-5 text-surface-600 dark:text-surface-300" />
            </button>
            <span className="font-bold text-base px-3 text-surface-900 dark:text-surface-50 min-w-[100px] text-center">
              {format(currentMonth, 'yyyy년 M월')}
            </span>
            <button onClick={handleNextMonth} className="p-1.5 hover:bg-white dark:hover:bg-surface-700 rounded-md transition-colors">
              <ChevronRight className="w-5 h-5 text-surface-600 dark:text-surface-300" />
            </button>
          </div>
          
          <select
            className="input w-48 bg-surface-50 dark:bg-surface-800"
            value={selectedClient}
            onChange={(e) => setSelectedClient(e.target.value)}
          >
            <option value="">이용자 선택</option>
            {activeClients.map(c => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-3 w-full sm:w-auto justify-end">
          <button 
            onClick={handleExcelDownload} 
            disabled={!selectedClient}
            className="btn bg-surface-100 hover:bg-surface-200 text-surface-700 dark:bg-surface-800 dark:hover:bg-surface-700 dark:text-surface-300 font-bold py-2 flex items-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <Download className="w-4 h-4" />
            Excel 내보내기
          </button>
          <button 
            onClick={handlePrint} 
            disabled={!selectedClient}
            className="btn bg-primary-600 hover:bg-primary-700 text-white font-bold py-2 flex items-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <FileText className="w-4 h-4" />
            PDF / 인쇄
          </button>
        </div>
      </div>

      {loading ? (
        <div className="flex items-center justify-center py-20"><div className="w-8 h-8 spinner" /></div>
      ) : selectedClient && client ? (
        <div className="bg-white p-8 rounded-xl shadow-sm border border-surface-200 overflow-x-auto print:p-0 print:border-none print:shadow-none print:overflow-visible" ref={printRef}>
          <style type="text/css" media="print">
            {`
              @page { size: A4 portrait; margin: 10mm; }
            `}
          </style>
          {/* A4 용지 비율에 맞춘 컨테이너 (세로) */}
          <div className="min-w-[794px] max-w-[794px] mx-auto bg-white text-black text-[11px] print:w-full print:max-w-none print:min-w-0 font-sans" style={{ fontFamily: '"Malgun Gothic", "Dotum", sans-serif' }}>
            
            <h1 className="text-center text-xl font-bold mb-4 tracking-tight">주간활동서비스 월별 활동계획 및 기록지({format(currentMonth, 'yyyy년 MM월')})</h1>
            
            <table className="w-full border-collapse border border-black text-center mb-2">
              <colgroup>
                <col className="w-[12%]" />
                <col className="w-[19%]" />
                <col className="w-[11%]" />
                <col className="w-[11%]" />
                <col className="w-[23%]" />
                <col className="w-[12%]" />
                <col className="w-[12%]" />
              </colgroup>
              <tbody>
                <tr className="border border-black h-8">
                  <th className="border border-black bg-gray-100 font-semibold">작성자</th>
                  <td className="border border-black">{userData?.name}</td>
                  <th className="border border-black bg-gray-100 font-semibold">작성일자</th>
                  <td className="border border-black">{format(new Date(), 'yyyy-MM-dd')}</td>
                  <td className="border border-black bg-gray-100" colSpan={3}>{format(currentMonth, 'yyyy-MM')}</td>
                </tr>
                <tr className="border border-black h-8">
                  <th className="border border-black bg-gray-100 font-semibold">수급자(성명)</th>
                  <td className="border border-black">{client.name}</td>
                  <th className="border border-black bg-gray-100 font-semibold">담당 제공인력</th>
                  <td className="border border-black" colSpan={4}>{assignedStaff?.name || ''}</td>
                </tr>
                <tr className="border border-black h-8">
                  <th className="border border-black bg-gray-100 font-semibold" rowSpan={2}>수급시간</th>
                  <td className="border border-black" rowSpan={2}>
                    <div className="flex flex-col items-center text-[10px] gap-0.5">
                      <div>
                        {client.allottedHours === 132 ? '■' : '□'} 월 132시간
                      </div>
                      <div>
                        {client.allottedHours === 176 ? '■' : '□'} 월 176시간
                      </div>
                    </div>
                  </td>
                  <th className="border border-black bg-orange-100 font-bold" colSpan={2}>총 활동시간</th>
                  <td className="border border-black text-left pl-2">자체 내부 프로그램 이용시간</td>
                  <td className="border border-black font-bold">{totalInternalTime.toFixed(1)}</td>
                  <td className="border border-black bg-gray-200 font-bold">{totalActivityTime > 0 ? Math.round((totalInternalTime / totalActivityTime) * 100) : 0}%</td>
                </tr>
                <tr className="border border-black h-8">
                  <td className="border border-black bg-orange-50 font-bold" colSpan={2}>{totalActivityTime.toFixed(1)}</td>
                  <td className="border border-black text-left pl-2">자체 외부 프로그램 이용시간</td>
                  <td className="border border-black font-bold">{totalExternalTime.toFixed(1)}</td>
                  <td className="border border-black bg-gray-200 font-bold">{totalActivityTime > 0 ? Math.round((totalExternalTime / totalActivityTime) * 100) : 0}%</td>
                </tr>
                <tr className="border border-black h-8">
                  <th className="border border-black bg-gray-100 font-semibold">총 계획시간</th>
                  <td className="border border-black font-bold">월 ( {Number.isInteger(totalPlannedTime) ? totalPlannedTime : totalPlannedTime.toFixed(1)} ) 시간</td>
                  <th className="border border-black bg-orange-100 font-semibold">프로그램 시간</th>
                  <th className="border border-black bg-orange-100 font-semibold">송영시간</th>
                  <td className="border border-black text-left pl-2">협력기관 이용시간</td>
                  <td className="border border-black font-bold bg-gray-50">{totalCoopTime.toFixed(1)}</td>
                  <td className="border border-black bg-gray-200 font-bold">{totalActivityTime > 0 ? Math.round((totalCoopTime / totalActivityTime) * 100) : 0}%</td>
                </tr>
                <tr className="border border-black h-8">
                  <th className="border border-black bg-gray-100 font-semibold text-[10px]">계획시간 축소 사유</th>
                  <td className="border border-black"></td>
                  <td className="border border-black bg-orange-50 font-bold">{programTime.toFixed(1)}</td>
                  <td className="border border-black bg-orange-50 font-bold">{totalTransTime.toFixed(1)}</td>
                  <td className="border border-black text-left pl-2">송영서비스 이용시간</td>
                  <td className="border border-black font-bold">{totalTransTime.toFixed(1)}</td>
                  <td className="border border-black bg-gray-200 font-bold">{totalActivityTime > 0 ? Math.round((totalTransTime / totalActivityTime) * 100) : 0}%</td>
                </tr>
              </tbody>
            </table>

            <table className="w-full border-collapse border border-black text-center text-[10px] leading-tight">
              <colgroup>
                <col className="w-[3%]" />
                <col className="w-[3%]" />
                <col className="w-[7%]" />
                <col className="w-[22%]" />
                <col className="w-[22%]" />
                <col className="w-[23%]" />
                <col className="w-[5%]" />
                <col className="w-[5%]" />
                <col className="w-[5%]" />
                <col className="w-[5%]" />
              </colgroup>
              <thead>
                <tr className="border border-black bg-gray-100 h-8">
                  <th className="border border-black">날짜</th>
                  <th className="border border-black">요일</th>
                  <th className="border border-black">서비스<br/>제공자</th>
                  <th className="border border-black">활동계획</th>
                  <th className="border border-black">활동기록</th>
                  <th className="border border-black">개별 특이사항</th>
                  <th className="border border-black">내부</th>
                  <th className="border border-black">외부</th>
                  <th className="border border-black">협력</th>
                  <th className="border border-black">송영</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r, i) => (
                  <tr key={i} className="border border-black min-h-[24px]">
                    <td className="border border-black py-0.5">{r.dayStr}</td>
                    <td className="border border-black py-0.5">{r.dayOfWeek}</td>
                    <td className="border border-black py-0.5">{r.provider}</td>
                    <td className="border border-black text-left px-1 py-0.5 whitespace-pre-line">{r.planText}</td>
                    <td className="border border-black text-left px-1 py-0.5 whitespace-pre-line">{r.recordText}</td>
                    <td className="border border-black text-left px-1 py-0.5 whitespace-pre-line">{r.noteText}</td>
                    <td className="border border-black py-0.5">{r.dailyInternal > 0 ? r.dailyInternal.toFixed(1) : '0.0'}</td>
                    <td className="border border-black py-0.5">{r.dailyExternal > 0 ? r.dailyExternal.toFixed(1) : '0.0'}</td>
                    <td className="border border-black py-0.5">{r.dailyCoop > 0 ? r.dailyCoop.toFixed(1) : '0.0'}</td>
                    <td className="border border-black py-0.5">{r.dailyTrans > 0 ? r.dailyTrans.toFixed(1) : '0.0'}</td>
                  </tr>
                ))}
                <tr className="border border-black bg-gray-100 h-6">
                  <td className="border border-black font-bold text-center" colSpan={6}>합계</td>
                  <td className="border border-black font-bold">{totalInternalTime > 0 ? totalInternalTime.toFixed(1) : '0.0'}</td>
                  <td className="border border-black font-bold">{totalExternalTime > 0 ? totalExternalTime.toFixed(1) : '0.0'}</td>
                  <td className="border border-black font-bold">{totalCoopTime > 0 ? totalCoopTime.toFixed(1) : '0.0'}</td>
                  <td className="border border-black font-bold">{totalTransTime > 0 ? totalTransTime.toFixed(1) : '0.0'}</td>
                </tr>
              </tbody>
            </table>

            <div className="mt-2 text-xs">
              <p>※ 협력기관 이용 프로그램은 구분이 가능하도록 (협)표시 및 협력기관명을 표기해야 합니다.</p>
              <p className="mt-1">(기관명)은 상기 기록지의 내용대로 서비스를 제공하였음을 확인합니다.</p>
              
              <div className="flex justify-end items-end mt-4 pr-10">
                <div className="text-right">
                  <div className="mb-2">경기도지적발달장애인복지협회 파주시지부(파주시 발달장애인 주간활동센터) (인)</div>
                  <div>{client?.name} (인)</div>
                </div>
              </div>
              <div className="text-right mt-2 text-[9px] text-gray-500">
                210mm × 297mm[백상지 80g/㎡(재활용품)]
              </div>
            </div>

          </div>
        </div>
      ) : (
        <div className="bg-white dark:bg-surface-900 border border-surface-200 dark:border-surface-800 rounded-xl p-10 text-center flex flex-col items-center justify-center">
          <div className="w-16 h-16 bg-primary-50 dark:bg-primary-900/20 rounded-full flex items-center justify-center mb-4">
            <Search className="w-8 h-8 text-primary-400" />
          </div>
          <h3 className="text-lg font-bold text-surface-900 dark:text-surface-100">이용자를 선택해주세요</h3>
          <p className="text-surface-500 mt-2">상단에서 월과 이용자를 선택하면 활동 기록지를 확인할 수 있습니다.</p>
        </div>
      )}
    </div>
  );
}
