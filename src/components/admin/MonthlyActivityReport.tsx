import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';

import { useAuth } from '../../hooks/useAuth';
import { format, startOfMonth, endOfMonth, eachDayOfInterval, differenceInMinutes, parse, isWeekend, parseISO } from 'date-fns';
import { ko } from 'date-fns/locale';
import { FileText, Printer, ChevronLeft, ChevronRight, Search, Download, CheckCircle2, AlertCircle, X, ZoomIn, ZoomOut } from 'lucide-react';
import { collection, query, where, getDocs } from 'firebase/firestore';
import { db } from '../../lib/firebase';
import { getActivityPlansByMonth } from '../../lib/firestore/activityPlans';
import { getActivityRecordsByMonth } from '../../lib/firestore/activityRecords';
import { getBeneficiaries } from '../../lib/firestore/beneficiaries';
import { getOrganizationMembers } from '../../lib/firestore/users';
import { getPrograms } from '../../lib/firestore/programs';
import { getClassMatchings } from '../../lib/firestore/classMatchings';
import { getOrganization } from '../../lib/firestore/organizations';
import { fetchPublicHolidays } from '../../lib/holidayApi';
import type { ActivityPlan } from '../../types/activityPlan';
import type { ActivityRecord } from '../../types/activityRecord';
import type { Beneficiary } from '../../types/beneficiary';
import type { User as AppUser } from '../../types/user';
import type { Program } from '../../types/program';
import type { ClassMatching } from '../../types/classMatching';
import type { Organization } from '../../types/organization';
import type { VoucherPayment } from '../../types/voucherPayment';
import { downloadMonthlyActivityRecordExcel, type ExcelMonthlyActivityRecordData, type ExcelMonthlyActivityRecordRow } from '../../lib/excelExport';
import toast from 'react-hot-toast';
import html2pdf from 'html2pdf.js';
import ActivityRecordModal from './ActivityRecordModal';

const DEFAULT_TEMPLATE = [
  { name: '오전송영', startTime: '09:00', endTime: '09:30' },
  { name: '오전', startTime: '09:30', endTime: '12:00' },
  { name: '점심', startTime: '12:00', endTime: '13:00' },
  { name: '오후1', startTime: '13:00', endTime: '15:00' },
  { name: '오후2', startTime: '15:00', endTime: '17:30' },
  { name: '오후송영', startTime: '17:30', endTime: '18:00' }
];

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

  const printRef = useRef<HTMLDivElement>(null);

  const fetchData = async () => {
    if (!userData?.organizationId) return;
    try {
      setLoading(true);
      const yearMonth = format(currentMonth, 'yyyy-MM');
      
      const [planData, recordData, benData, matchData, progData, empData, holidayData, orgData, vSnap] = await Promise.all([
        getActivityPlansByMonth(userData.organizationId, yearMonth),
        getActivityRecordsByMonth(userData.organizationId, yearMonth),
        getBeneficiaries(userData.organizationId),
        getClassMatchings(userData.organizationId, yearMonth),
        getPrograms(userData.organizationId),
        getOrganizationMembers(userData.organizationId),
        fetchPublicHolidays(currentMonth.getFullYear()),
        getOrganization(userData.organizationId),
        getDocs(query(collection(db, 'voucherPayments'), where('orgId', '==', userData.organizationId), where('yearMonth', '==', yearMonth)))
      ]);
      
      setPlans(planData);
      setRecords(recordData);
      setBeneficiaries(benData.filter(b => b.isActive));
      setClassMatchings(matchData);
      setPrograms(progData);
      setEmployees(empData as unknown as AppUser[]);
      setHolidays(holidayData);
      setOrganization(orgData as unknown as Organization);
      setVouchers(vSnap.docs.map(d => ({ id: d.id, ...d.data() } as unknown as VoucherPayment)));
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

  const handlePdfDownload = async () => {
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
    
    // Create the data payload for Excel export using calculated variables
    const excelData: ExcelMonthlyActivityRecordData = {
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
      rows: rows as ExcelMonthlyActivityRecordRow[]
    };

    await downloadMonthlyActivityRecordExcel(excelData, `월별활동기록지_${client.name}_${format(currentMonth, 'yyyy-MM')}`, {
      onError: (msg) => toast.error(msg)
    });
  };

  // 반별 매칭된 이용자 목록
  const matchedBeneficiaryIds = new Set(classMatchings.filter(m => m.group).map(m => m.beneficiaryId));
  const activeClients = beneficiaries.filter(b => matchedBeneficiaryIds.has(b.id));

  const [searchTerm, setSearchTerm] = useState('');
  const [zoom, setZoom] = useState(1);
  const [showDropdown, setShowDropdown] = useState(false);
  const [selectedIndex, setSelectedIndex] = useState(-1);
  const dropdownRef = useRef<HTMLDivElement>(null);

  const filteredClients = useMemo(() => {
    if (!searchTerm.trim()) return activeClients;
    return activeClients.filter(c => c.name.includes(searchTerm.trim()));
  }, [activeClients, searchTerm]);

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setShowDropdown(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  useEffect(() => {
    setSelectedIndex(-1);
  }, [filteredClients]);

  useEffect(() => {
    const client = beneficiaries.find(b => b.id === selectedClient);
    if (client) {
      setSearchTerm(client.name);
    } else {
      setSearchTerm('');
    }
  }, [selectedClient, beneficiaries]);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!showDropdown && e.key === 'ArrowDown') {
      setShowDropdown(true);
      return;
    }
    if (!showDropdown) return;

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSelectedIndex(prev => (prev < filteredClients.length - 1 ? prev + 1 : prev));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelectedIndex(prev => (prev > 0 ? prev - 1 : -1));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (selectedIndex >= 0 && selectedIndex < filteredClients.length) {
        const client = filteredClients[selectedIndex];
        setSelectedClient(client.id);
        setSearchTerm(client.name);
        setShowDropdown(false);
        setSelectedIndex(-1);
      }
    } else if (e.key === 'Escape') {
      setShowDropdown(false);
      setSelectedIndex(-1);
    }
  };

  const client = beneficiaries.find(b => b.id === selectedClient);
  const matching = classMatchings.find(m => m.beneficiaryId === selectedClient);
  const assignedStaff = employees.find(e => e.id === matching?.staffId);

  const daysInMonth = eachDayOfInterval({
    start: startOfMonth(currentMonth),
    end: endOfMonth(currentMonth)
  });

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
      
      const client = clientMapByName.get(bName);
      if (!client) return;

      const key = `${dateKey}_${client.id}`;
      if (!map.has(key)) {
        map.set(key, { voucherHours: 0, activityHours: 0, clientId: client.id });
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

    activeClients.forEach(client => {
      const clientId = client.id;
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

  const getDaysString = (dates: string[]) => {
    if (dates.length === 0) return '';
    return `(${dates.map(d => parseInt(d.split('-')[2], 10)).join(', ')}일)`;
  };

  const { rows, totalPlannedTime, totalInternalTime, totalExternalTime, totalCoopTime, totalTransTime, totalActivityTime, programTime } = useMemo(() => {
    let tPlanned = 0;
    let tInternal = 0;
    let tExternal = 0;
    let tCoop = 0;
    let tTrans = 0;

    const filteredDays = daysInMonth.filter(day => !isWeekend(day) || true);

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
  }, [daysInMonth, selectedClient, plansByDate, recordsByDate, holidays, activeTemplate, matching, programs, assignedStaff, getSlotCategory]);

  return (
    <div className="space-y-6 print:space-y-0 print:m-0 print:p-0">
      <div className="mb-6 flex flex-col gap-1 print:hidden">
        <h1 className="text-2xl font-bold text-surface-900 dark:text-white flex items-center gap-2">
          <Printer className="w-6 h-6 text-primary-500" />
          활동 기록지
        </h1>
        <p className="text-surface-500 text-sm">월별 활동기록지를 검수하고 출력합니다.</p>
      </div>

      {/* 화면상에서만 보이는 컨트롤 영역 */}
      <div className="print:hidden flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 bg-white dark:bg-surface-900 p-4 rounded-xl shadow-sm border border-surface-200 dark:border-surface-800">
        <div className="flex items-center gap-4 w-full sm:w-auto">
          <div className="flex items-center bg-surface-100 dark:bg-surface-800 p-1 rounded-xl shadow-sm border border-surface-200 dark:border-surface-700">
            <button onClick={handlePrevMonth} className="p-1.5 hover:bg-white dark:hover:bg-surface-700 rounded-lg transition-colors">
              <ChevronLeft className="w-5 h-5 text-surface-600 dark:text-surface-300" />
            </button>
            
            <input
              type="month"
              value={format(currentMonth, 'yyyy-MM')}
              onChange={(e) => {
                if (e.target.value) {
                  setCurrentMonth(parseISO(`${e.target.value}-01`));
                }
              }}
              className="input-field text-lg font-bold text-center w-auto min-w-[160px] px-2 py-1 bg-transparent hover:bg-surface-200 dark:hover:bg-surface-700/50 rounded-xl text-surface-900 dark:text-surface-100 [color-scheme:light] dark:[color-scheme:dark] cursor-pointer transition-colors border-none focus:ring-0"
            />

            <button onClick={handleNextMonth} className="p-1.5 hover:bg-white dark:hover:bg-surface-700 rounded-lg transition-colors">
              <ChevronRight className="w-5 h-5 text-surface-600 dark:text-surface-300" />
            </button>
          </div>
          
          <div className="relative w-48" ref={dropdownRef}>
            <input
              type="text"
              placeholder="이용자 선택..."
              value={searchTerm}
              onChange={(e) => {
                setSearchTerm(e.target.value);
                setShowDropdown(true);
                if (selectedClient) setSelectedClient('');
              }}
              onFocus={() => setShowDropdown(true)}
              onKeyDown={handleKeyDown}
              className="input-field w-full px-4 py-2 bg-surface-50 hover:bg-surface-100 dark:bg-surface-800 dark:hover:bg-surface-700/50 border border-surface-200 dark:border-surface-700 rounded-xl text-surface-900 dark:text-surface-100 transition-colors focus:ring-2 focus:ring-primary-500 focus:border-primary-500"
            />
            {showDropdown && filteredClients.length > 0 && (
              <div className="absolute z-50 w-full mt-1 bg-white dark:bg-surface-800 border border-surface-200 dark:border-surface-700 rounded-xl shadow-lg max-h-60 overflow-y-auto">
                <ul className="py-1">
                  {filteredClients.map((c, index) => (
                    <li 
                      key={c.id}
                      onClick={() => {
                        setSelectedClient(c.id);
                        setSearchTerm(c.name);
                        setShowDropdown(false);
                        setSelectedIndex(-1);
                      }}
                      className={`px-4 py-2 cursor-pointer text-sm transition-colors ${
                        selectedIndex === index 
                          ? 'bg-primary-50 dark:bg-primary-900/30 text-primary-900 dark:text-primary-100' 
                          : 'hover:bg-surface-50 dark:hover:bg-surface-700 text-surface-900 dark:text-surface-100'
                      }`}
                    >
                      {c.name}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </div>
      </div>

      {loading ? (
        <div className="print:hidden flex items-center justify-center py-20"><div className="w-8 h-8 spinner" /></div>
      ) : (
        <div className="print:hidden bg-white dark:bg-surface-900 border border-surface-200 dark:border-surface-800 rounded-xl p-8">
          <div className="flex flex-col xl:flex-row gap-6 items-start">
            <div className="overflow-hidden bg-white dark:bg-surface-900 border border-surface-200 dark:border-surface-800 rounded-xl transition-all flex-1 min-w-0">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse min-w-[800px]">
                <thead>
                  <tr className="bg-surface-50 dark:bg-surface-800/50 border-b border-surface-200 dark:border-surface-700">
                    <th className="py-4 px-6 font-semibold text-sm text-surface-600 dark:text-surface-300 w-[20%]">이용자명</th>
                    <th className="py-4 px-6 font-semibold text-sm text-surface-600 dark:text-surface-300 w-[20%]">검수 상태</th>
                    <th className="py-4 px-6 font-semibold text-sm text-surface-600 dark:text-surface-300 w-[45%]">검수 상세 (시간다름/일지누락/결제누락)</th>
                    <th className="py-4 px-6 font-semibold text-sm text-surface-600 dark:text-surface-300 text-right w-[15%]">액션</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-surface-100 dark:divide-surface-800">
                  {activeClients.map(c => {
                    const stat = discrepancies[c.id] || { match: 0, mismatch: 0, missingRecord: 0, missingVoucher: 0 };
                    const totalIssues = stat.mismatch + stat.missingRecord + stat.missingVoucher;
                    const hasNoData = stat.match === 0 && totalIssues === 0;

                    return (
                      <tr 
                        key={c.id}
                        onClick={() => {
                          setSelectedClient(c.id);
                          setSearchTerm(c.name);
                        }}
                        className="group hover:bg-surface-50 dark:hover:bg-surface-800/50 transition-colors cursor-pointer"
                      >
                        <td className="py-4 px-6">
                          <span className="font-bold text-base text-surface-900 dark:text-surface-100 group-hover:text-primary-600 dark:group-hover:text-primary-400 transition-colors">
                            {c.name}
                          </span>
                        </td>
                        <td className="py-4 px-6">
                          {hasNoData ? (
                            <span className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-surface-100 dark:bg-surface-800 text-surface-600 dark:text-surface-400 text-sm font-medium">
                              기록 없음
                            </span>
                          ) : totalIssues === 0 ? (
                            <span className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-emerald-50 dark:bg-emerald-900/20 text-emerald-700 dark:text-emerald-400 text-sm font-bold border border-emerald-200 dark:border-emerald-800/30">
                              <CheckCircle2 className="w-4 h-4" />
                              모두 일치 ({stat.match}건)
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-red-50 dark:bg-red-900/20 text-red-700 dark:text-red-400 text-sm font-bold border border-red-200 dark:border-red-800/30">
                              <AlertCircle className="w-4 h-4" />
                              검수 필요 ({totalIssues}건)
                            </span>
                          )}
                        </td>
                        <td className="py-4 px-6">
                          {totalIssues > 0 ? (
                            <div className="flex flex-wrap items-center gap-2">
                              {stat.mismatch > 0 && (
                                <span 
                                  onClick={(e) => {
                                    e.preventDefault();
                                    e.stopPropagation();
                                    const openDate = stat.firstMismatchDate || '';
                                    if (openDate) {
                                      setEditingRecordClient(c.id);
                                      setEditingRecordDate(openDate);
                                    }
                                  }}
                                  className="inline-flex items-center px-2 py-1 rounded-md bg-amber-50 dark:bg-amber-900/20 text-amber-700 dark:text-amber-400 border border-amber-200 dark:border-amber-800/30 text-xs font-medium cursor-pointer hover:ring-2 hover:ring-amber-400 hover:ring-offset-1 transition-all"
                                  title="클릭하여 우측 패널에서 수정하기"
                                >
                                  시간다름 <span className="ml-1 font-bold">{stat.mismatch}건</span>
                                  <span className="ml-1 text-[10px] opacity-75">{getDaysString(stat.mismatchDates)}</span>
                                </span>
                              )}
                              {stat.missingRecord > 0 && (
                                <span 
                                  onClick={(e) => {
                                    e.preventDefault();
                                    e.stopPropagation();
                                    const openDate = stat.firstMissingRecordDate || '';
                                    if (openDate) {
                                      setEditingRecordClient(c.id);
                                      setEditingRecordDate(openDate);
                                    }
                                  }}
                                  className="inline-flex items-center px-2 py-1 rounded-md bg-rose-50 dark:bg-rose-900/20 text-rose-700 dark:text-rose-400 border border-rose-200 dark:border-rose-800/30 text-xs font-medium cursor-pointer hover:ring-2 hover:ring-rose-400 hover:ring-offset-1 transition-all"
                                  title="클릭하여 우측 패널에서 수정하기"
                                >
                                  일지누락 <span className="ml-1 font-bold">{stat.missingRecord}건</span>
                                  <span className="ml-1 text-[10px] opacity-75">{getDaysString(stat.missingRecordDates)}</span>
                                </span>
                              )}
                              {stat.missingVoucher > 0 && (
                                <span 
                                  onClick={(e) => {
                                    e.preventDefault();
                                    e.stopPropagation();
                                    const openDate = stat.firstMissingVoucherDate || '';
                                    if (openDate) {
                                      setEditingRecordClient(c.id);
                                      setEditingRecordDate(openDate);
                                    }
                                  }}
                                  className="inline-flex items-center px-2 py-1 rounded-md bg-purple-50 dark:bg-purple-900/20 text-purple-700 dark:text-purple-400 border border-purple-200 dark:border-purple-800/30 text-xs font-medium cursor-pointer hover:ring-2 hover:ring-purple-400 hover:ring-offset-1 transition-all"
                                  title="클릭하여 우측 패널에서 수정하기"
                                >
                                  결제누락 <span className="ml-1 font-bold">{stat.missingVoucher}건</span>
                                  <span className="ml-1 text-[10px] opacity-75">{getDaysString(stat.missingVoucherDates)}</span>
                                </span>
                              )}
                            </div>
                          ) : (
                            <span className="text-surface-400 dark:text-surface-600 text-sm">-</span>
                          )}
                        </td>
                        <td className="py-4 px-6 text-right">
                          <button 
                            className="inline-flex items-center gap-1.5 px-4 py-2 bg-white dark:bg-surface-800 hover:bg-surface-50 dark:hover:bg-surface-700 text-surface-700 dark:text-surface-300 border border-surface-200 dark:border-surface-700 rounded-lg text-sm font-medium transition-all group-hover:border-primary-300 dark:group-hover:border-primary-700 group-hover:text-primary-600 dark:group-hover:text-primary-400 shadow-sm"
                            onClick={(e) => {
                              e.stopPropagation();
                              setSelectedClient(c.id);
                              setSearchTerm(c.name);
                            }}
                          >
                            출력 화면 <ChevronRight className="w-4 h-4 opacity-50" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          <div className="w-full xl:w-[380px] shrink-0 sticky top-6">
            <ActivityRecordModal
              isOpen={!!(editingRecordClient && editingRecordDate)}
              onClose={() => {
                setEditingRecordClient(null);
                setEditingRecordDate(null);
              }}
              selectedDate={editingRecordDate || ''}
              selectedClient={editingRecordClient || ''}
              clientGroup={editingRecordClient ? (classMatchings.find(m => m.beneficiaryId === editingRecordClient)?.group || '') : ''}
              issueDates={discrepancies[editingRecordClient || '']?.issueDates || []}
              onNavigateDate={(date) => setEditingRecordDate(date)}
              plans={plans}
              records={records}
              setRecords={setRecords}
              beneficiaries={beneficiaries}
              employees={employees}
              organizationId={userData?.organizationId || ''}
              userId={userData?.id || ''}
              dailyPlanTemplate={organization?.dailyPlanTemplate}
              voucherPayments={vouchers}
            />
          </div>
        </div>
          
          {activeClients.length === 0 && (
            <div className="text-center py-10 text-surface-500">
              선택한 월에 매칭된 이용자가 없습니다.
            </div>
          )}
        </div>
      )}

      {/* Modal Preview */}
      {selectedClient && client && (
        <div className="fixed inset-0 z-[100] flex flex-col bg-surface-900/80 backdrop-blur-sm print:static print:bg-white print:block print:inset-auto">
          {/* Header */}
          <div className="flex items-center justify-between px-4 py-3 bg-white dark:bg-surface-800 border-b border-surface-200 dark:border-surface-700 shadow-sm print:hidden">
            <div className="flex items-center gap-4">
              <h2 className="text-lg font-bold text-surface-900 dark:text-surface-100">행정 문서 미리보기</h2>
              <div className="flex items-center gap-1 bg-surface-100 dark:bg-surface-900 rounded-lg p-1 border border-surface-200 dark:border-surface-700">
                <button onClick={() => setZoom(z => Math.max(0.5, z - 0.1))} className="p-1 hover:bg-white dark:hover:bg-surface-800 rounded shadow-sm text-surface-600 dark:text-surface-400 hover:text-surface-900 dark:hover:text-surface-100"><ZoomOut className="w-4 h-4" /></button>
                <span className="text-sm font-medium w-12 text-center select-none text-surface-700 dark:text-surface-300">{Math.round(zoom * 100)}%</span>
                <button onClick={() => setZoom(z => Math.min(2, z + 0.1))} className="p-1 hover:bg-white dark:hover:bg-surface-800 rounded shadow-sm text-surface-600 dark:text-surface-400 hover:text-surface-900 dark:hover:text-surface-100"><ZoomIn className="w-4 h-4" /></button>
              </div>
            </div>
            <div className="flex items-center gap-3">
              <button 
                onClick={handleExcelDownload} 
                className="btn bg-surface-100 hover:bg-surface-200 text-surface-700 dark:bg-surface-700 dark:hover:bg-surface-600 dark:text-surface-100 font-bold py-2 flex items-center gap-2 transition-colors"
              >
                <Download className="w-4 h-4" />
                <span className="hidden sm:inline">Excel 다운로드</span>
              </button>
              <button 
                onClick={handlePdfDownload} 
                className="btn bg-primary-600 hover:bg-primary-700 text-white font-bold py-2 flex items-center gap-2 transition-colors shadow-sm"
              >
                <Download className="w-4 h-4" />
                <span className="hidden sm:inline">PDF 다운로드</span>
              </button>
              <button 
                onClick={handlePrint} 
                className="btn bg-surface-700 hover:bg-surface-800 text-white font-bold py-2 flex items-center gap-2 transition-colors shadow-sm"
              >
                <Printer className="w-4 h-4" />
                <span className="hidden sm:inline">인쇄</span>
              </button>
              <div className="w-px h-6 bg-surface-300 dark:bg-surface-600 mx-1"></div>
              <button 
                onClick={() => setSelectedClient('')} 
                className="p-2 bg-surface-100 hover:bg-surface-200 dark:bg-surface-800 dark:hover:bg-surface-700 rounded-full text-surface-600 dark:text-surface-400 hover:text-surface-900 dark:hover:text-surface-100 transition-colors"
                title="닫기"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>

          {/* Body */}
          <div className="flex-1 overflow-auto p-4 sm:p-8 flex justify-center items-start print:p-0 print:overflow-visible relative" onClick={() => setSelectedClient('')}>
            <div 
              id="print-zoom-container"
              style={{ transform: `scale(${zoom})`, transformOrigin: 'top center', transition: 'transform 0.2s ease-out' }}
              className="bg-white shadow-2xl print:shadow-none print:transform-none origin-top print:m-0 my-4"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="bg-white p-10 overflow-hidden print:p-0 print:border-none print:overflow-visible">
          <style type="text/css" media="print">
            {`
              @page { size: A4 portrait; margin: 10mm; }
              #print-zoom-container { transform: none !important; margin: 0 !important; }
              * { -webkit-print-color-adjust: exact !important; color-adjust: exact !important; print-color-adjust: exact !important; }
            `}
          </style>
          {/* A4 용지 비율에 맞춘 컨테이너 (세로) */}
          <div ref={printRef} className="min-w-[794px] max-w-[794px] mx-auto bg-white text-black text-[11px] print:w-full print:max-w-none print:min-w-0 font-sans print-doc" style={{ fontFamily: '"Malgun Gothic", "Dotum", sans-serif' }}>
            <style type="text/css">
              {`
                .print-doc table, .print-doc th, .print-doc td { border-color: #666666 !important; }
              `}
            </style>
            
            <h1 className="text-center text-xl font-bold mb-4 tracking-tight">주간활동서비스 월별 활동계획 및 기록지({format(currentMonth, 'yyyy년 MM월')})</h1>
            
            <table className="w-full border-collapse border text-center mb-2">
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
                <tr className="h-8">
                  <th className="border border-black bg-gray-100 font-semibold">작성자</th>
                  <td className="border border-black">{userData?.name}</td>
                  <th className="border border-black bg-gray-100 font-semibold">작성일자</th>
                  <td className="border border-black">{format(new Date(), 'yyyy-MM-dd')}</td>
                  <td className="border border-black bg-gray-100" colSpan={3}>{format(currentMonth, 'yyyy-MM')}</td>
                </tr>
                <tr className="h-8">
                  <th className="border border-black bg-gray-100 font-semibold">수급자(성명)</th>
                  <td className="border border-black">{client.name}</td>
                  <th className="border border-black bg-gray-100 font-semibold">담당 제공인력</th>
                  <td className="border border-black" colSpan={4}>{assignedStaff?.name || ''}</td>
                </tr>
                <tr className="h-8">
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
                <tr className="h-8">
                  <td className="border border-black bg-orange-50 font-bold" colSpan={2}>{totalActivityTime.toFixed(1)}</td>
                  <td className="border border-black text-left pl-2">자체 외부 프로그램 이용시간</td>
                  <td className="border border-black font-bold">{totalExternalTime.toFixed(1)}</td>
                  <td className="border border-black bg-gray-200 font-bold">{totalActivityTime > 0 ? Math.round((totalExternalTime / totalActivityTime) * 100) : 0}%</td>
                </tr>
                <tr className="h-8">
                  <th className="border border-black bg-gray-100 font-semibold">총 계획시간</th>
                  <td className="border border-black font-bold">월 ( {Number.isInteger(totalPlannedTime) ? totalPlannedTime : totalPlannedTime.toFixed(1)} ) 시간</td>
                  <th className="border border-black bg-orange-100 font-semibold">프로그램 시간</th>
                  <th className="border border-black bg-orange-100 font-semibold">송영시간</th>
                  <td className="border border-black text-left pl-2">협력기관 이용시간</td>
                  <td className="border border-black font-bold bg-gray-50">{totalCoopTime.toFixed(1)}</td>
                  <td className="border border-black bg-gray-200 font-bold">{totalActivityTime > 0 ? Math.round((totalCoopTime / totalActivityTime) * 100) : 0}%</td>
                </tr>
                <tr className="h-8">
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

            <table className="w-full border-collapse border text-center text-[10px] leading-relaxed">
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
                <tr className="bg-gray-100">
                  <th className="border border-black py-1">날짜</th>
                  <th className="border border-black py-1">요일</th>
                  <th className="border border-black py-1">서비스<br/>제공자</th>
                  <th className="border border-black py-1">활동계획</th>
                  <th className="border border-black py-1">활동기록</th>
                  <th className="border border-black py-1">개별 특이사항</th>
                  <th className="border border-black py-1">내부</th>
                  <th className="border border-black py-1">외부</th>
                  <th className="border border-black py-1">협력</th>
                  <th className="border border-black py-1">송영</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r, i) => {
                  const dateStr = format(r.date, 'yyyy-MM-dd');
                  const hasIssue = discrepancies[selectedClient]?.issueDates.includes(dateStr);
                  return (
                  <tr key={i} className={`min-h-[28px] ${hasIssue ? 'bg-[#ffebee]' : ''}`}>
                    <td className="border border-black py-1 align-middle">{r.dayStr}</td>
                    <td className="border border-black py-1 align-middle">{r.dayOfWeek}</td>
                    <td className="border border-black py-1 align-middle">{r.provider}</td>
                    <td className="border border-black text-left px-1.5 py-1 whitespace-pre-line align-middle">{r.planText}</td>
                    <td className="border border-black text-left px-1.5 py-1 whitespace-pre-line align-middle">{r.recordText}</td>
                    <td className="border border-black text-left px-1.5 py-1 whitespace-pre-line align-middle">{r.noteText}</td>
                    <td className="border border-black py-1 align-middle">{r.dailyInternal > 0 ? r.dailyInternal.toFixed(1) : '0.0'}</td>
                    <td className="border border-black py-1 align-middle">{r.dailyExternal > 0 ? r.dailyExternal.toFixed(1) : '0.0'}</td>
                    <td className="border border-black py-1 align-middle">{r.dailyCoop > 0 ? r.dailyCoop.toFixed(1) : '0.0'}</td>
                    <td className="border border-black py-1 align-middle">{r.dailyTrans > 0 ? r.dailyTrans.toFixed(1) : '0.0'}</td>
                  </tr>
                  );
                })}
                <tr className="bg-gray-100 h-6">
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
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
