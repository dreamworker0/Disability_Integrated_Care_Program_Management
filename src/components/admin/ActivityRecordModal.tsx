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

const PROGRAM_CATEGORIES = ['내부', '외부', '결석', '송영', '귀가', '기타'];
const REQUIRED_SLOTS = ['오전송영', '오전', '점심', '오후1', '오후2', '오후송영'];

// ──────────────────────────────────────────────
// PendingReviewBanner: 직원이 올린 pending_review 기록 내용 확인 배너
// ──────────────────────────────────────────────
interface PendingReviewBannerProps {
  pendingRecords: ActivityRecord[];
  employees: AppUser[];
  onToggleConfirm?: (recordId: string, currentStatus: string) => Promise<void>;
}

function PendingReviewBanner({ pendingRecords, employees, onToggleConfirm }: PendingReviewBannerProps) {
  const [expanded, setExpanded] = useState(true); // 기본적으로 열어두어 답답함 해소

  const getStaffName = (createdBy: string) => {
    const emp = employees.find(e => e.id === createdBy || e.uid === createdBy);
    return emp?.name || '직원';
  };

  return (
    <div className="w-full">
      {/* 배너 헤더 */}
      <div className="flex justify-between items-center w-full gap-2 mb-2">
        <h2 className="text-lg font-bold text-surface-900 dark:text-surface-100 flex items-center gap-2 whitespace-nowrap">
          <FileText className="w-5 h-5 text-primary-500 shrink-0" />
          <span>직원 기록</span>
          <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400 ml-1">
            미확인 {pendingRecords.filter(r => r.status === 'pending_review').length}건
          </span>
        </h2>
        <button
          onClick={() => setExpanded(prev => !prev)}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold text-primary-700 bg-primary-50 border border-primary-200 hover:bg-primary-100 hover:border-primary-300 dark:text-primary-300 dark:bg-primary-900/30 dark:border-primary-800/50 dark:hover:bg-primary-900/50 transition-all shadow-sm shrink-0"
        >
          {expanded ? '내용 숨기기' : '내용 보기'}
          <ChevronDown className={`w-3.5 h-3.5 transition-transform duration-200 ${expanded ? 'rotate-180' : ''}`} />
        </button>
      </div>

      {/* 상세 내용 (토글) */}
      {expanded && (
        <div className="mt-3 divide-y divide-surface-100 dark:divide-surface-800 animate-fade-in border-t border-surface-100 dark:border-surface-800">
          {pendingRecords.map((r, idx) => (
            <div key={r.id || idx} className="py-4 space-y-3">
              {/* 제출자 & 시간대 */}
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <span className="text-sm font-bold text-surface-800 dark:text-surface-200 flex items-center gap-1">
                  👤 {getStaffName(r.createdBy)}
                  {r.timeSlot && (
                    <span className="ml-1.5 px-2 py-0.5 bg-surface-100 dark:bg-surface-800 rounded text-surface-700 dark:text-surface-300 font-semibold text-xs">
                      {r.timeSlot}
                    </span>
                  )}
                </span>
                <div className="flex items-center gap-3">
                  <span className="text-xs text-surface-500 dark:text-surface-400">
                    {r.createdAt ? new Date(r.createdAt).toLocaleString('ko-KR', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }) : ''}
                  </span>
                  <label className="flex items-center gap-1.5 cursor-pointer text-sm font-semibold text-surface-600 hover:text-primary-600 transition-colors bg-surface-100 dark:bg-surface-800 px-2 py-1.5 rounded-md border border-surface-200 dark:border-surface-700">
                    <input 
                      type="checkbox" 
                      className="w-4 h-4 rounded border-surface-300 text-primary-500 focus:ring-primary-500/30"
                      checked={r.status === 'completed'}
                      onChange={() => r.id && onToggleConfirm?.(r.id, r.status || 'pending_review')}
                    />
                    확인
                  </label>
                </div>
              </div>

              {/* 등원 / 하원 시간 (신구형 필드 통합 표시) */}
              {(r.arrivalTime || r.departureTime || r.startTime || r.endTime) && (
                <div className="flex gap-6">
                  {(r.arrivalTime || r.startTime) && (
                    <div>
                      <span className="text-xs text-surface-500 dark:text-surface-400 font-semibold block mb-0.5">🚌 등원</span>
                      <span className="text-sm font-bold text-surface-900 dark:text-surface-100">{r.arrivalTime || r.startTime}</span>
                    </div>
                  )}
                  {(r.departureTime || r.endTime) && (
                    <div>
                      <span className="text-xs text-surface-500 dark:text-surface-400 font-semibold block mb-0.5">🏠 하원</span>
                      <span className="text-sm font-bold text-surface-900 dark:text-surface-100">{r.departureTime || r.endTime}</span>
                    </div>
                  )}
                </div>
              )}

              {/* 활동 내용 및 관찰 기록 (supportContent — 직원이 실제 입력하는 메인 텍스트) */}
              {r.supportContent && (
                <div>
                  <span className="text-xs text-surface-500 dark:text-surface-400 font-semibold block mb-1">📝 활동 내용 및 관찰 기록</span>
                  <p className="text-sm text-surface-800 dark:text-surface-200 whitespace-pre-wrap leading-relaxed bg-surface-50/50 dark:bg-surface-800/30 rounded-lg p-3">
                    {r.supportContent}
                  </p>
                </div>
              )}

              {/* activityContent (구형/추가 필드) */}
              {r.activityContent && (
                <div>
                  <span className="text-xs text-surface-500 dark:text-surface-400 font-semibold block mb-1">📋 활동 내용(추가)</span>
                  <p className="text-sm text-surface-800 dark:text-surface-200 whitespace-pre-wrap leading-relaxed bg-surface-50/50 dark:bg-surface-800/30 rounded-lg p-3">
                    {r.activityContent}
                  </p>
                </div>
              )}

              {/* 관찰 기록 */}
              {r.observationNote && (
                <div>
                  <span className="text-xs text-surface-500 dark:text-surface-400 font-semibold block mb-1">🔍 관찰 기록</span>
                  <p className="text-sm text-surface-800 dark:text-surface-200 whitespace-pre-wrap leading-relaxed bg-surface-50/50 dark:bg-surface-800/30 rounded-lg p-3">
                    {r.observationNote}
                  </p>
                </div>
              )}

              {/* 특이사항 메모 */}
              {r.activityNote && (
                <div>
                  <span className="text-xs text-surface-500 dark:text-surface-400 font-semibold block mb-1">💬 메모</span>
                  <p className="text-sm text-surface-800 dark:text-surface-200 whitespace-pre-wrap leading-relaxed bg-surface-50/50 dark:bg-surface-800/30 rounded-lg p-3">
                    {r.activityNote}
                  </p>
                </div>
              )}

              {/* 기록 내용이 전혀 없을 때 */}
              {!r.arrivalTime && !r.departureTime && !r.startTime && !r.endTime && !r.supportContent && !r.activityContent && !r.observationNote && !r.activityNote && (
                <p className="text-xs text-surface-400 dark:text-surface-500 italic">기록된 내용이 없습니다.</p>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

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
    <div className="glass-card p-4 sm:p-5 border-t-4 border-t-primary-500 animate-fade-in shadow-glass-lg flex flex-col max-h-[calc(100vh-8rem)]">
      <div className="flex flex-col gap-3 mb-4 shrink-0">
        {/* pending_review 기록 확인 배너 */}
        {(() => {
          const pendingRecords = records.filter(
            r => r.date === selectedDate && r.beneficiaryId === selectedClient && 
                 (r.status === 'pending_review' || (r.status === 'completed' && r.id && confirmedIds.has(r.id)))
          );
          if (pendingRecords.length === 0) return null;

          return (
            <>
              <PendingReviewBanner
                pendingRecords={pendingRecords}
                employees={employees}
                onToggleConfirm={handleToggleConfirm}
              />
              <div className="h-1.5 bg-surface-200 dark:bg-surface-700 w-full mt-2 mb-2 rounded-full" />
            </>
          );
        })()}

        {/* 상단 1열: 제목 및 액션 버튼 */}
        <div className="flex justify-between items-center w-full gap-2">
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
            <button onClick={onClose} className="text-surface-400 hover:text-surface-600 bg-surface-50 hover:bg-surface-100 dark:bg-surface-800 dark:hover:bg-surface-700 p-1.5 rounded-lg transition-colors shrink-0">
              <X className="w-5 h-5" />
            </button>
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
      
      <div className="flex-1 overflow-y-auto pr-1 space-y-4">
        {!isRecordEditing ? (

          <div className="space-y-2 animate-fade-in">
            {dynamicSlots.map(slot => {
              if (hiddenSlots.includes(slot)) return null;

              const record = records.find(r => r.date === selectedDate && r.timeSlot === slot && r.beneficiaryId === selectedClient);
              const plan = plans.find(p => p.date === selectedDate && p.timeSlot === slot && p.clientId === selectedClient);
              const groupPlan = plans.find(p => p.date === selectedDate && p.timeSlot === slot && p.group === clientGroup && !p.clientId);

              const isCompleted = record?.status === 'completed';
              
              const displayProgram = record?.programCategory || plan?.program || plan?.planTitle || groupPlan?.program || groupPlan?.planTitle;
              const defaultTime = getSlotDefaultTime(slot);
              const isValidTime = (t?: string) => t && t.trim().length > 2 && t.includes(':');
              const displayStartTime = isValidTime(record?.startTime) ? record?.startTime : (isValidTime(plan?.startTime) ? plan?.startTime : (isValidTime(groupPlan?.startTime) ? groupPlan?.startTime : defaultTime.start));
              const displayEndTime = isValidTime(record?.endTime) ? record?.endTime : (isValidTime(plan?.endTime) ? plan?.endTime : (isValidTime(groupPlan?.endTime) ? groupPlan?.endTime : defaultTime.end));

              return (
                <div key={slot} className="flex gap-4 items-center py-3 border-b border-surface-200 dark:border-surface-700/50 last:border-0">
                  <div className="w-28 shrink-0">
                    <div className="font-bold text-surface-900 dark:text-surface-100">{slot}</div>
                    <div className="text-xs text-surface-500 dark:text-surface-400 mt-0.5">
                      {displayStartTime} ~ {displayEndTime}
                    </div>
                  </div>
                  <div className="flex-1 min-w-0 flex items-center justify-between gap-2">
                    <div className={`text-base font-semibold ${displayProgram ? 'text-surface-900 dark:text-surface-100' : 'text-surface-400 font-normal italic'}`}>
                      {displayProgram || '진행된 프로그램이 없습니다.'}
                    </div>
                    {isCompleted ? (
                      <span className="badge bg-emerald-100 text-emerald-700 whitespace-nowrap text-xs px-2 py-0.5">
                        <CheckCircle2 className="w-3 h-3 mr-1 inline" /> 변경완료
                      </span>
                    ) : (
                      <span className="badge bg-amber-100 text-amber-700 whitespace-nowrap text-xs px-2 py-0.5">
                        <AlertCircle className="w-3 h-3 mr-1 inline" /> 미변경
                      </span>
                    )}
                  </div>
                </div>
              );
            })}

            {/* 특이사항 및 대체인력 (읽기 전용) */}
            {(() => {
              const dailyNoteRecord = records.find(r => r.date === selectedDate && r.timeSlot === '기타' && r.beneficiaryId === selectedClient);
              const dailyNotePlan = plans.find(p => p.date === selectedDate && p.timeSlot === '기타' && p.clientId === selectedClient);
              
              const savedNote = dailyNoteRecord?.activityNote || dailyNotePlan?.note || '';
              const isDefaultNote = savedNote.trim().endsWith("예) 병원방문") || savedNote.trim().endsWith("미이용");
              
              const times = hiddenSlots.map(slot => {
                const record = records.find(r => r.date === selectedDate && r.timeSlot === slot && r.beneficiaryId === selectedClient);
                const plan = plans.find(p => p.date === selectedDate && p.timeSlot === slot && p.clientId === selectedClient);
                const defaultTime = getSlotDefaultTime(slot);
                const startTime = (record?.startTime?.includes(':') ? (record.startTime as string) : (plan?.startTime?.includes(':') ? (plan.startTime as string) : defaultTime.start)) || defaultTime.start;
                const endTime = (record?.endTime?.includes(':') ? (record.endTime as string) : (plan?.endTime?.includes(':') ? (plan.endTime as string) : defaultTime.end)) || defaultTime.end;
                return { start: startTime as string, end: endTime as string };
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
              
              const displayNote = (!savedNote || isDefaultNote)
                ? (mergedTimes.length > 0 ? `${hiddenSlotTimesStr} 미이용` : '')
                : savedNote;

              const displaySubstituteName = dailyNoteRecord?.substituteStaffName || dailyNotePlan?.substituteStaffName;
              
              const hasNote = displayNote && displayNote.trim().length > 0;
              const hasSubstitute = !!displaySubstituteName;
              
              if (hasNote || hasSubstitute || dailyNoteRecord?.arrivalTime || dailyNoteRecord?.departureTime || dailyNoteRecord?.activityContent || dailyNoteRecord?.observationNote) {
                return (
                  <div className="mt-6 pt-4 border-t border-surface-200 dark:border-surface-700 space-y-5">
                    {/* 일일 전체 정보 표시 섹션 */}
                    <div className="bg-surface-50 dark:bg-surface-800/50 rounded-xl p-4 space-y-4">
                      
                      {/* 등원/하원 시간 */}
                      {(dailyNoteRecord?.arrivalTime || dailyNoteRecord?.departureTime) && (
                        <div className="flex gap-4">
                          <div className="flex-1">
                            <h4 className="text-xs font-bold text-surface-500 mb-1">등원 시간</h4>
                            <div className="text-sm font-medium text-surface-900 dark:text-surface-100">{dailyNoteRecord.arrivalTime || '-'}</div>
                          </div>
                          <div className="flex-1">
                            <h4 className="text-xs font-bold text-surface-500 mb-1">하원 시간</h4>
                            <div className="text-sm font-medium text-surface-900 dark:text-surface-100">{dailyNoteRecord.departureTime || '-'}</div>
                          </div>
                        </div>
                      )}

                      {/* 활동 내용 */}
                      {dailyNoteRecord?.activityContent && (
                        <div>
                          <h4 className="text-xs font-bold text-surface-500 mb-1">활동 내용</h4>
                          <div className="text-sm text-surface-900 dark:text-surface-100 whitespace-pre-wrap">{dailyNoteRecord.activityContent}</div>
                        </div>
                      )}

                      {/* 관찰 기록 */}
                      {dailyNoteRecord?.observationNote && (
                        <div>
                          <h4 className="text-xs font-bold text-surface-500 mb-1">관찰 기록</h4>
                          <div className="text-sm text-surface-900 dark:text-surface-100 whitespace-pre-wrap">{dailyNoteRecord.observationNote}</div>
                        </div>
                      )}
                    </div>

                    {hasNote && (
                      <div>
                        <h4 className="text-sm font-bold text-amber-800 dark:text-amber-400 mb-2 flex items-center gap-1.5">
                          <FileText className="w-4 h-4" /> 일일 종합 특이사항
                        </h4>
                        <div className="bg-amber-50 dark:bg-amber-900/10 border border-amber-200/50 dark:border-amber-800/30 p-3 rounded-xl text-sm text-amber-900 dark:text-amber-200 whitespace-pre-wrap leading-relaxed">
                          {displayNote}
                        </div>
                      </div>
                    )}
                    {hasSubstitute && (
                      <div>
                        <h4 className="text-sm font-bold text-surface-900 dark:text-surface-100 mb-2 flex items-center gap-1.5">
                          <UserPlus className="w-4 h-4 text-surface-400" /> 일일 대체인력
                        </h4>
                        <div className="bg-surface-50 dark:bg-surface-800 p-3 rounded-xl text-sm text-surface-900 dark:text-surface-100">
                          {displaySubstituteName}
                        </div>
                      </div>
                    )}
                  </div>
                );
              }
              return null;
            })()}
          </div>
        ) : (
          <div className="space-y-4 animate-fade-in">
          {(() => {

            return dynamicSlots.map(slot => {
            if (hiddenSlots.includes(slot)) return null;

            const record = records.find(r => r.date === selectedDate && r.timeSlot === slot && r.beneficiaryId === selectedClient);
            const plan = plans.find(p => p.date === selectedDate && p.timeSlot === slot && p.clientId === selectedClient);
            const groupPlan = plans.find(p => p.date === selectedDate && p.timeSlot === slot && p.group === clientGroup && !p.clientId);

            const isCompleted = record?.status === 'completed';
            
            const displayProgram = record?.programCategory || plan?.program || plan?.planTitle || groupPlan?.program || groupPlan?.planTitle;
            const defaultTime = getSlotDefaultTime(slot);
            const isValidTime = (t?: string) => t && t.trim().length > 2 && t.includes(':');
            const displayStartTime = isValidTime(record?.startTime) ? record?.startTime : (isValidTime(plan?.startTime) ? plan?.startTime : (isValidTime(groupPlan?.startTime) ? groupPlan?.startTime : defaultTime.start));
            const displayEndTime = isValidTime(record?.endTime) ? record?.endTime : (isValidTime(plan?.endTime) ? plan?.endTime : (isValidTime(groupPlan?.endTime) ? groupPlan?.endTime : defaultTime.end));

            return (
              <div key={slot} className="card bg-white dark:bg-surface-900 shadow-sm border border-surface-200 dark:border-surface-700 rounded-xl overflow-hidden mb-3">
                {/* Header: 시간대 이름 + 뱃지 + 삭제버튼 */}
                <div className="bg-surface-50 dark:bg-surface-800 border-b border-surface-200 dark:border-surface-700 px-3 py-2.5 flex flex-col gap-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="inline-flex items-center gap-1.5 font-bold uppercase tracking-wider text-primary-700 dark:text-primary-400 bg-primary-100 dark:bg-primary-900/30 px-2.5 py-1 rounded-md shrink-0">
                      <Clock className="w-4 h-4" />
                      {slot}
                    </div>
                    
                    <div className="flex items-center gap-2 shrink-0">
                      {isCompleted ? (
                        <span className="badge bg-emerald-100 text-emerald-700 flex items-center gap-1.5 px-2 py-1 whitespace-nowrap">
                          <CheckCircle2 className="w-3.5 h-3.5" /> 변경완료
                        </span>
                      ) : (
                        <span className="badge bg-amber-100 text-amber-700 flex items-center gap-1.5 px-2 py-1 whitespace-nowrap">
                          <AlertCircle className="w-3.5 h-3.5" /> 미변경
                        </span>
                      )}
                      <button 
                        type="button"
                        onClick={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          handleSlotDelete(slot, record);
                        }}
                        className="flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-red-600 bg-red-50 hover:bg-red-100 dark:bg-red-900/20 dark:hover:bg-red-900/40 dark:text-red-400 rounded-md transition-colors border border-red-100 dark:border-red-900/30 whitespace-nowrap"
                        title={`${slot} 항목 삭제`}
                      >
                        <Trash2 className="w-3.5 h-3.5" /> 삭제
                      </button>
                    </div>
                  </div>
                  
                  <div className="flex items-center gap-1.5 w-full">
                    <input 
                      type="time" 
                      className="input text-sm py-1 px-2 w-full max-w-[130px] bg-white dark:bg-surface-900 border-surface-200 dark:border-surface-700 focus:ring-primary-500 focus:border-primary-500 shadow-sm" 
                      value={displayStartTime}
                      onChange={(e) => handleAddOrUpdate(record, plan || groupPlan, slot, 'startTime', e.target.value)}
                    />
                    <span className="text-surface-400 font-medium shrink-0">~</span>
                    <input 
                      type="time" 
                      className="input text-sm py-1 px-2 w-full max-w-[130px] bg-white dark:bg-surface-900 border-surface-200 dark:border-surface-700 focus:ring-primary-500 focus:border-primary-500 shadow-sm" 
                      value={displayEndTime}
                      onChange={(e) => handleAddOrUpdate(record, plan || groupPlan, slot, 'endTime', e.target.value)}
                    />
                  </div>
                </div>

                {/* Body */}
                <div className="p-3">
                  <div className="space-y-2">
                    <label className="text-xs font-bold text-surface-500 flex items-center gap-1">
                      진행 프로그램
                      {!isCompleted && <span className="w-1.5 h-1.5 rounded-full bg-amber-500"></span>}
                    </label>
                    {editingSlot === slot ? (
                      <div className="flex items-center gap-2 animate-fade-in">
                        <select
                          className="input w-full text-sm py-2 px-3 bg-white dark:bg-surface-900 border-primary-300 focus:border-primary-500"
                          value={displayProgram || ''}
                          onChange={(e) => {
                            handleAddOrUpdate(record, plan || groupPlan, slot, 'programCategory', e.target.value);
                            setEditingSlot(null);
                          }}
                          autoFocus
                        >
                          <option value="">프로그램을 선택하세요</option>
                          {programs.map(p => (
                            <option key={p.id} value={p.subCategory}>
                              {p.subCategory}
                            </option>
                          ))}
                        </select>
                        <button 
                          onClick={() => setEditingSlot(null)}
                          className="btn btn-outline text-xs px-3 py-2 whitespace-nowrap"
                        >
                          취소
                        </button>
                      </div>
                    ) : (
                      <div className="flex items-center justify-between bg-surface-50 dark:bg-surface-800/50 border border-surface-200 dark:border-surface-700 rounded-lg px-3 py-2 transition-colors hover:bg-surface-100 dark:hover:bg-surface-800">
                        <span className={`text-sm ${displayProgram ? 'text-surface-900 dark:text-surface-100 font-medium' : 'text-surface-400'}`}>
                          {displayProgram || '진행된 프로그램이 없습니다.'}
                        </span>
                        <button 
                          onClick={() => setEditingSlot(slot)}
                          className="flex items-center gap-1 text-xs font-medium text-primary-600 hover:text-primary-700 dark:text-primary-400 dark:hover:text-primary-300 px-2 py-1 rounded hover:bg-primary-50 dark:hover:bg-primary-900/20 transition-colors"
                        >
                          <Edit3 className="w-3.5 h-3.5" /> 수정
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            );
            });
          })()}

          {/* 삭제된 항목 복원 섹션 */}
          {(() => {
            const hiddenSlotNames = dynamicSlots.filter(s => hiddenSlots.includes(s));
            if (hiddenSlotNames.length === 0) return null;

            return (
              <div className="flex flex-wrap gap-2 mt-4 pt-4 border-t border-surface-200 dark:border-surface-700 border-dashed">
                <span className="text-sm text-surface-500 dark:text-surface-400 flex items-center mr-1">삭제된 항목 복원:</span>
                {hiddenSlotNames.map(slot => {
                  const handleSlotRestore = async () => {
                    const record = records.find(r => r.date === selectedDate && r.timeSlot === slot && r.beneficiaryId === selectedClient && r.status === 'hidden');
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
                  return (
                    <button
                      key={`restore-${slot}`}
                      onClick={handleSlotRestore}
                      className="btn btn-outline text-xs px-2.5 py-1.5 flex items-center gap-1 hover:bg-surface-100 dark:hover:bg-surface-800"
                      title={`${slot} 복원`}
                    >
                      <Plus className="w-3.5 h-3.5" /> {slot}
                    </button>
                  );
                })}
              </div>
            );
          })()}
          
          {/* 하루 전체 정보(등원/하원/활동내용/관찰기록) 입력 섹션 */}
          <div className="card bg-indigo-50 dark:bg-indigo-900/10 shadow-sm border border-indigo-200 dark:border-indigo-800/30 rounded-xl overflow-hidden mt-6 mb-3">
            <div className="bg-indigo-100/50 dark:bg-indigo-900/20 border-b border-indigo-200 dark:border-indigo-800/30 px-3 py-2.5">
              <h3 className="font-bold text-indigo-800 dark:text-indigo-300 flex items-center gap-2">
                <Edit2 className="w-4 h-4" /> 하루 전체 활동 정보
              </h3>
              <p className="text-xs text-indigo-600 dark:text-indigo-400/80 mt-1">
                등/하원 시간, 오늘의 전체적인 활동 내용 및 관찰 기록을 입력해주세요.
              </p>
            </div>
            <div className="p-3 space-y-4">
              {(() => {
                const dailyNoteRecord = records.find(r => r.date === selectedDate && r.timeSlot === '기타' && r.beneficiaryId === selectedClient);
                const dailyNotePlan = plans.find(p => p.date === selectedDate && p.timeSlot === '기타' && p.clientId === selectedClient);
                
                return (
                  <>
                    <div className="flex gap-3">
                      <div className="flex-1">
                        <label className="text-xs font-bold text-indigo-800 dark:text-indigo-300 mb-1 block">등원 시간</label>
                        <input
                          type="time"
                          className="input w-full text-sm py-1.5 px-2 bg-white dark:bg-surface-900 border-indigo-200 dark:border-indigo-800/50 focus:border-indigo-500"
                          value={dailyNoteRecord?.arrivalTime || ''}
                          onChange={(e) => handleAddOrUpdate(dailyNoteRecord, dailyNotePlan, '기타', 'arrivalTime', e.target.value)}
                        />
                      </div>
                      <div className="flex-1">
                        <label className="text-xs font-bold text-indigo-800 dark:text-indigo-300 mb-1 block">하원 시간</label>
                        <input
                          type="time"
                          className="input w-full text-sm py-1.5 px-2 bg-white dark:bg-surface-900 border-indigo-200 dark:border-indigo-800/50 focus:border-indigo-500"
                          value={dailyNoteRecord?.departureTime || ''}
                          onChange={(e) => handleAddOrUpdate(dailyNoteRecord, dailyNotePlan, '기타', 'departureTime', e.target.value)}
                        />
                      </div>
                    </div>
                    <div>
                      <label className="text-xs font-bold text-indigo-800 dark:text-indigo-300 mb-1 block">활동 내용</label>
                      <textarea
                        className="input w-full resize-y min-h-[60px] text-sm leading-relaxed bg-white dark:bg-surface-900 border-indigo-200 dark:border-indigo-800/50 focus:border-indigo-500"
                        placeholder="하루 동안 진행한 주요 활동 내용을 요약해주세요."
                        defaultValue={dailyNoteRecord?.activityContent || ''}
                        onBlur={(e) => {
                          if (e.target.value !== (dailyNoteRecord?.activityContent || '')) {
                            handleAddOrUpdate(dailyNoteRecord, dailyNotePlan, '기타', 'activityContent', e.target.value);
                          }
                        }}
                      />
                    </div>
                    <div>
                      <label className="text-xs font-bold text-indigo-800 dark:text-indigo-300 mb-1 block">관찰 기록</label>
                      <textarea
                        className="input w-full resize-y min-h-[60px] text-sm leading-relaxed bg-white dark:bg-surface-900 border-indigo-200 dark:border-indigo-800/50 focus:border-indigo-500"
                        placeholder="이용자의 컨디션, 행동 변화 등 관찰 내용을 기록해주세요."
                        defaultValue={dailyNoteRecord?.observationNote || ''}
                        onBlur={(e) => {
                          if (e.target.value !== (dailyNoteRecord?.observationNote || '')) {
                            handleAddOrUpdate(dailyNoteRecord, dailyNotePlan, '기타', 'observationNote', e.target.value);
                          }
                        }}
                      />
                    </div>
                  </>
                );
              })()}
            </div>
          </div>

          {/* 일일 종합 특이사항 (결석/조퇴 등) 섹션 */}
          <div className="card bg-amber-50 dark:bg-amber-900/10 shadow-sm border border-amber-200 dark:border-amber-800/30 rounded-xl overflow-hidden mt-6 mb-3">
            <div className="bg-amber-100/50 dark:bg-amber-900/20 border-b border-amber-200 dark:border-amber-800/30 px-3 py-2.5">
              <h3 className="font-bold text-amber-800 dark:text-amber-300 flex items-center gap-2">
                <Edit2 className="w-4 h-4" /> 일일 종합 특이사항 (결석/조퇴 사유 등)
              </h3>
              <p className="text-xs text-amber-600 dark:text-amber-400/80 mt-1">
                이날 하루의 전반적인 특이사항이나 결석 사유가 있다면 여기에 종합해서 적어주세요. (예: "(결) 14:00~18:00 컨디션 저하")
              </p>
            </div>
            <div className="p-3">
              {(() => {
                const dailyNoteRecord = records.find(r => r.date === selectedDate && r.timeSlot === '기타' && r.beneficiaryId === selectedClient);
                const dailyNotePlan = plans.find(p => p.date === selectedDate && p.timeSlot === '기타' && p.clientId === selectedClient);
                
                const times: {start: string, end: string}[] = [];
                
                dynamicSlots.forEach(slot => {
                  if (slot === '기타') return;
                  
                  const isHidden = hiddenSlots.includes(slot);
                  const record = records.find(r => r.date === selectedDate && r.timeSlot === slot && r.beneficiaryId === selectedClient);
                  const plan = plans.find(p => p.date === selectedDate && p.timeSlot === slot && p.clientId === selectedClient);
                  const defaultTime = getSlotDefaultTime(slot);
                  
                  const planStart = (plan?.startTime?.includes(':') ? plan.startTime as string : defaultTime.start);
                  const planEnd = (plan?.endTime?.includes(':') ? plan.endTime as string : defaultTime.end);
                  
                  if (isHidden) {
                    // 완전히 삭제(hidden)된 경우 해당 슬롯의 전체 시간이 미이용
                    times.push({ start: planStart, end: planEnd });
                  } else {
                    // 활성화된 슬롯이지만 시간이 단축된 경우 (앞뒤 빈 시간)
                    const recordStart = (record?.startTime?.includes(':') ? record.startTime as string : planStart);
                    const recordEnd = (record?.endTime?.includes(':') ? record.endTime as string : planEnd);
                    
                    if (recordStart > planStart) {
                       times.push({ start: planStart, end: recordStart });
                    }
                    if (recordEnd < planEnd) {
                       times.push({ start: recordEnd, end: planEnd });
                    }
                  }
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
                const placeholderText = "종합 특이사항 또는 결석 사유를 입력하세요.";
                
                const savedNote = dailyNoteRecord?.activityNote || dailyNotePlan?.note || '';
                const isDefaultNote = savedNote.trim().endsWith("예) 병원방문") || savedNote.trim().endsWith("미이용");
                
                const initialNote = (!savedNote || isDefaultNote)
                  ? (mergedTimes.length > 0 ? `${hiddenSlotTimesStr} 미이용` : '')
                  : savedNote;

                return (
                  <textarea
                    key={`note-${hiddenSlotTimesStr}-${isDefaultNote ? 'default' : 'custom'}`}
                    className="input w-full resize-y min-h-[100px] text-sm leading-relaxed bg-white dark:bg-surface-900 border-amber-200 dark:border-amber-800/50 focus:border-amber-500 focus:ring-amber-500"
                    placeholder={placeholderText}
                    defaultValue={initialNote}
                    onBlur={(e) => {
                      if (e.target.value !== (dailyNoteRecord?.activityNote || '')) {
                        handleAddOrUpdate(dailyNoteRecord, dailyNotePlan, '기타', 'activityNote', e.target.value);
                      }
                    }}
                  />
                );
              })()}
            </div>
          </div>
          
          {/* 일일 대체인력 설정 섹션 */}
          <div className="card bg-surface-50 dark:bg-surface-800/50 shadow-sm border border-surface-200 dark:border-surface-700 rounded-xl overflow-hidden mb-3">
            <div className="bg-surface-100/50 dark:bg-surface-700/30 border-b border-surface-200 dark:border-surface-700 px-3 py-2.5">
              <h3 className="font-bold text-surface-800 dark:text-surface-200 flex items-center gap-2">
                <Edit2 className="w-4 h-4" /> 일일 대체인력 설정
              </h3>
              <p className="text-xs text-surface-500 dark:text-surface-400 mt-1">
                이날 담당 직원이 휴가 등으로 인해 변경된 경우 대체인력을 선택해주세요. 대체인력을 선택하면 월별 활동기록지의 서비스 제공자 이름이 변경됩니다.
              </p>
            </div>
            <div className="p-3">
              {(() => {
                const dailyNoteRecord = records.find(r => r.date === selectedDate && r.timeSlot === '기타' && r.beneficiaryId === selectedClient);
                const dailyNotePlan = plans.find(p => p.date === selectedDate && p.timeSlot === '기타' && p.clientId === selectedClient);
                return (
                  <select
                    className="input w-full text-sm py-2 px-3 bg-white dark:bg-surface-900 border-surface-300 dark:border-surface-600 focus:border-primary-500"
                    value={dailyNoteRecord?.substituteStaffId || dailyNotePlan?.substituteStaffUid || ''}
                    onChange={(e) => {
                      const staffId = e.target.value;
                      if (!staffId) {
                        handleSubstituteStaffChange(dailyNoteRecord, '', '');
                        return;
                      }
                      const staff = employees.find(emp => emp.id === staffId);
                      if (staff) {
                        handleSubstituteStaffChange(dailyNoteRecord, staff.id, staff.name);
                      }
                    }}
                  >
                    <option value="">대체인력을 선택하지 않음 (기존 담당자 유지)</option>
                    {employees.map(emp => (
                      <option key={emp.id} value={emp.id}>
                        {emp.name}
                      </option>
                    ))}
                  </select>
                );
              })()}
            </div>
          </div>
            </div>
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
  );
}
