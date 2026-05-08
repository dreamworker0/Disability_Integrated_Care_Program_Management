import { useState, useEffect, useMemo, useCallback } from 'react';
import { format, startOfMonth, endOfMonth, eachDayOfInterval, differenceInMinutes, parse, isWeekend } from 'date-fns';
import { ko } from 'date-fns/locale';
import { collection, query, where, getDocs } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { getActivityPlansByMonth } from '../lib/firestore/activityPlans';
import { getActivityRecordsByMonth } from '../lib/firestore/activityRecords';
import { getBeneficiaries } from '../lib/firestore/beneficiaries';
import { getOrganizationMembers } from '../lib/firestore/users';
import { getPrograms } from '../lib/firestore/programs';
import { getClassMatchings } from '../lib/firestore/classMatchings';
import { getOrganization } from '../lib/firestore/organizations';
import { fetchPublicHolidays } from '../lib/holidayApi';
import type { ActivityPlan } from '../types/activityPlan';
import type { ActivityRecord } from '../types/activityRecord';
import type { Beneficiary } from '../types/beneficiary';
import type { User as AppUser } from '../types/user';
import type { Program } from '../types/program';
import type { ClassMatching } from '../types/classMatching';
import type { Organization } from '../types/organization';
import type { VoucherPayment } from '../types/voucherPayment';
import type { ExcelMonthlyActivityRecordData, ExcelMonthlyActivityRecordRow } from '../lib/excel/activityRecord';
import { userSchema } from '../schemas/user';
import { organizationSchema } from '../schemas/organization';
import { VoucherPaymentSchema } from '../types/voucherPayment';
import { fromFirestore } from '../schemas/common';
import toast from 'react-hot-toast';
import { logger } from '../lib/logger';

export const DEFAULT_TEMPLATE = [
  { name: '오전송영', startTime: '09:00', endTime: '09:30' },
  { name: '오전', startTime: '09:30', endTime: '12:00' },
  { name: '점심', startTime: '12:00', endTime: '13:00' },
  { name: '오후1', startTime: '13:00', endTime: '15:00' },
  { name: '오후2', startTime: '15:00', endTime: '17:30' },
  { name: '오후송영', startTime: '17:30', endTime: '18:00' }
];

export const calculateDurationHours = (start: string, end: string) => {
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

export function useMonthlyActivityReport(organizationId?: string) {
  const [currentMonth, setCurrentMonth] = useState(new Date());
  const [selectedClient, setSelectedClient] = useState('');
  
  const [editingRecordClient, setEditingRecordClient] = useState<string | null>(null);
  const [editingRecordDate, setEditingRecordDate] = useState<string | null>(null);
  
  const [plans, setPlans] = useState<ActivityPlan[]>([]);
  const [records, setRecords] = useState<ActivityRecord[]>([]);
  const [beneficiaries, setBeneficiaries] = useState<Beneficiary[]>([]);
  const [classMatchings, setClassMatchings] = useState<ClassMatching[]>([]);
  const [programs, setPrograms] = useState<Program[]>([]);
  const [employees, setEmployees] = useState<AppUser[]>([]);
  const [holidays, setHolidays] = useState<Record<string, string>>({});
  const [organization, setOrganization] = useState<Organization | null>(null);
  const [vouchers, setVouchers] = useState<VoucherPayment[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const fetchData = async () => {
      if (!organizationId) return;
      try {
        setLoading(true);
        const yearMonth = format(currentMonth, 'yyyy-MM');
        
        const [planData, recordData, benData, matchData, progData, empData, holidayData, orgData, vSnap] = await Promise.all([
          getActivityPlansByMonth(organizationId, yearMonth),
          getActivityRecordsByMonth(organizationId, yearMonth),
          getBeneficiaries(organizationId),
          getClassMatchings(organizationId, yearMonth),
          getPrograms(organizationId),
          getOrganizationMembers(organizationId),
          fetchPublicHolidays(currentMonth.getFullYear()),
          getOrganization(organizationId),
          getDocs(query(collection(db, 'voucherPayments'), where('orgId', '==', organizationId), where('yearMonth', '==', yearMonth)))
        ]);
        
        setPlans(planData);
        setRecords(recordData);
        setBeneficiaries(benData.filter(b => b.isActive));
        setClassMatchings(matchData);
        setPrograms(progData);
        setEmployees(empData.map(d => fromFirestore(d, userSchema) as AppUser));
        setHolidays(holidayData);
        setOrganization(orgData ? fromFirestore(orgData, organizationSchema) as Organization : null);
        setVouchers(vSnap.docs.map(d => fromFirestore(d, VoucherPaymentSchema) as VoucherPayment));
      } catch (error) {
        { logger.error('Error fetching data:', error); toast.error('Error fetching data:'); };
        toast.error('데이터를 불러오지 못했습니다.');
      } finally {
        setLoading(false);
      }
    };

    fetchData();
  }, [currentMonth, organizationId]);

  const handlePrevMonth = () => setCurrentMonth(new Date(currentMonth.getFullYear(), currentMonth.getMonth() - 1, 1));
  const handleNextMonth = () => setCurrentMonth(new Date(currentMonth.getFullYear(), currentMonth.getMonth() + 1, 1));

  // 반별 매칭된 이용자 목록
  const activeClients = useMemo(() => {
    const matchedBeneficiaryIds = new Set(classMatchings.filter(m => m.group).map(m => m.beneficiaryId));
    return beneficiaries.filter(b => matchedBeneficiaryIds.has(b.id));
  }, [beneficiaries, classMatchings]);

  const client = beneficiaries.find(b => b.id === selectedClient);
  const matching = classMatchings.find(m => m.beneficiaryId === selectedClient);
  const assignedStaff = employees.find(e => e.id === matching?.staffId);

  const daysInMonth = useMemo(() => eachDayOfInterval({
    start: startOfMonth(currentMonth),
    end: endOfMonth(currentMonth)
  }), [currentMonth]);

  // [인덱싱 기반 최적화]
  const plansByDate = useMemo(() => {
    const map = new Map<string, ActivityPlan[]>();
    plans.forEach(p => {
      if (!map.has(p.date)) map.set(p.date, []);
      map.get(p.date)!.push(p);
    });
    return map;
  }, [plans]);

  const recordsByDate = useMemo(() => {
    const map = new Map<string, ActivityRecord[]>();
    records.forEach(r => {
      if (!map.has(r.date)) map.set(r.date, []);
      map.get(r.date)!.push(r);
    });
    return map;
  }, [records]);

  const clientMapByName = useMemo(() => {
    const map = new Map<string, Beneficiary>();
    activeClients.forEach(c => map.set(c.name.replace(/\s/g, ''), c));
    return map;
  }, [activeClients]);

  const activeTemplate = useMemo(() => {
    return organization?.dailyPlanTemplate && organization.dailyPlanTemplate.length > 0 
      ? organization.dailyPlanTemplate 
      : DEFAULT_TEMPLATE;
  }, [organization]);

  const matchingsByClient = useMemo(() => {
    const map = new Map<string, string>();
    classMatchings.forEach(m => {
      if (m.group) map.set(m.beneficiaryId, m.group);
    });
    return map;
  }, [classMatchings]);

  const discrepancies = useMemo(() => {
    const stats: Record<string, { 
      match: number; 
      mismatch: number; 
      missingRecord: number; 
      missingVoucher: number; 
      firstMismatchDate?: string; 
      firstMissingRecordDate?: string; 
      firstMissingVoucherDate?: string; 
      issueDates: string[]; 
      mismatchDates: string[];
      missingRecordDates: string[];
      missingVoucherDates: string[];
    }> = {};
    activeClients.forEach(c => {
      stats[c.id] = { match: 0, mismatch: 0, missingRecord: 0, missingVoucher: 0, issueDates: [], mismatchDates: [], missingRecordDates: [], missingVoucherDates: [] };
    });

    const map = new Map<string, { voucherHours: number, activityHours: number, clientId: string }>();

    vouchers.forEach(v => {
      let startDateStr = '';
      if (v.startTime) {
        const stStr = String(v.startTime).trim();
        const numVal = Number(stStr);
        if (!isNaN(numVal) && numVal > 20000) {
          const excelEpoch = new Date(Date.UTC(1899, 11, 30));
          const dt = new Date(excelEpoch.getTime() + numVal * 86400000);
          startDateStr = dt.toISOString().split('T')[0];
        } else {
          startDateStr = stStr.substring(0, 10).replace(/[\\/.]/g, '-');
        }
      }
      const isDate = /^\d{4}-\d{2}-\d{2}/.test(startDateStr);
      let dateKey = isDate ? startDateStr : (v.approvedAt ? String(v.approvedAt).substring(0, 10).replace(/[\\/.]/g, '-') : '');
      
      if (/^\d{8}$/.test(dateKey)) {
        dateKey = `${dateKey.slice(0, 4)}-${dateKey.slice(4, 6)}-${dateKey.slice(6, 8)}`;
      }
      
      const bName = String(v.beneficiaryName || '').replace(/\s/g, '');
      
      const c = clientMapByName.get(bName);
      if (!c) return;

      const key = `${dateKey}_${c.id}`;
      if (!map.has(key)) {
        map.set(key, { voucherHours: 0, activityHours: 0, clientId: c.id });
      }
      
      const vRecord = v as VoucherPayment & { usedHours?: number };
      const baseMins = Math.abs(vRecord.totalMinutes ?? (vRecord.usedHours ? vRecord.usedHours * 60 : 0));
      const baseHours = baseMins / 60;
      let hours = 0;
      if (v.paymentType === '정상결제' || v.paymentType === '소급결제') {
        hours += baseHours;
      } else if (v.paymentType === '승인취소' || v.paymentType === '매입취소') {
        hours -= baseHours;
      }
      if (v.serviceType === '인정결제') {
        hours -= baseHours;
      }
      map.get(key)!.voucherHours += hours;
    });

    activeClients.forEach(c => {
      const clientId = c.id;
      const groupName = matchingsByClient.get(clientId);

      daysInMonth.forEach(day => {
        const dateStr = format(day, 'yyyy-MM-dd');
        const key = `${dateStr}_${clientId}`;
        const dayPlans = plansByDate.get(dateStr) || [];
        const dayRecords = recordsByDate.get(dateStr) || [];
        const holidayName = holidays[dateStr];

        const hasRealRecord = dayRecords.some(r => r.beneficiaryId === clientId && r.status === 'completed') || 
                              dayPlans.some(p => p.clientId === clientId && (p.status === 'completed' || p.note));

        if ((isWeekend(day) || holidayName) && !hasRealRecord) return;

        let dailyTotal = 0;
        activeTemplate.forEach((slotInfo: { name: string, startTime: string, endTime: string }) => {
          const slot = slotInfo.name;
          const record = dayRecords.find(r => r.timeSlot === slot && r.beneficiaryId === clientId);
          const planRecord = dayPlans.find(p => p.timeSlot === slot && p.clientId === clientId);
          const groupPlan = dayPlans.find(p => p.timeSlot === slot && p.group === groupName && !p.clientId);

          if (!record && !groupPlan && !planRecord) return;
          if (record?.status === 'hidden') return;

          const planStartTime = groupPlan?.startTime || planRecord?.startTime || slotInfo.startTime;
          const planEndTime = groupPlan?.endTime || planRecord?.endTime || slotInfo.endTime;
          const recStartTime = record?.startTime || planStartTime;
          const recEndTime = record?.endTime || planEndTime;

          dailyTotal += calculateDurationHours(recStartTime, recEndTime);
        });

        if (dailyTotal > 0) {
          if (!map.has(key)) {
            map.set(key, { voucherHours: 0, activityHours: 0, clientId });
          }
          map.get(key)!.activityHours += dailyTotal;
        }
      });
    });

    Array.from(map.entries()).forEach(([key, r]) => {
      const dateStr = key.split('_')[0];
      const diff = Math.abs(r.voucherHours - r.activityHours);
      if (r.voucherHours > 0 && r.activityHours === 0) {
        stats[r.clientId].missingRecord++;
        if (!stats[r.clientId].firstMissingRecordDate) stats[r.clientId].firstMissingRecordDate = dateStr;
        if (!stats[r.clientId].issueDates.includes(dateStr)) stats[r.clientId].issueDates.push(dateStr);
        if (!stats[r.clientId].missingRecordDates.includes(dateStr)) stats[r.clientId].missingRecordDates.push(dateStr);
      } else if (r.voucherHours === 0 && r.activityHours > 0) {
        stats[r.clientId].missingVoucher++;
        if (!stats[r.clientId].firstMissingVoucherDate) stats[r.clientId].firstMissingVoucherDate = dateStr;
        if (!stats[r.clientId].issueDates.includes(dateStr)) stats[r.clientId].issueDates.push(dateStr);
        if (!stats[r.clientId].missingVoucherDates.includes(dateStr)) stats[r.clientId].missingVoucherDates.push(dateStr);
      } else if (diff < 0.1) {
        stats[r.clientId].match++;
      } else {
        stats[r.clientId].mismatch++;
        if (!stats[r.clientId].firstMismatchDate) stats[r.clientId].firstMismatchDate = dateStr;
        if (!stats[r.clientId].issueDates.includes(dateStr)) stats[r.clientId].issueDates.push(dateStr);
        if (!stats[r.clientId].mismatchDates.includes(dateStr)) stats[r.clientId].mismatchDates.push(dateStr);
      }
    });

    Object.values(stats).forEach(stat => {
      stat.issueDates.sort();
      stat.mismatchDates.sort();
      stat.missingRecordDates.sort();
      stat.missingVoucherDates.sort();
    });

    return stats;
  }, [vouchers, activeClients, plansByDate, recordsByDate, daysInMonth, holidays, matchingsByClient, clientMapByName, activeTemplate]);

  const getSlotCategory = useCallback((programName: string) => {
    if (!programName) return '내부';
    const cleanName = programName.trim();
    if (cleanName.includes('송영')) return '송영';
    if (cleanName.includes('(협)')) return '협력';
    if (cleanName.includes('(외부)') || cleanName.includes('(외)')) return '외부';
    if (cleanName.includes('(내부)') || cleanName.includes('(내)')) return '내부';
    
    const matchedProgram = programs.find(p => p.subCategory.trim() === cleanName);
    if (matchedProgram) {
      if (matchedProgram.mainCategory === '직접제공_외부') return '외부';
      if (matchedProgram.mainCategory === '기타') return '내부';
      return '내부';
    }
    return '내부';
  }, [programs]);

  const reportData = useMemo(() => {
    let tPlanned = 0;
    let tInternal = 0;
    let tExternal = 0;
    let tCoop = 0;
    let tTrans = 0;

    const filteredDays = daysInMonth.filter(() => true);

    const generatedRows = filteredDays.map(day => {
      const dateStr = format(day, 'yyyy-MM-dd');
      const dayPlans = plansByDate.get(dateStr) || [];
      const dayRecords = recordsByDate.get(dateStr) || [];
      
      const holidayName = holidays[dateStr];
      const hasRealRecord = dayRecords.some(r => r.beneficiaryId === selectedClient && r.status === 'completed') || 
                            dayPlans.some(p => p.clientId === selectedClient && (p.status === 'completed' || p.note));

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
      
      const sortedSlots = activeTemplate.map(slotInfo => {
        const slot = slotInfo.name;
        const record = dayRecords.find(r => r.timeSlot === slot && r.beneficiaryId === selectedClient);
        const planRecord = dayPlans.find(p => p.timeSlot === slot && p.clientId === selectedClient);
        const groupPlan = dayPlans.find(p => p.timeSlot === slot && p.group === matching?.group && !p.clientId);
        return { slot, slotInfo, record, planRecord, groupPlan };
      }).filter(s => s.record || s.planRecord || s.groupPlan || s.slot.includes('송영') || s.slot.includes('점심'));

      const hiddenSlots = dayRecords.filter(r => r.beneficiaryId === selectedClient && r.status === 'hidden');
      const times = hiddenSlots.map(record => {
        const plan = dayPlans.find(p => p.timeSlot === record.timeSlot && p.clientId === selectedClient);
        const slotInfo = activeTemplate.find(t => t.name === record.timeSlot);
        const defaultTime = slotInfo ? { start: slotInfo.startTime, end: slotInfo.endTime } : { start: '09:00', end: '10:00' };
        const startTime = (record.startTime?.includes(':') ? record.startTime : (plan?.startTime?.includes(':') ? plan.startTime : defaultTime.start)) || defaultTime.start;
        const endTime = (record.endTime?.includes(':') ? record.endTime : (plan?.endTime?.includes(':') ? plan.endTime : defaultTime.end)) || defaultTime.end;
        return { start: startTime, end: endTime };
      });
      
      times.sort((a, b) => a.start.localeCompare(b.start));
      const mergedTimes: {start: string, end: string}[] = [];
      times.forEach(t => {
        if (mergedTimes.length === 0) {
          mergedTimes.push(t);
        } else {
          const last = mergedTimes[mergedTimes.length - 1];
          if (t.start <= last.end) {
            if (t.end > last.end) last.end = t.end;
          } else {
            mergedTimes.push(t);
          }
        }
      });
      const hiddenSlotTimesStr = mergedTimes.map(t => `${t.start}~${t.end}`).join(', ');

      const dailyNoteRecord = dayRecords.find(r => r.timeSlot === '기타' && r.beneficiaryId === selectedClient);
      let noteText = dailyNoteRecord?.activityNote || '';
      
      if (!noteText && mergedTimes.length > 0) {
        noteText = `${hiddenSlotTimesStr} 미이용`;
      }

      if (dailyNoteRecord?.specialNote) {
        noteText = `[${dailyNoteRecord.specialNote}] ${noteText}`.trim();
      }
      const hasNote = !!(dailyNoteRecord?.activityNote || noteText);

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

      sortedSlots.forEach(({ slot, slotInfo, record, planRecord, groupPlan }) => {
        const planStartTime = groupPlan?.startTime || planRecord?.startTime || slotInfo.startTime;
        const planEndTime = groupPlan?.endTime || planRecord?.endTime || slotInfo.endTime;
        let planProgram = groupPlan?.program || groupPlan?.planTitle || planRecord?.planTitle || '';
        
        if (!planProgram && slot.includes('송영')) {
          planProgram = '송영서비스';
        } else if (!planProgram && slot.includes('점심')) {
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

        if (record?.status === 'hidden') return;

        const recStartTime = record?.startTime || planStartTime;
        const recEndTime = record?.endTime || planEndTime;
        const recProgram = record?.programCategory || planProgram;
        
        const recTimeStr = (recStartTime && recEndTime) ? `${recStartTime}~${recEndTime}` : '';
        const recHours = calculateDurationHours(recStartTime, recEndTime);
        
        if (recTimeStr && recProgram) {
          recordTexts.push(`${recTimeStr} ${recProgram}`);
          
          const cat = getSlotCategory(recProgram);
          if (cat === '송영') dailyTrans += recHours;
          else if (cat === '외부') dailyExternal += recHours;
          else if (cat === '협력') dailyCoop += recHours;
          else if (cat === '내부') dailyInternal += recHours;
        }
      });

      const hasCustomRecord = dayRecords.some(r => r.beneficiaryId === selectedClient && (r.status === 'completed' || r.status === 'hidden'));

      if (!hasNote && !hasCustomRecord) {
        recordTexts = [...planTexts];
        dailyInternal = planInternal;
        dailyExternal = planExternal;
        dailyCoop = planCoop;
        dailyTrans = planTrans;
      }

      tInternal += dailyInternal;
      tExternal += dailyExternal;
      tCoop += dailyCoop;
      tTrans += dailyTrans;
      tPlanned += dailyPlannedTime;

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

    const tActivity = tInternal + tExternal + tCoop + tTrans;
    const pTime = tInternal + tExternal + tCoop;

    return {
      rows: generatedRows,
      totalPlannedTime: tPlanned,
      totalInternalTime: tInternal,
      totalExternalTime: tExternal,
      totalCoopTime: tCoop,
      totalTransTime: tTrans,
      totalActivityTime: tActivity,
      programTime: pTime
    };
  }, [daysInMonth, selectedClient, plansByDate, recordsByDate, holidays, activeTemplate, matching, assignedStaff, getSlotCategory]);

  const handlePdfDownload = async (printRef: React.RefObject<HTMLDivElement | null>) => {
    if (!selectedClient || !printRef.current || !client) {
      toast.error('이용자를 먼저 선택해주세요.');
      return;
    }
    
    const zoomContainer = document.getElementById('print-zoom-container');
    const originalTransform = zoomContainer?.style.transform;
    if (zoomContainer) {
      zoomContainer.style.transform = 'none';
    }

    const element = printRef.current;
    
    const opt = {
      margin:       10,
      filename:     `월별활동기록지_${client.name}_${format(currentMonth, 'yyyy-MM')}.pdf`,
      image:        { type: 'jpeg' as const, quality: 1 },
      html2canvas:  { 
        scale: 2, 
        useCORS: true,
        windowWidth: 794,
        width: 794
      },
      jsPDF:        { unit: 'mm', format: 'a4', orientation: 'portrait' as const }
    };

    try {
      toast.loading('PDF를 생성하고 있습니다. 잠시만 기다려주세요...', { id: 'pdf-toast' });
      const html2pdf = (await import('html2pdf.js')).default;
      await html2pdf().set(opt).from(element).save();
      toast.success('PDF 파일이 성공적으로 다운로드되었습니다.', { id: 'pdf-toast' });
    } catch {
      toast.error('PDF 생성에 실패했습니다.', { id: 'pdf-toast' });
    } finally {
      if (zoomContainer && originalTransform) {
        zoomContainer.style.transform = originalTransform;
      }
    }
  };

  const handleExcelDownload = async () => {
    if (!selectedClient || !client) {
      toast.error('이용자를 먼저 선택해주세요.');
      return;
    }
    
    const excelData: ExcelMonthlyActivityRecordData = {
      month: format(currentMonth, 'yyyy-MM'),
      clientName: client.name,
      providerName: assignedStaff?.name || '',
      allottedHours: client.allottedHours || 0,
      totalInternalTime: reportData.totalInternalTime,
      totalExternalTime: reportData.totalExternalTime,
      totalCoopTime: reportData.totalCoopTime,
      totalTransTime: reportData.totalTransTime,
      totalPlannedTime: reportData.totalPlannedTime,
      totalActivityTime: reportData.totalActivityTime,
      rows: reportData.rows as ExcelMonthlyActivityRecordRow[]
    };

    try {
      const { downloadMonthlyActivityRecordExcel } = await import('../lib/excel/activityRecord');
      await downloadMonthlyActivityRecordExcel(excelData, `월별활동기록지_${client.name}_${format(currentMonth, 'yyyy-MM')}`, {
        onError: (msg) => toast.error(msg)
      });
    } catch (error) {
      { logger.error('Excel download error:', error); toast.error('Excel download error:'); };
      toast.error('엑셀 파일 생성 중 오류가 발생했습니다.');
    }
  };

  return {
    loading,
    currentMonth,
    handlePrevMonth,
    handleNextMonth,
    setCurrentMonth,
    selectedClient,
    setSelectedClient,
    editingRecordClient,
    setEditingRecordClient,
    editingRecordDate,
    setEditingRecordDate,
    activeClients,
    client,
    assignedStaff,
    discrepancies,
    reportData,
    handlePdfDownload,
    handleExcelDownload,
    // dependencies for modal
    classMatchings,
    plans,
    records,
    setRecords,
    beneficiaries,
    employees,
    organization,
    vouchers
  };
}
