import { useState, useMemo, useEffect } from 'react';

import { format, parseISO } from 'date-fns';
import { ko } from 'date-fns/locale';
import { X, Edit2, CheckCircle2, AlertCircle, Clock, Trash2, Edit3, Plus, FileText, UserPlus, ChevronLeft, ChevronRight, ChevronDown } from 'lucide-react';
import { getPrograms } from '../../lib/firestore/programs';
import { addActivityRecord, updateActivityRecord, confirmActivityRecord, unconfirmActivityRecord } from '../../lib/firestore/activityRecords';
import type { ActivityPlan, TimeSlot } from '../../types/activityPlan';
import type { ActivityRecord, ActivityRecordFormData } from '../../types/activityRecord';
import type { Beneficiary } from '../../types/beneficiary';
import type { User as AppUser } from '../../types/user';
import type { Program } from '../../types/program';
import type { VoucherPayment } from '../../types/voucherPayment';
import toast from 'react-hot-toast';
import ErrorBoundary from '../common/ErrorBoundary';

const PROGRAM_CATEGORIES = ['내부', '외부', '결석', '송영', '귀가', '기타'];
const REQUIRED_SLOTS = ['오전송영', '오전', '점심', '오후1', '오후2', '오후송영'];

import { PendingReviewBanner } from './ActivityRecord/PendingReviewBanner';
import { ActivityRecordReadOnly } from './ActivityRecord/ActivityRecordReadOnly';
import { ActivityRecordEditable } from './ActivityRecord/ActivityRecordEditable';
interface ActivityRecordModalProps {
  isOpen: boolean;
  onClose: () => void;
  selectedDate: string;
  selectedClient: string;
  clientGroup: string;
  plans: ActivityPlan[];
  records: ActivityRecord[];
  setRecords: React.Dispatch<React.SetStateAction<ActivityRecord[]>>;
  beneficiaries: Beneficiary[];
  employees: AppUser[];
  organizationId: string;
  userId: string;
  dailyPlanTemplate?: { id: string; name: string; startTime: string; endTime: string; }[];
  voucherPayments?: VoucherPayment[];
  issueDates?: string[];
  onNavigateDate?: (date: string) => void;
}

const DEFAULT_TIMES: Record<string, { start: string, end: string }> = {
  '오전송영': { start: '09:00', end: '09:30' },
  '오전': { start: '09:30', end: '12:00' },
  '점심': { start: '12:00', end: '13:00' },
  '오후1': { start: '13:00', end: '15:00' },
  '오후2': { start: '15:00', end: '17:30' },
  '오후송영': { start: '17:30', end: '18:00' }
};

export default function ActivityRecordModal({
  isOpen, onClose, selectedDate, selectedClient, clientGroup, plans, records, setRecords, beneficiaries, employees, organizationId, userId, dailyPlanTemplate, voucherPayments, issueDates, onNavigateDate
}: ActivityRecordModalProps) {
  const [programs, setPrograms] = useState<Program[]>([]);
  const [editingSlot, setEditingSlot] = useState<string | null>(null);
  const [isRecordEditing, setIsRecordEditing] = useState(false);
  const [confirmedIds, setConfirmedIds] = useState<Set<string>>(new Set());

  const staffRecords = useMemo(() => {
    return records.filter(
      r => r.date === selectedDate && r.beneficiaryId === selectedClient &&
           (r.status === 'pending_review' || !r.timeSlot || confirmedIds.has(r.id!))
    );
  }, [records, selectedDate, selectedClient, confirmedIds]);

  const handleToggleConfirm = async (recordId: string, currentStatus: string) => {
    try {
      if (currentStatus === 'completed') {
        await unconfirmActivityRecord(recordId);
        setConfirmedIds(prev => {
          const next = new Set(prev);
          next.delete(recordId);
          return next;
        });
        setRecords(prev => prev.map(r => r.id === recordId ? { ...r, status: 'pending_review' } : r));
        toast.success('확인이 취소되었습니다.');
      } else {
        await confirmActivityRecord(recordId);
        setConfirmedIds(prev => new Set(prev).add(recordId));
        setRecords(prev => prev.map(r => r.id === recordId ? { ...r, status: 'completed' } : r));
        toast.success('확인 처리되었습니다.');
      }
    } catch (err) {
      console.error(err);
      toast.error('상태 변경에 실패했습니다.');
    }
  };

  const handleSlotDelete = async (slot: string, record: ActivityRecord | undefined) => {
    try {
      if (record?.id) {
        // 낙관적 업데이트
        setRecords(prev => prev.map(r => r.id === record.id ? { ...r, status: 'hidden', programCategory: '', supportContent: '' } : r));
        toast.success('항목이 제거되었습니다.');
        
        // 서버 통신
        await updateActivityRecord(record.id, { status: 'hidden', programCategory: '', supportContent: '' });
      } else {
        if (!organizationId || !userId) {
          toast.error('권한 정보가 없어 삭제할 수 없습니다.');
          return;
        }
        
        const defTime = getSlotDefaultTime(slot);
        
        const hiddenRecordData: ActivityRecordFormData = {
          date: selectedDate,
          beneficiaryId: selectedClient,
          beneficiaryName: selectedClientName,
          timeSlot: slot,
          programCategory: '',
          startTime: defTime.start,
          endTime: defTime.end,
          status: 'hidden',
          supportContent: '',
          paymentApproved: false,
          paymentModified: false,
        };
        
        const tempId = `temp_${new Date().getTime()}`;
        
        // 낙관적 업데이트
        setRecords(prev => [...prev, { 
          id: tempId, 
          orgId: organizationId,
          createdBy: userId,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          ...hiddenRecordData 
        } as ActivityRecord]);
        
        toast.success('항목이 제거되었습니다.');
        
        // 백그라운드 통신
        const docId = await addActivityRecord(organizationId, userId, hiddenRecordData);
        setRecords(prev => prev.map(r => r.id === tempId ? { ...r, id: docId } : r));
      }
    } catch (err: unknown) {
      console.error('Delete error:', err);
      toast.error(`삭제 중 오류가 발생했습니다: ${err instanceof Error ? err.message : '알 수 없는 오류'}`);
    }
  };

  const handleSlotRestore = async (slot: string, record: ActivityRecord | undefined) => {
    if (record?.id) {
      try {
        await updateActivityRecord(record.id, { status: 'completed' });
        setRecords(prev => prev.map(r => r.id === record.id ? { ...r, status: 'completed' } : r));
        toast.success(`${slot} 항목이 복원되었습니다.`);
      } catch (err) {
        console.error(err);
        toast.error('복원에 실패했습니다.');
      }
    }
  };

  useEffect(() => {
    if (isOpen) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setIsRecordEditing(false);
      setEditingSlot(null);
      setConfirmedIds(new Set());
    }
  }, [isOpen, selectedDate, selectedClient]);

  const dynamicSlots = useMemo(() => {
    return dailyPlanTemplate?.length ? dailyPlanTemplate.map(t => t.name) : REQUIRED_SLOTS;
  }, [dailyPlanTemplate]);

  const getSlotDefaultTime = (slotName: string) => {
    const tpl = dailyPlanTemplate?.find(t => t.name === slotName);
    if (tpl) return { start: tpl.startTime, end: tpl.endTime };
    return DEFAULT_TIMES[slotName] || { start: '09:00', end: '10:00' };
  };

  const hiddenSlots = useMemo(() => {
    if (!isOpen) return [];
    return records
      .filter(r => r.date === selectedDate && r.beneficiaryId === selectedClient && r.status === 'hidden' && r.timeSlot)
      .map(r => r.timeSlot as string);
  }, [isOpen, records, selectedDate, selectedClient]);

  useEffect(() => {
    if (isOpen && organizationId) {
      getPrograms(organizationId).then(setPrograms).catch(console.error);
    }
  }, [isOpen, organizationId]);

  const client = beneficiaries.find(b => b.id === selectedClient);
  const selectedClientName = client?.name || '';

  const todayVoucherMinutes = (() => {
    if (!voucherPayments || !selectedClientName || !selectedDate) return 0;
    
    // selectedDate is 'YYYY-MM-DD'
    return voucherPayments
      .filter(vp => {
        // Remove spaces for comparison just in case
        const nameMatch = vp.beneficiaryName?.replace(/\s/g, '') === selectedClientName.replace(/\s/g, '');
        if (!nameMatch) return false;
        
        let startDateStr = '';
        if (vp.startTime) {
            const stStr = String(vp.startTime).trim();
            const numVal = Number(stStr);
            if (!isNaN(numVal) && numVal > 20000) {
                const excelEpoch = new Date(Date.UTC(1899, 11, 30));
                const dt = new Date(excelEpoch.getTime() + numVal * 86400000);
                startDateStr = dt.toISOString().split('T')[0];
            } else {
                // If it's already YYYY-MM-DD or YYYY.MM.DD
                startDateStr = stStr.substring(0, 10).replace(/[\\/.]/g, '-');
            }
        }
        
        const isDate = /^\d{4}-\d{2}-\d{2}/.test(startDateStr);
        // If startTime is not a valid date, fallback to approvedAt
        let dateKey = isDate ? startDateStr : (vp.approvedAt ? String(vp.approvedAt).substring(0, 10).replace(/[\\/.]/g, '-') : '');
        
        // If dateKey is YYYYMMDD without dashes, add them
        if (/^\d{8}$/.test(dateKey)) {
            dateKey = `${dateKey.slice(0, 4)}-${dateKey.slice(4, 6)}-${dateKey.slice(6, 8)}`;
        }
        
        return dateKey === selectedDate;
      })
      .reduce((sum, vp) => {
        // Handle mismatch between schema (totalMinutes) and uploaded data (usedHours)
        const vpRecord = vp as VoucherPayment & { usedHours?: number };
        const baseMins = Math.abs(vpRecord.totalMinutes ?? (vpRecord.usedHours ? vpRecord.usedHours * 60 : 0));

        // Excel formula: +정상결제 +소급결제 -승인취소 -매입취소 -인정결제
        // 인정결제는 서비스유형(serviceType) 기준이며 paymentType과 독립적으로 추가 차감됨
        let contribution = 0;
        if (vp.paymentType === '정상결제' || vp.paymentType === '소급결제') {
            contribution += baseMins;
        } else if (vp.paymentType === '승인취소' || vp.paymentType === '매입취소') {
            contribution -= baseMins;
        }
        if (vp.serviceType === '인정결제') {
            contribution -= baseMins;
        }
        return sum + contribution;
      }, 0);
  })();

  if (!isOpen) {
    return (
      <div className="glass-card p-12 flex flex-col items-center justify-center text-center h-[calc(100vh-8rem)] min-h-[400px] border-dashed border-2 border-surface-200 dark:border-surface-700 bg-surface-50/50 dark:bg-surface-900/20">
        <div className="w-16 h-16 rounded-full bg-surface-100 dark:bg-surface-800 flex items-center justify-center mb-4">
          <Edit2 className="w-8 h-8 text-surface-400 dark:text-surface-500" />
        </div>
        <h3 className="text-lg font-bold text-surface-900 dark:text-surface-100 mb-1">일정 기록 정보</h3>
        <p className="text-surface-500 dark:text-surface-400 text-sm max-w-[250px]">
          왼쪽 달력에서 날짜나 일정을 선택하면<br/>상세 정보가 표시됩니다.
        </p>
      </div>
    );
  }

  const getDayOfWeek = (dateStr: string) => {
    try {
      return format(parseISO(dateStr), 'E', { locale: ko });
    } catch {
      return '';
    }
  };



  const formatMinutes = (m: number) => {
    const h = Math.floor(m / 60);
    const rem = m % 60;
    return `${h > 0 ? h + '시간 ' : ''}${rem > 0 ? rem + '분' : ''}`.trim() || '0분';
  };

  const handleAddOrUpdate = async (record: ActivityRecord | undefined, sourcePlan: ActivityPlan | undefined, timeSlot: string, field: string, value: string) => {
    try {
      if (record && record.id) {
        let newStatus = record.status;
        if (field === 'supportContent' || field === 'programCategory') {
          newStatus = value.trim() !== '' ? 'completed' : 'completed';
        }
        await updateActivityRecord(record.id, { [field]: value, status: newStatus });
        setRecords(prev => prev.map(r => r.id === record.id ? { ...r, [field]: value, status: newStatus } : r));
        toast.success('저장되었습니다.', { id: 'auto-save' });
      } else {
        if (!organizationId || !userId) return;
        if (!value || value.trim() === '') return;
        
        const newStatus = 'completed';
        const defTime = getSlotDefaultTime(timeSlot);

        const newRecordData: ActivityRecordFormData = {
          date: selectedDate,
          beneficiaryId: selectedClient,
          beneficiaryName: selectedClientName,
          timeSlot: timeSlot,
          programCategory: sourcePlan?.program || '',
          startTime: sourcePlan?.startTime || defTime.start,
          endTime: sourcePlan?.endTime || defTime.end,
          status: newStatus as 'completed' | 'hidden',
          supportContent: '',
          paymentApproved: false,
          paymentModified: false
        };
        (newRecordData as Record<string, unknown>)[field] = value;

        const docId = await addActivityRecord(organizationId, userId, newRecordData);
        const newRecord = {
          id: docId,
          orgId: organizationId,
          createdBy: userId,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          ...newRecordData
        } as ActivityRecord;
        setRecords(prev => [...prev, newRecord]);
        toast.success('새 항목으로 저장되었습니다.', { id: 'auto-save' });
      }
    } catch (err) {
      console.error(err);
      toast.error('저장에 실패했습니다.');
    }
  };

  const handleSubstituteStaffChange = async (record: ActivityRecord | undefined, staffId: string, staffName: string) => {
    try {
      if (record && record.id) {
        await updateActivityRecord(record.id, { substituteStaffId: staffId, substituteStaffName: staffName });
        setRecords(prev => prev.map(r => r.id === record?.id ? { ...r, substituteStaffId: staffId, substituteStaffName: staffName } : r));
        toast.success('대체인력이 설정되었습니다.', { id: 'auto-save-staff' });
      } else {
        if (!organizationId || !userId) return;
        const newRecordData: ActivityRecordFormData = {
          date: selectedDate,
          beneficiaryId: selectedClient,
          beneficiaryName: selectedClientName,
          timeSlot: '기타',
          programCategory: '',
          startTime: '09:00',
          endTime: '18:00',
          status: 'completed',
          supportContent: '',
          paymentApproved: false,
          paymentModified: false,
          substituteStaffId: staffId,
          substituteStaffName: staffName
        };
        const docId = await addActivityRecord(organizationId, userId, newRecordData);
        setRecords(prev => [...prev, { 
          id: docId, 
          orgId: organizationId,
          createdBy: userId,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          ...newRecordData 
        } as ActivityRecord]);
        toast.success('대체인력이 설정되었습니다.', { id: 'auto-save-staff' });
      }
    } catch (err) {
      console.error(err);
      toast.error('대체인력 설정에 실패했습니다.');
    }
  };

  const handleSaveAll = async () => {
    try {
      const promises: Promise<void>[] = [];
      const updatedRecords: ActivityRecord[] = [...records];
      
      for (const slot of dynamicSlots) {
        if (hiddenSlots.includes(slot)) continue;
        
        const record = records.find(r => r.date === selectedDate && r.timeSlot === slot && r.beneficiaryId === selectedClient);
        const plan = plans.find(p => p.date === selectedDate && p.timeSlot === slot && p.clientId === selectedClient);
        const groupPlan = plans.find(p => p.date === selectedDate && p.timeSlot === slot && p.group === clientGroup && !p.clientId);
        const currentPlan = plan || groupPlan;
        
        if (record) {
          if (record.status !== 'completed' && record.status !== 'hidden') {
            promises.push(updateActivityRecord(record.id!, { status: 'completed' }));
            const index = updatedRecords.findIndex(r => r.id === record.id);
            if (index !== -1) updatedRecords[index] = { ...updatedRecords[index], status: 'completed' };
          }
        } else {
          if (!organizationId || !userId) continue;
          const defTime = getSlotDefaultTime(slot);
          
          const newRecordData: ActivityRecordFormData = {
            date: selectedDate,
            beneficiaryId: selectedClient,
            beneficiaryName: selectedClientName,
            timeSlot: slot,
            programCategory: currentPlan?.program || '',
            startTime: currentPlan?.startTime || defTime.start,
            endTime: currentPlan?.endTime || defTime.end,
            status: 'completed',
            supportContent: '',
            paymentApproved: false,
            paymentModified: false
          };
          promises.push(
            addActivityRecord(organizationId, userId, newRecordData).then(docId => {
              updatedRecords.push({ 
                id: docId, 
                orgId: organizationId,
                createdBy: userId,
                createdAt: new Date().toISOString(),
                updatedAt: new Date().toISOString(),
                ...newRecordData 
              } as ActivityRecord);
            })
          );
        }
      }
      
      await Promise.all(promises);
      setRecords(updatedRecords);
      toast.success('활동 기록이 완료되었습니다.', { id: 'save-all' });
      
      if (document.activeElement instanceof HTMLElement) {
        document.activeElement.blur();
      }
      setTimeout(() => {
        setIsRecordEditing(false);
      }, 150);
      
    } catch (error) {
      console.error(error);
      toast.error('기록 완료 처리 중 오류가 발생했습니다.');
    }
  };

  return (
    <ErrorBoundary
      fallback={(error, resetError) => (
        <div className="glass-card p-8 flex flex-col items-center justify-center text-center h-[calc(100vh-8rem)] min-h-[400px]">
          <div className="w-16 h-16 rounded-full bg-red-50 dark:bg-red-900/20 flex items-center justify-center mb-4">
            <AlertCircle className="w-8 h-8 text-red-500" />
          </div>
          <h3 className="text-lg font-bold text-surface-900 dark:text-surface-100 mb-2">기록 정보를 불러오는 중 오류가 발생했습니다.</h3>
          <p className="text-surface-500 dark:text-surface-400 text-sm mb-6 max-w-sm">{error.message}</p>
          <div className="flex gap-2">
            <button onClick={resetError} className="btn btn-primary px-4 py-2 text-sm">다시 시도</button>
            <button onClick={onClose} className="btn px-4 py-2 text-sm bg-surface-100 text-surface-700 hover:bg-surface-200">닫기</button>
          </div>
        </div>
      )}
    >
      <div className="glass-card p-4 sm:p-5 border-t-4 border-t-primary-500 animate-fade-in shadow-glass-lg flex flex-col max-h-[calc(100vh-8rem)] relative">
        <button 
          onClick={onClose} 
          className="absolute top-4 right-4 sm:top-5 sm:right-5 text-surface-400 hover:text-surface-600 bg-surface-50 hover:bg-surface-100 dark:bg-surface-800 dark:hover:bg-surface-700 p-1.5 rounded-lg transition-colors shrink-0 z-10"
        >
          <X className="w-5 h-5" />
        </button>
        {/* 직원 기록 영역 (활동 기록 정보 위에 별도 항목으로 배치) */}
        {staffRecords.length > 0 && (
          <div className="shrink-0 mb-4 pb-4 border-b border-surface-200 dark:border-surface-700/50 pr-8 sm:pr-10">
            <PendingReviewBanner
              pendingRecords={staffRecords}
              employees={employees}
              onToggleConfirm={handleToggleConfirm}
            />
          </div>
        )}

        {/* 상단 고정 헤더: 제목 및 날짜/바우처 정보 */}
        <div className="flex flex-col gap-3 mb-4 shrink-0">
          {/* 상단 1열: 제목 및 액션 버튼 */}
          <div className={`flex justify-between items-center w-full gap-2 ${staffRecords.length === 0 ? 'pr-10 sm:pr-12' : ''}`}>
            <h2 className="text-lg font-bold text-surface-900 dark:text-surface-100 flex items-center gap-2 whitespace-nowrap">
              <Edit2 className="w-5 h-5 text-primary-500 shrink-0" />
              <span>활동 기록 정보</span>
            </h2>
            <div className="flex items-center gap-2 shrink-0">
              {!isRecordEditing && (
                <button
                  onClick={() => setIsRecordEditing(true)}
                  className="btn btn-primary text-xs px-3 py-1.5 whitespace-nowrap shrink-0"
                >
                  수정
                </button>
              )}
            </div>
          </div>

          {/* 하단 2열: 날짜/이름/바우처 및 오류 네비게이션 */}
          <div className="flex flex-col gap-2.5">
            <p className="text-sm text-surface-500 dark:text-surface-400 flex flex-wrap items-center gap-2">
              <span className="shrink-0 font-medium text-surface-700 dark:text-surface-300">{selectedClientName}님의 {selectedDate}({getDayOfWeek(selectedDate)})</span>
              <span className={`inline-flex shrink-0 whitespace-nowrap items-center gap-1 px-2 py-0.5 rounded text-xs font-semibold ${todayVoucherMinutes > 0 ? 'bg-indigo-100 text-indigo-700 dark:bg-indigo-900/30 dark:text-indigo-300' : 'bg-surface-100 text-surface-500 dark:bg-surface-800 dark:text-surface-400'}`}>
                {todayVoucherMinutes > 0 ? `바우처 결제 ${formatMinutes(todayVoucherMinutes)}` : '바우처 결제 내역 없음'}
              </span>
            </p>

            {issueDates && issueDates.length > 0 && (
              <div className="flex items-center bg-surface-100 dark:bg-surface-800 rounded-lg border border-surface-200 dark:border-surface-700/50 p-0.5 w-fit max-w-full overflow-hidden">
                <button
                  onClick={() => {
                    const idx = issueDates.indexOf(selectedDate);
                    if (idx > 0) {
                      onNavigateDate?.(issueDates[idx - 1]);
                    } else if (idx === -1) {
                      const prevDate = [...issueDates].reverse().find(d => d < selectedDate);
                      if (prevDate) onNavigateDate?.(prevDate);
                    }
                  }}
                  disabled={
                    !issueDates.length ||
                    (issueDates.indexOf(selectedDate) <= 0 && !issueDates.some(d => d < selectedDate))
                  }
                  className="p-1 shrink-0 text-surface-500 hover:text-surface-900 dark:hover:text-surface-100 disabled:opacity-30 transition-colors"
                  title="이전 오류 건으로 이동"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <span className="text-xs font-semibold px-3 text-surface-600 dark:text-surface-300 truncate whitespace-nowrap">
                  {issueDates.indexOf(selectedDate) !== -1
                    ? `${issueDates.indexOf(selectedDate) + 1} / ${issueDates.length}`
                    : (issueDates.length > 0 ? `수정 완료` : `모두 완료`)}
                </span>
                <button
                  onClick={() => {
                    const idx = issueDates.indexOf(selectedDate);
                    if (idx !== -1 && idx < issueDates.length - 1) {
                      onNavigateDate?.(issueDates[idx + 1]);
                    } else if (idx === -1) {
                      const nextDate = issueDates.find(d => d > selectedDate);
                      if (nextDate) onNavigateDate?.(nextDate);
                    }
                  }}
                  disabled={
                    !issueDates.length ||
                    (issueDates.indexOf(selectedDate) !== -1
                      ? issueDates.indexOf(selectedDate) >= issueDates.length - 1
                      : !issueDates.some(d => d > selectedDate))
                  }
                  className="p-1 shrink-0 text-surface-500 hover:text-surface-900 dark:hover:text-surface-100 disabled:opacity-30 transition-colors"
                  title="다음 오류 건으로 이동"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            )}
          </div>
        </div>

        {/* 활동 기록 정보 스크롤 영역 */}
        <div className={`flex-1 overflow-y-auto pr-2 sm:pr-4 ${!isRecordEditing ? '[&::-webkit-scrollbar]:hidden [-ms-overflow-style:none] [scrollbar-width:none]' : ''}`}>
          {!isRecordEditing ? (
            <ActivityRecordReadOnly
              dynamicSlots={dynamicSlots}
              hiddenSlots={hiddenSlots}
              records={records}
              plans={plans}
              selectedDate={selectedDate}
              selectedClient={selectedClient}
              clientGroup={clientGroup}
              getSlotDefaultTime={getSlotDefaultTime}
            />
          ) : (
            <ActivityRecordEditable
              dynamicSlots={dynamicSlots}
              hiddenSlots={hiddenSlots}
              records={records}
              plans={plans}
              selectedDate={selectedDate}
              selectedClient={selectedClient}
              clientGroup={clientGroup}
              getSlotDefaultTime={getSlotDefaultTime}
              programs={programs}
              editingSlot={editingSlot}
              setEditingSlot={setEditingSlot}
              handleAddOrUpdate={handleAddOrUpdate}
              handleSlotDelete={handleSlotDelete}
              handleSlotRestore={handleSlotRestore}
              handleSubstituteStaffChange={handleSubstituteStaffChange}
              employees={employees}
            />
          )}
        </div>
        
      <div className="pt-6 mt-4 border-t border-surface-200 dark:border-surface-700 flex justify-end gap-3 shrink-0">
          {!isRecordEditing ? (
            <button onClick={onClose} className="btn btn-primary">
              닫기
            </button>
          ) : (
            <>
              <button onClick={() => setIsRecordEditing(false)} className="btn btn-outline">
                취소
              </button>
              <button 
                onClick={handleSaveAll} 
                className="btn btn-primary"
              >
                저장 및 닫기
              </button>
            </>
          )}
        </div>
        
        {/* 삭제 확인 모달 제거됨 (즉시 삭제) */}
    </div>
    </ErrorBoundary>
  );
}
