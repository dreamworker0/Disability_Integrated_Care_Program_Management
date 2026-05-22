/**
 * DailyPlanTemplateManager — 하루 계획틀 관리 페이지
 */
import { useState, useEffect, useCallback } from 'react';
import { Clock, Plus, Pencil, Trash2, Users } from 'lucide-react';
import toast from 'react-hot-toast';
import { useAuth } from '../../hooks/useAuth';
import {
  getDailyPlanTemplates,
  addDailyPlanTemplate,
  updateDailyPlanTemplate,
  deleteDailyPlanTemplate,
  getBeneficiaries,
  getOrganization,
} from '../../lib/firestore';
import { getBeneficiaryMonthlyActivitiesByMonth } from '../../lib/firestore/beneficiaryMonthlyActivities';
import { format } from 'date-fns';
import type { DailyPlanTemplate, DailyPlanTemplateSlot, SlotsByWeekday, Weekday } from '../../types/dailyPlanTemplate';
import { WEEKDAY_LABELS, WEEKDAY_ORDER, hasWeekdayOverrides } from '../../types/dailyPlanTemplate';
import DailyPlanTemplateModal, {
  type DailyPlanTemplateItem,
  type SlotsByWeekdayItems,
  type DailyPlanTemplateSaveData,
} from './DailyPlanTemplateModal';

// DailyPlanTemplateSlot ↔ DailyPlanTemplateItem 변환 (모달 재사용)
function toModalItems(slots: DailyPlanTemplateSlot[]): DailyPlanTemplateItem[] {
  return slots.map(s => ({ id: s.id, name: s.name, startTime: s.startTime, endTime: s.endTime }));
}
function fromModalItems(items: DailyPlanTemplateItem[]): DailyPlanTemplateSlot[] {
  return items.map(i => ({ id: i.id, name: i.name, startTime: i.startTime, endTime: i.endTime }));
}
function toModalWeekdayItems(map: SlotsByWeekday | undefined): SlotsByWeekdayItems | undefined {
  if (!map) return undefined;
  const out: SlotsByWeekdayItems = {};
  for (const w of WEEKDAY_ORDER) {
    const arr = map[w];
    if (arr && arr.length > 0) out[w] = toModalItems(arr);
  }
  return Object.keys(out).length > 0 ? out : undefined;
}
function fromModalWeekdayItems(map: SlotsByWeekdayItems | undefined): SlotsByWeekday | undefined {
  if (!map) return undefined;
  const out: SlotsByWeekday = {};
  for (const w of WEEKDAY_ORDER) {
    const arr = map[w];
    if (arr && arr.length > 0) out[w] = fromModalItems(arr);
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

export default function DailyPlanTemplateManager() {
  const { userData } = useAuth();
  const orgId = userData?.organizationId ?? '';

  const [templates, setTemplates] = useState<DailyPlanTemplate[]>([]);
  const [loading, setLoading] = useState(true);
  // 기관 기존 dailyPlanTemplate 슬롯 (마이그레이션 소스)
  const [legacySlots, setLegacySlots] = useState<DailyPlanTemplateSlot[]>([]);
  // 이용자별 사용 현황: templateId → 이용자 이름 목록
  const [usageMap, setUsageMap] = useState<Record<string, string[]>>({});

  // 모달 상태
  const [modalOpen, setModalOpen] = useState(false);
  const [editingTemplate, setEditingTemplate] = useState<DailyPlanTemplate | null>(null);
  // 새 계획틀 이름 입력
  const [newLabel, setNewLabel] = useState('');
  const [showLabelInput, setShowLabelInput] = useState(false);

  const load = useCallback(async () => {
    if (!orgId) return;
    setLoading(true);
    try {
      const currentMonth = format(new Date(), 'yyyy-MM');
      const [tmplList, benList, org, monthlyActs] = await Promise.all([
        getDailyPlanTemplates(orgId),
        getBeneficiaries(orgId),
        getOrganization(orgId),
        getBeneficiaryMonthlyActivitiesByMonth(orgId, currentMonth)
      ]);
      setTemplates(tmplList);
      // 기존 organization.dailyPlanTemplate 슬롯 저장
      const legacy = (org?.dailyPlanTemplate ?? []).map(s => ({
        id: s.id,
        name: s.name,
        startTime: s.startTime,
        endTime: s.endTime,
      }));
      setLegacySlots(legacy);
      // 이용자별 사용 현황 집계
      const map: Record<string, string[]> = {};
      benList.forEach(b => {
        const act = monthlyActs.find(m => m.beneficiaryId === b.id);
        if (act?.dailyPlanTemplateId) {
          if (!map[act.dailyPlanTemplateId]) map[act.dailyPlanTemplateId] = [];
          map[act.dailyPlanTemplateId].push(b.name);
        }
      });
      setUsageMap(map);
    } catch {
      toast.error('계획틀 목록을 불러오지 못했습니다.');
    } finally {
      setLoading(false);
    }
  }, [orgId]);

  useEffect(() => { load(); }, [load]);

  // 기존 기관 설정(dailyPlanTemplate)을 새 계획틀로 가져오기
  const handleImportLegacy = async () => {
    if (legacySlots.length === 0) {
      toast.error('가져올 기존 설정이 없습니다.');
      return;
    }
    
    // 중복되지 않는 고유한 이름 동적 계산
    const baseLabel = '기본형';
    let targetLabel = baseLabel;
    let counter = 1;
    while (templates.some(t => t.label === targetLabel)) {
      targetLabel = `${baseLabel}_백업${counter > 1 ? `(${counter})` : ''}`;
      counter++;
    }
    
    if (!window.confirm(`기존에 설정된 ${legacySlots.length}개 항목을 '${targetLabel}' 계획틀로 추가할까요?`)) return;
    try {
      await addDailyPlanTemplate(orgId, { label: targetLabel, slots: legacySlots });
      toast.success(`'${targetLabel}' 계획틀이 추가되었습니다.`);
      await load();
    } catch {
      toast.error('가져오기에 실패했습니다.');
    }
  };

  // 계획틀 이름 확인 후 모달 열기 (신규)
  const handleAddClick = () => {
    setNewLabel('');
    setShowLabelInput(true);
  };

  const handleLabelConfirm = () => {
    const label = newLabel.trim();
    if (!label) { toast.error('계획틀 이름을 입력해주세요.'); return; }
    if (templates.some(t => t.label === label)) {
      toast.error(`이미 '${label}' 이름의 계획틀이 존재합니다.`);
      return;
    }
    setEditingTemplate({
      id: '',
      orgId,
      label,
      slots: [],
      slotsByWeekday: undefined,
      createdAt: '',
      updatedAt: '',
    });
    setShowLabelInput(false);
    setModalOpen(true);
  };

  // 수정 버튼
  const handleEditClick = (tmpl: DailyPlanTemplate) => {
    setEditingTemplate(tmpl);
    setModalOpen(true);
  };

  // 모달에서 저장
  const handleSave = async (data: DailyPlanTemplateSaveData) => {
    if (!editingTemplate) return;
    const slots = fromModalItems(data.slots);
    const slotsByWeekday = fromModalWeekdayItems(data.slotsByWeekday);
    if (editingTemplate.id === '') {
      // 신규
      await addDailyPlanTemplate(orgId, { label: editingTemplate.label, slots, slotsByWeekday });
      toast.success(`'${editingTemplate.label}' 계획틀이 추가되었습니다.`);
    } else {
      // 수정 — slotsByWeekday는 항상 전달하여 override 제거도 반영
      await updateDailyPlanTemplate(orgId, editingTemplate.id, { slots, slotsByWeekday });
      toast.success('계획틀이 수정되었습니다.');
    }
    await load();
  };

  // 계획틀 이름 수정 (인라인)
  const handleLabelChange = async (tmpl: DailyPlanTemplate, target: HTMLInputElement) => {
    const trimmed = target.value.trim();
    if (!trimmed || trimmed === tmpl.label) {
      target.value = tmpl.label;
      return;
    }
    if (templates.some(t => t.id !== tmpl.id && t.label === trimmed)) {
      toast.error(`이미 '${trimmed}' 이름의 계획틀이 존재합니다.`);
      target.value = tmpl.label;
      return;
    }
    try {
      await updateDailyPlanTemplate(orgId, tmpl.id, { label: trimmed });
      toast.success('이름이 변경되었습니다.');
      await load();
    } catch {
      toast.error('이름 변경에 실패했습니다.');
      target.value = tmpl.label;
    }
  };

  // 삭제
  const handleDelete = async (tmpl: DailyPlanTemplate) => {
    const usageCount = (usageMap[tmpl.id] ?? []).length;
    const confirmMsg = usageCount > 0
      ? `'${tmpl.label}' 계획틀은 현재 ${usageCount}명의 이용자에게 연결되어 있습니다.\n삭제하면 해당 이용자의 연결이 해제됩니다. 계속할까요?`
      : `'${tmpl.label}' 계획틀을 삭제할까요?`;
    if (!window.confirm(confirmMsg)) return;
    try {
      await deleteDailyPlanTemplate(orgId, tmpl.id);
      toast.success('삭제되었습니다.');
      await load();
    } catch {
      toast.error('삭제에 실패했습니다.');
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center py-20">
        <div className="w-8 h-8 spinner" />
      </div>
    );
  }

  return (
    <div className="animate-fade-in">
      {/* 페이지 헤더 */}
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-2xl font-bold text-surface-900 dark:text-surface-100 flex items-center gap-2">
            <Clock className="w-6 h-6 text-primary-500" />
            하루 계획틀 관리
          </h1>
          <p className="text-sm text-surface-500 dark:text-surface-400 mt-1">
            기관에서 사용할 하루 시간표를 여러 개 만들고, 이용자별로 연결하세요.
          </p>
        </div>
        <div className="flex items-center gap-2">
          {legacySlots.length > 0 && (
            <button
              onClick={handleImportLegacy}
              className="btn btn-outline flex items-center gap-2"
              id="import-legacy-daily-plan-btn"
              title="활동계획 관리에 입력된 기존 설정을 가져옵니다."
            >
              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" d="M3 16.5v2.25A2.25 2.25 0 0 0 5.25 21h13.5A2.25 2.25 0 0 0 21 18.75V16.5M16.5 12 12 16.5m0 0L7.5 12m4.5 4.5V3" />
              </svg>
              기존 설정 가져오기 ({legacySlots.length}개)
            </button>
          )}
          <button
            onClick={handleAddClick}
            className="btn btn-primary flex items-center gap-2"
            id="add-daily-plan-template-btn"
          >
            <Plus className="w-4 h-4" />
            새 계획틀 추가
          </button>
        </div>
      </div>

      {/* 이름 입력 인라인 폼 */}
      {showLabelInput && (
        <div className="glass-card p-4 mb-4 flex items-center gap-3 animate-fade-in">
          <Clock className="w-5 h-5 text-primary-400 shrink-0" />
          <input
            type="text"
            className="input flex-1"
            placeholder="계획틀 이름 (예: 기본형, 오전반, 단시간형)"
            value={newLabel}
            onChange={e => setNewLabel(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter') handleLabelConfirm(); if (e.key === 'Escape') setShowLabelInput(false); }}
            autoFocus
          />
          <button onClick={handleLabelConfirm} className="btn btn-primary btn-sm">다음 →</button>
          <button onClick={() => setShowLabelInput(false)} className="btn btn-outline btn-sm">취소</button>
        </div>
      )}

      {/* 계획틀 목록 */}
      {templates.length === 0 ? (
        <div className="glass-card p-12 text-center text-surface-400 dark:text-surface-500">
          <Clock className="w-12 h-12 mx-auto mb-4 opacity-30" />
          <p className="text-base font-medium mb-1">등록된 계획틀이 없습니다.</p>
          {legacySlots.length > 0 ? (
            <div className="mt-4 space-y-2">
              <p className="text-sm">활동계획 관리에 입력된 기존 시간표({legacySlots.length}개 항목)를 바로 가져올 수 있습니다.</p>
              <button
                onClick={handleImportLegacy}
                className="btn btn-primary mx-auto flex items-center gap-2"
              >
                <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M3 16.5v2.25A2.25 2.25 0 0 0 5.25 21h13.5A2.25 2.25 0 0 0 21 18.75V16.5M16.5 12 12 16.5m0 0L7.5 12m4.5 4.5V3" />
                </svg>
                기존 설정 가져와서 기본형으로 추가하기
              </button>
            </div>
          ) : (
            <p className="text-sm">위의 ‘새 계획틀 추가’ 버튼으로 첫 번째 계획틀을 만들어보세요.</p>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {templates.map(tmpl => {
            const users = usageMap[tmpl.id] ?? [];
            const usageCount = users.length;
            return (
              <div key={tmpl.id} className="glass-card p-5 flex flex-col gap-4 group/card hover:shadow-xl hover:shadow-primary-500/5 hover:-translate-y-1 transition-all duration-300 border border-white/40 dark:border-surface-700/50 hover:border-primary-500/30 dark:hover:border-primary-400/30 relative overflow-hidden">
                {/* 배경 장식 */}
                <div className="absolute top-0 right-0 w-32 h-32 bg-gradient-to-bl from-primary-500/5 to-transparent rounded-bl-full pointer-events-none opacity-0 group-hover/card:opacity-100 transition-opacity duration-500" />
                
                {/* 계획틀 헤더 */}
                <div className="flex items-start justify-between gap-2 relative z-10">
                  <input
                    type="text"
                    className="text-lg font-bold text-surface-900 dark:text-surface-50 bg-transparent border-b-2 border-transparent hover:border-surface-300 dark:hover:border-surface-600 focus:border-primary-500 focus:outline-none px-1 py-0.5 w-full transition-all"
                    defaultValue={tmpl.label}
                    onBlur={e => handleLabelChange(tmpl, e.target)}
                    title="클릭하여 이름 수정"
                  />
                  <div className="flex items-center gap-1 shrink-0 bg-surface-50 dark:bg-surface-800/80 p-1 rounded-lg border border-surface-100 dark:border-surface-700/50 shadow-sm opacity-60 group-hover/card:opacity-100 transition-opacity">
                    <button
                      onClick={() => handleEditClick(tmpl)}
                      className="p-1.5 text-surface-500 hover:text-primary-600 dark:hover:text-primary-400 hover:bg-white dark:hover:bg-surface-700 rounded-md transition-all shadow-sm hover:shadow"
                      title="슬롯 편집"
                    >
                      <Pencil className="w-4 h-4" />
                    </button>
                    <button
                      onClick={() => handleDelete(tmpl)}
                      className="p-1.5 text-surface-500 hover:text-red-600 dark:hover:text-red-400 hover:bg-white dark:hover:bg-surface-700 rounded-md transition-all shadow-sm hover:shadow"
                      title="삭제"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {/* 요일별 시간표 배지 */}
                {hasWeekdayOverrides(tmpl) && (
                  <div
                    className="flex flex-wrap items-center gap-1.5 px-1 relative z-10"
                    title="요일별로 다른 시간표를 사용합니다."
                  >
                    <span className="text-[10px] font-semibold text-amber-700 dark:text-amber-300 uppercase tracking-wider">
                      요일별
                    </span>
                    {WEEKDAY_ORDER.map(w => {
                      const overridden = !!(tmpl.slotsByWeekday?.[w] && tmpl.slotsByWeekday[w]!.length > 0);
                      return (
                        <span
                          key={w}
                          className={`inline-flex items-center justify-center w-5 h-5 rounded-md text-[10px] font-bold border ${
                            overridden
                              ? 'bg-amber-100 dark:bg-amber-900/40 text-amber-700 dark:text-amber-200 border-amber-300 dark:border-amber-700'
                              : 'bg-surface-100 dark:bg-surface-800/60 text-surface-400 dark:text-surface-600 border-surface-200 dark:border-surface-700'
                          }`}
                          title={overridden ? `${WEEKDAY_LABELS[w]}요일: 별도 시간표` : `${WEEKDAY_LABELS[w]}요일: 공통`}
                        >
                          {WEEKDAY_LABELS[w]}
                        </span>
                      );
                    })}
                  </div>
                )}

                {/* 이용자 연결 수 */}
                <div 
                  className="flex items-center gap-2 text-sm px-1 relative z-10"
                  title={users.length > 0 ? users.join(', ') : ''}
                >
                  <div className="flex-shrink-0 w-7 h-7 rounded-full bg-surface-100 dark:bg-surface-800 flex items-center justify-center border border-surface-200 dark:border-surface-700 shadow-sm">
                    <Users className="w-3.5 h-3.5 text-surface-500 dark:text-surface-400" />
                  </div>
                  <div className="flex flex-col">
                    <span className="text-[10px] font-medium text-surface-500 dark:text-surface-400 uppercase tracking-wider">연결된 이용자</span>
                    <span className="text-sm font-medium text-surface-700 dark:text-surface-300 leading-none mt-0.5">
                      <strong className="text-surface-900 dark:text-surface-100 font-bold">{usageCount}</strong>명
                    </span>
                  </div>
                </div>

                {/* 슬롯 미리보기 */}
                <div className="mt-2 relative z-10">
                  {hasWeekdayOverrides(tmpl) ? (
                    /* 요일별 override가 있으면 요일 그룹으로 표시 */
                    <div className="flex flex-col gap-3">
                      {WEEKDAY_ORDER.map(w => {
                        const daySlots = tmpl.slotsByWeekday?.[w];
                        if (!daySlots || daySlots.length === 0) return null;
                        return (
                          <div key={w}>
                            <div className="flex items-center gap-1.5 mb-1.5">
                              <span className="inline-flex items-center justify-center w-5 h-5 rounded-md text-[10px] font-bold border bg-amber-100 dark:bg-amber-900/40 text-amber-700 dark:text-amber-200 border-amber-300 dark:border-amber-700 shrink-0">
                                {WEEKDAY_LABELS[w]}
                              </span>
                              <div className="flex-1 h-px bg-surface-200 dark:bg-surface-700" />
                            </div>
                            <div className="flex flex-col gap-1.5">
                              {daySlots.map((slot, index) => (
                                <div key={slot.id} className="group flex items-center justify-between text-sm bg-white/60 dark:bg-surface-800/40 backdrop-blur-sm border border-surface-200/60 dark:border-surface-700/60 rounded-xl px-3 py-2.5 hover:bg-white dark:hover:bg-surface-800 hover:border-primary-300/80 dark:hover:border-primary-500/50 hover:shadow-md hover:-translate-y-0.5 transition-all duration-300 relative overflow-hidden">
                                  <div className="absolute left-0 top-0 bottom-0 w-1 bg-gradient-to-b from-amber-400 to-amber-600 opacity-0 group-hover:opacity-100 transition-opacity duration-300" />
                                  <div className="flex items-center gap-3 ml-1">
                                    <span className="text-[10px] bg-amber-50 dark:bg-amber-900/30 text-amber-600 dark:text-amber-400 w-6 h-6 rounded-full flex items-center justify-center font-bold shadow-sm border border-amber-100/50 dark:border-amber-800/50 group-hover:scale-110 transition-transform duration-300">
                                      {index + 1}
                                    </span>
                                    <span className="font-bold text-surface-800 dark:text-surface-200 group-hover:text-amber-700 dark:group-hover:text-amber-300 transition-colors">{slot.name}</span>
                                  </div>
                                  <div className="flex items-center gap-1.5 bg-surface-100/80 dark:bg-surface-900/80 px-2.5 py-1.5 rounded-lg border border-surface-200/50 dark:border-surface-700/50 group-hover:bg-amber-50 dark:group-hover:bg-amber-900/20 group-hover:border-amber-200 dark:group-hover:border-amber-800/50 transition-colors">
                                    <Clock className="w-3.5 h-3.5 text-surface-400 dark:text-surface-500 group-hover:text-amber-500 transition-colors" />
                                    <span className="text-xs font-semibold text-surface-600 dark:text-surface-300 font-mono tracking-tight group-hover:text-amber-700 dark:group-hover:text-amber-300 transition-colors">
                                      {slot.startTime} <span className="text-surface-400 font-normal mx-0.5">-</span> {slot.endTime}
                                    </span>
                                  </div>
                                </div>
                              ))}
                            </div>
                          </div>
                        );
                      })}
                      {/* 공통 시간표를 사용하는 요일이 있는 경우 간략 안내 */}
                      {tmpl.slots.length > 0 && WEEKDAY_ORDER.some(w => !tmpl.slotsByWeekday?.[w]?.length) && (
                        <div className="flex items-center gap-1.5">
                          <span className="text-[10px] font-medium text-surface-400 dark:text-surface-500 shrink-0">기타 요일</span>
                          <div className="flex-1 h-px bg-surface-200 dark:bg-surface-700" />
                          <span className="text-[10px] text-surface-400 dark:text-surface-500">공통 시간표 적용</span>
                        </div>
                      )}
                    </div>
                  ) : tmpl.slots.length === 0 ? (
                    <div className="flex flex-col items-center justify-center py-6 px-4 bg-surface-50 dark:bg-surface-800/30 rounded-xl border border-dashed border-surface-200 dark:border-surface-700">
                      <Clock className="w-6 h-6 text-surface-300 dark:text-surface-600 mb-2" />
                      <p className="text-sm text-surface-500 dark:text-surface-400 text-center">슬롯이 없습니다.<br/>편집 버튼으로 항목을 추가하세요.</p>
                    </div>
                  ) : (
                    <div className="flex flex-col gap-2">
                      {tmpl.slots.map((slot, index) => (
                        <div key={slot.id} className="group flex items-center justify-between text-sm bg-white/60 dark:bg-surface-800/40 backdrop-blur-sm border border-surface-200/60 dark:border-surface-700/60 rounded-xl px-3 py-2.5 hover:bg-white dark:hover:bg-surface-800 hover:border-primary-300/80 dark:hover:border-primary-500/50 hover:shadow-md hover:-translate-y-0.5 transition-all duration-300 relative overflow-hidden">
                          {/* Accent line on hover */}
                          <div className="absolute left-0 top-0 bottom-0 w-1 bg-gradient-to-b from-primary-400 to-primary-600 opacity-0 group-hover:opacity-100 transition-opacity duration-300" />

                          <div className="flex items-center gap-3 ml-1">
                            <span className="text-[10px] bg-primary-50 dark:bg-primary-900/30 text-primary-600 dark:text-primary-400 w-6 h-6 rounded-full flex items-center justify-center font-bold shadow-sm border border-primary-100/50 dark:border-primary-800/50 group-hover:scale-110 transition-transform duration-300">
                              {index + 1}
                            </span>
                            <span className="font-bold text-surface-800 dark:text-surface-200 group-hover:text-primary-700 dark:group-hover:text-primary-300 transition-colors">{slot.name}</span>
                          </div>

                          <div className="flex items-center gap-1.5 bg-surface-100/80 dark:bg-surface-900/80 px-2.5 py-1.5 rounded-lg border border-surface-200/50 dark:border-surface-700/50 group-hover:bg-primary-50 dark:group-hover:bg-primary-900/20 group-hover:border-primary-200 dark:group-hover:border-primary-800/50 transition-colors">
                            <Clock className="w-3.5 h-3.5 text-surface-400 dark:text-surface-500 group-hover:text-primary-500 transition-colors" />
                            <span className="text-xs font-semibold text-surface-600 dark:text-surface-300 font-mono tracking-tight group-hover:text-primary-700 dark:group-hover:text-primary-300 transition-colors">
                              {slot.startTime} <span className="text-surface-400 font-normal mx-0.5">-</span> {slot.endTime}
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* 슬롯 편집 모달 (기존 컴포넌트 재사용) */}
      {editingTemplate && (
        <DailyPlanTemplateModal
          key={editingTemplate.id || 'new'}
          isOpen={modalOpen}
          onClose={() => { setModalOpen(false); setEditingTemplate(null); }}
          templates={toModalItems(editingTemplate.slots)}
          slotsByWeekday={toModalWeekdayItems(editingTemplate.slotsByWeekday)}
          onSave={handleSave}
        />
      )}
    </div>
  );
}
