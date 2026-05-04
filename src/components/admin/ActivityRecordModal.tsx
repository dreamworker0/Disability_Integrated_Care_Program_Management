import { useState, useMemo, useEffect } from 'react';
import { format, parseISO } from 'date-fns';
import { ko } from 'date-fns/locale';
import { X, Edit2, CheckCircle2, AlertCircle, Clock, Trash2, Edit3 } from 'lucide-react';
import { updateActivityPlan, addActivityPlan } from '../../lib/firestore/activityPlans';
import { getPrograms } from '../../lib/firestore/programs';
import type { ActivityPlan, TimeSlot } from '../../types/activityPlan';
import type { Beneficiary } from '../../types/beneficiary';
import type { User as AppUser } from '../../types/user';
import type { Program } from '../../types/program';
import toast from 'react-hot-toast';

const PROGRAM_CATEGORIES = ['내부', '외부', '결석', '송영', '귀가', '기타'];
const REQUIRED_SLOTS = ['오전송영', '오전', '점심', '오후1', '오후2', '오후송영'];

interface ActivityRecordModalProps {
  isOpen: boolean;
  onClose: () => void;
  selectedDate: string;
  selectedClient: string;
  clientGroup: string;
  plans: ActivityPlan[];
  setPlans: React.Dispatch<React.SetStateAction<ActivityPlan[]>>;
  beneficiaries: Beneficiary[];
  employees: AppUser[];
  organizationId: string;
  userId: string;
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
  isOpen, onClose, selectedDate, selectedClient, clientGroup, plans, setPlans, beneficiaries, employees, organizationId, userId
}: ActivityRecordModalProps) {
  const [programs, setPrograms] = useState<Program[]>([]);
  const [editingSlot, setEditingSlot] = useState<string | null>(null);

  const hiddenSlots = useMemo(() => {
    if (!isOpen) return [];
    return plans
      .filter(p => p.date === selectedDate && p.clientId === selectedClient && p.status === 'hidden' && p.timeSlot)
      .map(p => p.timeSlot as string);
  }, [isOpen, plans, selectedDate, selectedClient]);

  useEffect(() => {
    if (isOpen && organizationId) {
      getPrograms(organizationId).then(setPrograms).catch(console.error);
    }
  }, [isOpen, organizationId]);

  if (!isOpen) return null;

  const client = beneficiaries.find(b => b.id === selectedClient);
  const selectedClientName = client?.name || '';

  const getDayOfWeek = (dateStr: string) => {
    try {
      return format(parseISO(dateStr), 'E', { locale: ko });
    } catch {
      return '';
    }
  };

  const handleAddOrUpdate = async (record: ActivityPlan | undefined, groupPlan: ActivityPlan | undefined, timeSlot: string, field: string, value: string) => {
    try {
      if (record && record.id) {
        let newStatus = record.status;
        if (field === 'recordDetail' || field === 'program') {
          newStatus = value.trim() !== '' ? 'completed' : 'planned';
        }
        await updateActivityPlan(record.id, { [field]: value, status: newStatus });
        setPlans(prev => prev.map(p => p.id === record.id ? { ...p, [field]: value, status: newStatus } : p));
        toast.success('저장되었습니다.', { id: 'auto-save' });
      } else {
        if (!organizationId || !userId) return;
        if (!value || value.trim() === '') return;
        
        const newStatus = (field === 'recordDetail' || field === 'program') && value.trim() !== '' ? 'completed' : 'planned';
        
        const defTime = DEFAULT_TIMES[timeSlot] || { start: '09:00', end: '10:00' };

        const newPlanData: Omit<ActivityPlan, 'id' | 'orgId' | 'createdAt' | 'updatedAt' | 'createdBy'> = {
          date: selectedDate,
          clientId: selectedClient,
          clientName: selectedClientName,
          group: clientGroup,
          timeSlot: timeSlot as TimeSlot,
          program: groupPlan?.program || '',
          programId: groupPlan?.programId || '',
          startTime: groupPlan?.startTime || defTime.start,
          endTime: groupPlan?.endTime || defTime.end,
          status: newStatus as 'planned' | 'completed' | 'hidden',
          [field]: value
        };

        const docId = await addActivityPlan(organizationId, userId, newPlanData);
        const newPlan = {
          id: docId,
          ...newPlanData
        } as ActivityPlan;
        setPlans(prev => [...prev, newPlan]);
        toast.success('새 항목으로 저장되었습니다.', { id: 'auto-save' });
      }
    } catch (err) {
      console.error(err);
      toast.error('저장에 실패했습니다.');
    }
  };

  const handleSubstituteStaffChange = async (record: ActivityPlan | undefined, staffId: string, staffName: string) => {
    try {
      if (record && record.id) {
        await updateActivityPlan(record.id, { substituteStaffUid: staffId, substituteStaffName: staffName });
        setPlans(prev => prev.map(p => p.id === record?.id ? { ...p, substituteStaffUid: staffId, substituteStaffName: staffName } : p));
        toast.success('대체인력이 설정되었습니다.', { id: 'auto-save-staff' });
      } else {
        if (!organizationId || !userId) return;
        const newPlanData: Omit<ActivityPlan, 'id' | 'orgId' | 'createdAt' | 'updatedAt' | 'createdBy'> = {
          date: selectedDate,
          clientId: selectedClient,
          clientName: selectedClientName,
          group: clientGroup,
          timeSlot: '기타' as TimeSlot,
          program: '',
          startTime: '09:00',
          endTime: '18:00',
          status: 'hidden',
          substituteStaffUid: staffId,
          substituteStaffName: staffName
        };
        const docId = await addActivityPlan(organizationId, userId, newPlanData);
        setPlans(prev => [...prev, { id: docId, ...newPlanData } as ActivityPlan]);
        toast.success('대체인력이 설정되었습니다.', { id: 'auto-save-staff' });
      }
    } catch (err) {
      console.error(err);
      toast.error('대체인력 설정에 실패했습니다.');
    }
  };



  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm animate-fade-in">
      <div className="bg-white dark:bg-surface-900 rounded-2xl shadow-xl w-full max-w-4xl overflow-hidden flex flex-col max-h-[90vh]">
        <div className="px-6 py-4 bg-primary-600 flex items-center justify-between shrink-0">
          <h2 className="text-lg font-bold text-white flex items-center gap-2">
            <Edit2 className="w-5 h-5" />
            <span className="text-white font-extrabold bg-primary-700 px-2 py-0.5 rounded">{selectedClientName}</span>
            <span>님의 {selectedDate}({getDayOfWeek(selectedDate)}) 활동기록</span>
          </h2>
          <button onClick={onClose} className="text-white/80 hover:text-white transition-colors">
            <X className="w-5 h-5" />
          </button>
        </div>
        
        <div className="flex-1 p-6 overflow-y-auto space-y-4 bg-surface-50 dark:bg-surface-800/30">
          {(() => {
            const visibleSlots = REQUIRED_SLOTS.filter(s => !hiddenSlots.includes(s));
            const currentLastSlot = visibleSlots[visibleSlots.length - 1];

            const handleSlotDelete = async (slot: string, record: ActivityPlan | undefined) => {
              if (record?.id) {
                if (!window.confirm(`${slot} 기록을 삭제하고 항목을 제거하시겠습니까?`)) return;
                try {
                  // 기존 record를 hidden status로 업데이트하여 삭제 상태를 저장
                  await updateActivityPlan(record.id, { status: 'hidden', program: '', recordDetail: '' });
                  setPlans(prev => prev.map(p => p.id === record.id ? { ...p, status: 'hidden' } : p));
                  toast.success('항목이 제거되었습니다.');
                } catch (err) {
                  console.error(err);
                  toast.error('삭제에 실패했습니다.');
                }
              } else {
                if (!organizationId || !userId) return;
                try {
                  // record가 없으면 hidden 상태의 새 문서 생성
                  const defTime = DEFAULT_TIMES[slot] || { start: '09:00', end: '10:00' };
                  const hiddenPlanData: Omit<ActivityPlan, 'id' | 'orgId' | 'createdAt' | 'updatedAt' | 'createdBy'> = {
                    date: selectedDate,
                    clientId: selectedClient,
                    clientName: selectedClientName,
                    group: clientGroup,
                    timeSlot: slot as TimeSlot,
                    program: '',
                    startTime: defTime.start,
                    endTime: defTime.end,
                    status: 'hidden',
                  };
                  const docId = await addActivityPlan(organizationId, userId, hiddenPlanData);
                  setPlans(prev => [...prev, { id: docId, ...hiddenPlanData } as ActivityPlan]);
                } catch (err) {
                  console.error(err);
                  toast.error('저장에 실패했습니다.');
                }
              }
            };

            return REQUIRED_SLOTS.map(slot => {
            if (hiddenSlots.includes(slot)) return null;

            const record = plans.find(p => p.date === selectedDate && p.timeSlot === slot && p.clientId === selectedClient);
            const groupPlan = plans.find(p => p.date === selectedDate && p.timeSlot === slot && p.group === clientGroup && !p.clientId);

            const isCompleted = record?.status === 'completed';
            
            const displayProgram = record?.program || record?.planTitle || groupPlan?.program || groupPlan?.planTitle;
            const defaultTime = DEFAULT_TIMES[slot] || { start: '09:00', end: '10:00' };
            const isValidTime = (t?: string) => t && t.trim().length > 2 && t.includes(':');
            const displayStartTime = isValidTime(record?.startTime) ? record?.startTime : (isValidTime(groupPlan?.startTime) ? groupPlan?.startTime : defaultTime.start);
            const displayEndTime = isValidTime(record?.endTime) ? record?.endTime : (isValidTime(groupPlan?.endTime) ? groupPlan?.endTime : defaultTime.end);
            const isCurrentLast = slot === currentLastSlot;

            return (
              <div key={slot} className="card bg-white dark:bg-surface-900 shadow-sm border border-surface-200 dark:border-surface-700 rounded-xl overflow-hidden mb-5">
                {/* Header: 시간대 이름 + 뱃지 + 삭제버튼 */}
                <div className="bg-surface-50 dark:bg-surface-800 border-b border-surface-200 dark:border-surface-700 px-4 py-3 flex flex-col md:flex-row md:items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-3">
                    <div className="inline-flex items-center gap-1.5 font-bold uppercase tracking-wider text-primary-700 dark:text-primary-400 bg-primary-100 dark:bg-primary-900/30 px-2.5 py-1 rounded-md">
                      <Clock className="w-4 h-4" />
                      {slot}
                    </div>
                    <div className="flex items-center gap-1.5">
                      <input 
                        type="time" 
                        className="input text-sm py-1 px-2 min-w-[130px] w-auto bg-white dark:bg-surface-900 border-surface-200 dark:border-surface-700 focus:ring-primary-500 focus:border-primary-500 shadow-sm" 
                        value={displayStartTime}
                        onChange={(e) => handleAddOrUpdate(record, groupPlan, slot, 'startTime', e.target.value)}
                      />
                      <span className="text-surface-400 font-medium">~</span>
                      <input 
                        type="time" 
                        className="input text-sm py-1 px-2 min-w-[130px] w-auto bg-white dark:bg-surface-900 border-surface-200 dark:border-surface-700 focus:ring-primary-500 focus:border-primary-500 shadow-sm" 
                        value={displayEndTime}
                        onChange={(e) => handleAddOrUpdate(record, groupPlan, slot, 'endTime', e.target.value)}
                      />
                    </div>
                  </div>
                  
                  <div className="flex items-center gap-3">
                    {isCompleted ? (
                      <span className="badge bg-emerald-100 text-emerald-700 flex items-center gap-1.5 px-2.5 py-1">
                        <CheckCircle2 className="w-3.5 h-3.5" /> 변경완료
                      </span>
                    ) : (
                      <span className="badge bg-amber-100 text-amber-700 flex items-center gap-1.5 px-2.5 py-1">
                        <AlertCircle className="w-3.5 h-3.5" /> 미변경
                      </span>
                    )}
                    <div className="flex items-center gap-1">
                      {isCurrentLast && (
                        <button 
                          onClick={() => handleSlotDelete(slot, record)}
                          className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold text-red-600 bg-red-50 hover:bg-red-100 dark:bg-red-900/20 dark:hover:bg-red-900/40 dark:text-red-400 rounded-lg transition-colors border border-red-100 dark:border-red-900/30"
                          title={`${slot} 항목 삭제`}
                        >
                          <Trash2 className="w-3.5 h-3.5" /> 삭제
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                {/* Body */}
                <div className="p-4 md:p-5">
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
                            handleAddOrUpdate(record, groupPlan, slot, 'program', e.target.value);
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
          
          {/* 일일 종합 특이사항 (결석/조퇴 등) 섹션 */}
          <div className="card bg-amber-50 dark:bg-amber-900/10 shadow-sm border border-amber-200 dark:border-amber-800/30 rounded-xl overflow-hidden mt-8 mb-4">
            <div className="bg-amber-100/50 dark:bg-amber-900/20 border-b border-amber-200 dark:border-amber-800/30 px-4 py-3">
              <h3 className="font-bold text-amber-800 dark:text-amber-300 flex items-center gap-2">
                <Edit2 className="w-4 h-4" /> 일일 종합 특이사항 (결석/조퇴 사유 등)
              </h3>
              <p className="text-xs text-amber-600 dark:text-amber-400/80 mt-1">
                이날 하루의 전반적인 특이사항이나 결석 사유가 있다면 여기에 종합해서 적어주세요. (예: "(결) 14:00~18:00 컨디션 저하")
              </p>
            </div>
            <div className="p-4 md:p-5">
              {(() => {
                const dailyNoteRecord = plans.find(p => p.date === selectedDate && p.timeSlot === '기타' && p.clientId === selectedClient);
                return (
                  <textarea
                    className="input w-full resize-y min-h-[100px] text-sm leading-relaxed bg-white dark:bg-surface-900 border-amber-200 dark:border-amber-800/50 focus:border-amber-500 focus:ring-amber-500"
                    placeholder="종합 특이사항 또는 결석 사유를 입력하세요."
                    defaultValue={dailyNoteRecord?.note || ''}
                    onBlur={(e) => {
                      if (e.target.value !== (dailyNoteRecord?.note || '')) {
                        handleAddOrUpdate(dailyNoteRecord, undefined, '기타', 'note', e.target.value);
                      }
                    }}
                  />
                );
              })()}
            </div>
          </div>
          
          {/* 일일 대체인력 설정 섹션 */}
          <div className="card bg-surface-50 dark:bg-surface-800/50 shadow-sm border border-surface-200 dark:border-surface-700 rounded-xl overflow-hidden mb-4">
            <div className="bg-surface-100/50 dark:bg-surface-700/30 border-b border-surface-200 dark:border-surface-700 px-4 py-3">
              <h3 className="font-bold text-surface-800 dark:text-surface-200 flex items-center gap-2">
                <Edit2 className="w-4 h-4" /> 일일 대체인력 설정
              </h3>
              <p className="text-xs text-surface-500 dark:text-surface-400 mt-1">
                이날 담당 직원이 휴가 등으로 인해 변경된 경우 대체인력을 선택해주세요. 대체인력을 선택하면 월별 활동기록지의 서비스 제공자 이름이 변경됩니다.
              </p>
            </div>
            <div className="p-4 md:p-5">
              {(() => {
                const dailyNoteRecord = plans.find(p => p.date === selectedDate && p.timeSlot === '기타' && p.clientId === selectedClient);
                return (
                  <select
                    className="input w-full text-sm py-2 px-3 bg-white dark:bg-surface-900 border-surface-300 dark:border-surface-600 focus:border-primary-500"
                    value={dailyNoteRecord?.substituteStaffUid || ''}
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
        
        <div className="px-6 py-4 border-t border-surface-100 dark:border-surface-800 bg-white dark:bg-surface-900 flex justify-end gap-3 shrink-0">
          <button onClick={onClose} className="btn btn-outline text-surface-600 dark:text-surface-300">
            그냥 닫기
          </button>
          <button 
            onClick={() => {
              // 현재 포커스된 입력창이 있다면 포커스를 해제하여 onBlur 자동 저장을 확실하게 실행시킴
              if (document.activeElement instanceof HTMLElement) {
                document.activeElement.blur();
              }
              // 자동 저장이 완료될 수 있도록 아주 약간의 여유를 두고 닫음
              setTimeout(() => {
                onClose();
              }, 150);
            }} 
            className="btn bg-primary-600 hover:bg-primary-700 text-white font-bold py-2 px-6 rounded-lg shadow-sm transition-colors"
          >
            저장 및 닫기
          </button>
        </div>
      </div>
    </div>
  );
}
