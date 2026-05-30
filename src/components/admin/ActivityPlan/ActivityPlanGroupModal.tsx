import { format } from 'date-fns';
import { ko } from 'date-fns/locale';
import { Edit2 } from 'lucide-react';
import type { DailyPlanTemplate } from '../../../types/dailyPlanTemplate';
import { getSlotsForDate } from '../../../types/dailyPlanTemplate';
import type { ClassMatching } from '../../../types/classMatching';
import type { Beneficiary } from '../../../types/beneficiary';
import type { Program } from '../../../types/program';
import type { BeneficiaryMonthlyActivity } from '../../../types/beneficiaryMonthlyActivity';

interface ActivityPlanGroupModalProps {
  isOpen: boolean;
  onClose: () => void;
  selectedGroupModal: { date: Date, group: string } | null;
  isGroupEditing: boolean;
  setIsGroupEditing: (editing: boolean) => void;
  groupFormData: Record<string, Record<string, string>>;
  setGroupFormData: React.Dispatch<React.SetStateAction<Record<string, Record<string, string>>>>;
  classMatchings: ClassMatching[];
  beneficiaries: Beneficiary[];
  dailyPlanTemplatesData: DailyPlanTemplate[];
  handleGroupSubmit: (e: React.FormEvent) => Promise<void>;
  handleGroupClear: () => Promise<void>;
  programObjects: Program[];
  beneficiaryActivities: BeneficiaryMonthlyActivity[];
}

export default function ActivityPlanGroupModal({
  isOpen,
  onClose,
  selectedGroupModal,
  isGroupEditing,
  setIsGroupEditing,
  groupFormData,
  setGroupFormData,
  classMatchings,
  beneficiaries,
  dailyPlanTemplatesData,
  handleGroupSubmit,
  handleGroupClear,
  programObjects,
  beneficiaryActivities
}: ActivityPlanGroupModalProps) {
  if (!isOpen || !selectedGroupModal) return null;

  const grp = selectedGroupModal.group;
  const groupMembers = classMatchings.filter(m => m.group === grp);
  const usedTemplates = dailyPlanTemplatesData.filter(t =>
    groupMembers.some(m => beneficiaryActivities.find(a => a.beneficiaryId === m.beneficiaryId)?.dailyPlanTemplateId === t.id)
  );
  const hasTmpl = usedTemplates.length > 0;

  return (
    <div className="glass-card p-6 border-t-4 border-t-primary-500 animate-fade-in shadow-glass-lg">
      <div className="flex justify-between items-start mb-6">
        <h3 className="text-lg font-bold text-surface-900 dark:text-surface-100 flex items-center gap-2">
          <Edit2 className="w-5 h-5 text-primary-500" />
          {format(selectedGroupModal.date, 'M월 d일 (E)', { locale: ko })} - {selectedGroupModal.group}반
        </h3>
        <button onClick={onClose} className="text-surface-400 hover:text-surface-600 bg-surface-50 hover:bg-surface-100 dark:bg-surface-800 dark:hover:bg-surface-700 p-1.5 rounded-lg">
          <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" d="M6 18 18 6M6 6l12 12" />
          </svg>
        </button>
      </div>
      
      {!isGroupEditing ? (
        /* ── 보기 모드 ── */
        <div className="space-y-4">
          {!hasTmpl ? (
            <div className="text-center py-6 text-surface-500">
              <p>이용자에게 계획틀이 지정되지 않았습니다.</p>
              <p className="text-sm mt-1">이용자 관리에서 계획틀을 지정해주세요.</p>
            </div>
          ) : (
            usedTemplates.map(tmpl => {
              const members = groupMembers
                .map(m => beneficiaries.find(b => b.id === m.beneficiaryId))
                .filter(b => beneficiaryActivities.find(a => a.beneficiaryId === b?.id)?.dailyPlanTemplateId === tmpl.id);
              return (
                <div key={tmpl.id} className="rounded-xl border border-surface-200 dark:border-surface-700 overflow-hidden">
                  <div className="px-3 py-2 bg-primary-50 dark:bg-primary-900/20 flex items-center gap-2">
                    <span className="text-xs font-bold text-primary-700 dark:text-primary-300">{tmpl.label}</span>
                    <span className="text-xs text-surface-400">({members.map(b => b?.name).join(', ')})</span>
                  </div>
                  <div className="divide-y divide-surface-100 dark:divide-surface-700">
                    {getSlotsForDate(tmpl, selectedGroupModal.date).map(slot => (
                      <div key={slot.id} className="flex items-center gap-3 px-3 py-2">
                        <div className="w-20 text-xs font-semibold text-surface-600 dark:text-surface-400 shrink-0">
                          <div>{slot.name}</div>
                          <div className="text-[10px] font-normal text-surface-400">{slot.startTime}~{slot.endTime}</div>
                        </div>
                        <div className="flex-1 text-sm font-semibold text-surface-900 dark:text-surface-100">
                          {groupFormData[tmpl.id]?.[slot.name] ? (() => {
                            const progName = groupFormData[tmpl.id][slot.name];
                            const progObj = programObjects.find(p => p.subCategory === progName);
                            return (
                              <div className="flex items-center">
                                {progObj && <span className="text-surface-400 font-normal mr-1.5 text-xs">[{progObj.mainCategory}]</span>}
                                <span>{progName}</span>
                              </div>
                            );
                          })() : <span className="text-surface-400 italic font-normal text-xs">미입력</span>}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              );
            })
          )}
          <div className="pt-4 border-t border-surface-200 dark:border-surface-700 flex justify-between items-center gap-3">
            <button type="button" onClick={handleGroupClear} className="btn btn-outline border-red-200 text-red-600 hover:bg-red-50 dark:border-red-900 dark:text-red-400 dark:hover:bg-red-900/20">일정 초기화</button>
            <div className="flex gap-2">
              <button type="button" onClick={onClose} className="btn btn-outline">닫기</button>
              <button type="button" onClick={() => setIsGroupEditing(true)} className="btn btn-primary">수정</button>
            </div>
          </div>
        </div>
      ) : (
        /* ── 수정 모드 ── */
        <>
          <form id="group-plan-form" onSubmit={handleGroupSubmit} className="space-y-4">
            <datalist id="program-suggestions">
              {programObjects.map(p => (
                <option key={p.id} value={p.subCategory} />
              ))}
            </datalist>
            <div className="p-3 bg-blue-50 dark:bg-blue-900/20 text-blue-800 dark:text-blue-300 text-sm rounded-lg flex gap-2">
              <span className="shrink-0 mt-0.5">💡</span>
              <span>계획틀별 슬롯에 프로그램을 입력하세요. 같은 계획틀 이용자들은 동일한 프로그램이 적용됩니다.</span>
            </div>
            {!hasTmpl ? (
              <div className="text-center py-6 text-surface-500">
                <p>이용자에게 계획틀이 지정되지 않았습니다.</p>
              </div>
            ) : (
              usedTemplates.map(tmpl => {
                const members = groupMembers
                  .map(m => beneficiaries.find(b => b.id === m.beneficiaryId))
                  .filter(b => beneficiaryActivities.find(a => a.beneficiaryId === b?.id)?.dailyPlanTemplateId === tmpl.id);
                return (
                  <div key={tmpl.id} className="rounded-xl border border-surface-200 dark:border-surface-700 overflow-hidden">
                    <div className="px-3 py-2 bg-primary-50 dark:bg-primary-900/20 flex items-center gap-2">
                      <span className="text-xs font-bold text-primary-700 dark:text-primary-300">{tmpl.label}</span>
                      <span className="text-xs text-surface-400">({members.map(b => b?.name).join(', ')})</span>
                    </div>
                    <div className="divide-y divide-surface-100 dark:divide-surface-700">
                      {getSlotsForDate(tmpl, selectedGroupModal.date).map(slot => (
                        <div key={slot.id} className="flex items-center gap-2 px-3 py-2">
                          <div className="w-20 text-xs font-semibold text-surface-600 dark:text-surface-400 shrink-0">
                            <div>{slot.name}</div>
                            <div className="text-[10px] font-normal text-surface-400">{slot.startTime}~{slot.endTime}</div>
                          </div>
                          <div className="flex-1 flex items-center gap-2">
                            {(() => {
                              const progName = groupFormData[tmpl.id]?.[slot.name];
                              const progObj = progName ? programObjects.find(p => p.subCategory === progName) : null;
                              return (
                                <span className="text-surface-400 font-normal text-xs shrink-0 w-12 text-center">
                                  {progObj ? `[${progObj.mainCategory}]` : ''}
                                </span>
                              );
                            })()}
                            <div className="relative flex-1 flex items-center">
                              <input
                                type="text"
                                placeholder="프로그램명"
                                className="input w-full py-1.5 text-sm pr-8"
                                value={groupFormData[tmpl.id]?.[slot.name] || ''}
                                onChange={e => setGroupFormData(prev => ({
                                  ...prev,
                                  [tmpl.id]: { ...(prev[tmpl.id] || {}), [slot.name]: e.target.value }
                                }))}
                                list="program-suggestions"
                              />
                              <select
                                className="absolute right-0 top-0 bottom-0 w-8 opacity-0 cursor-pointer"
                                onChange={e => {
                                  if (e.target.value) {
                                    setGroupFormData(prev => ({
                                      ...prev,
                                      [tmpl.id]: { ...(prev[tmpl.id] || {}), [slot.name]: e.target.value }
                                    }));
                                    e.target.value = '';
                                  }
                                }}
                                value=""
                              >
                                <option value="" disabled></option>
                                {programObjects.map(p => (
                                  <option key={p.id} value={p.subCategory}>{p.subCategory}</option>
                                ))}
                              </select>
                              <div className="absolute right-2 pointer-events-none text-surface-400">
                                <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
                                  <path strokeLinecap="round" strokeLinejoin="round" d="M19.5 8.25l-7.5 7.5-7.5-7.5" />
                                </svg>
                              </div>
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })
            )}
          </form>
          <div className="pt-4 border-t border-surface-200 dark:border-surface-700 flex justify-between items-center gap-3">
            <button type="button" onClick={handleGroupClear} className="btn btn-outline border-red-200 text-red-600 hover:bg-red-50 dark:border-red-900 dark:text-red-400 dark:hover:bg-red-900/20">일정 초기화</button>
            <div className="flex gap-2">
              <button type="button" onClick={() => setIsGroupEditing(false)} className="btn btn-outline">취소</button>
              <button type="submit" form="group-plan-form" className="btn btn-primary">전체 저장</button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
