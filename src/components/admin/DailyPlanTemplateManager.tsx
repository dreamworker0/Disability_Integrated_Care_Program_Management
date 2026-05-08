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
import type { DailyPlanTemplate, DailyPlanTemplateSlot } from '../../types/dailyPlanTemplate';
import DailyPlanTemplateModal, { type DailyPlanTemplateItem } from './DailyPlanTemplateModal';

// DailyPlanTemplateSlot ↔ DailyPlanTemplateItem 변환 (기존 모달 재사용)
function toModalItems(slots: DailyPlanTemplateSlot[]): DailyPlanTemplateItem[] {
  return slots.map(s => ({ id: s.id, name: s.name, startTime: s.startTime, endTime: s.endTime }));
}
function fromModalItems(items: DailyPlanTemplateItem[]): DailyPlanTemplateSlot[] {
  return items.map(i => ({ id: i.id, name: i.name, startTime: i.startTime, endTime: i.endTime }));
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
      const [tmplList, benList, org] = await Promise.all([
        getDailyPlanTemplates(orgId),
        getBeneficiaries(orgId),
        getOrganization(orgId),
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
        if (b.dailyPlanTemplateId) {
          if (!map[b.dailyPlanTemplateId]) map[b.dailyPlanTemplateId] = [];
          map[b.dailyPlanTemplateId].push(b.name);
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
    if (!window.confirm(`기존에 설정된 ${legacySlots.length}개 항목을 '기본형' 계획틀로 추가할까요?`)) return;
    try {
      await addDailyPlanTemplate(orgId, { label: '기본형', slots: legacySlots });
      toast.success("'기본형' 계획틀이 추가되었습니다.");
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
    setEditingTemplate({
      id: '',
      orgId,
      label,
      slots: [],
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
  const handleSave = async (newItems: DailyPlanTemplateItem[]) => {
    if (!editingTemplate) return;
    const slots = fromModalItems(newItems);
    if (editingTemplate.id === '') {
      // 신규
      await addDailyPlanTemplate(orgId, { label: editingTemplate.label, slots });
      toast.success(`'${editingTemplate.label}' 계획틀이 추가되었습니다.`);
    } else {
      // 수정
      await updateDailyPlanTemplate(orgId, editingTemplate.id, { slots });
      toast.success('계획틀이 수정되었습니다.');
    }
    await load();
  };

  // 계획틀 이름 수정 (인라인)
  const handleLabelChange = async (tmpl: DailyPlanTemplate, newName: string) => {
    const trimmed = newName.trim();
    if (!trimmed || trimmed === tmpl.label) return;
    try {
      await updateDailyPlanTemplate(orgId, tmpl.id, { label: trimmed });
      await load();
    } catch {
      toast.error('이름 변경에 실패했습니다.');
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
              <div key={tmpl.id} className="glass-card p-5 flex flex-col gap-3">
                {/* 계획틀 헤더 */}
                <div className="flex items-start justify-between gap-2">
                  <input
                    type="text"
                    className="text-base font-semibold text-surface-900 dark:text-surface-100 bg-transparent border-b border-transparent hover:border-surface-300 dark:hover:border-surface-600 focus:border-primary-400 focus:outline-none px-0 py-0.5 w-full transition-colors"
                    defaultValue={tmpl.label}
                    onBlur={e => handleLabelChange(tmpl, e.target.value)}
                    title="클릭하여 이름 수정"
                  />
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      onClick={() => handleEditClick(tmpl)}
                      className="p-1.5 text-surface-400 hover:text-primary-600 dark:hover:text-primary-400 hover:bg-primary-50 dark:hover:bg-primary-900/20 rounded-lg transition-colors"
                      title="슬롯 편집"
                    >
                      <Pencil className="w-4 h-4" />
                    </button>
                    <button
                      onClick={() => handleDelete(tmpl)}
                      className="p-1.5 text-surface-400 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-lg transition-colors"
                      title="삭제"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {/* 이용자 연결 수 */}
                <div 
                  className="flex items-center gap-1.5 text-xs text-surface-500 dark:text-surface-400"
                  title={users.length > 0 ? users.join(', ') : ''}
                >
                  <Users className="w-3.5 h-3.5 shrink-0" />
                  <span className="shrink-0">이용자 <strong className="text-surface-700 dark:text-surface-200">{usageCount}</strong>명 사용 중</span>
                  {users.length > 0 && (
                    <span className="truncate text-surface-400 flex-1">
                      ({users.join(', ')})
                    </span>
                  )}
                </div>

                {/* 슬롯 미리보기 */}
                {tmpl.slots.length === 0 ? (
                  <p className="text-xs text-surface-400 italic">슬롯 없음 — 편집 버튼으로 항목을 추가하세요.</p>
                ) : (
                  <div className="space-y-2 mt-4 pt-4 border-t border-surface-100 dark:border-surface-800/50">
                    {tmpl.slots.map((slot, index) => (
                      <div key={slot.id} className="group flex items-center justify-between text-sm bg-white dark:bg-surface-800 border border-surface-100 dark:border-surface-700 rounded-xl px-3 py-2.5 hover:border-primary-300 dark:hover:border-primary-600 hover:shadow-sm transition-all relative overflow-hidden">
                        {/* Accent line on hover */}
                        <div className="absolute left-0 top-0 bottom-0 w-1 bg-surface-200 dark:bg-surface-600 group-hover:bg-primary-500 transition-colors" />
                        
                        <div className="flex items-center gap-2 ml-1.5">
                          <span className="text-[10px] bg-surface-100 dark:bg-surface-700/50 text-surface-500 dark:text-surface-400 w-5 h-5 rounded-full flex items-center justify-center font-bold">
                            {index + 1}
                          </span>
                          <span className="font-bold text-surface-800 dark:text-surface-200">{slot.name}</span>
                        </div>
                        
                        <span className="text-xs font-semibold text-surface-500 dark:text-surface-400 tabular-nums bg-surface-50 dark:bg-surface-900/50 px-2 py-1 rounded-md border border-surface-100 dark:border-surface-700/50 flex items-center gap-1.5">
                          <Clock className="w-3.5 h-3.5 opacity-70" />
                          {slot.startTime} ~ {slot.endTime}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* 슬롯 편집 모달 (기존 컴포넌트 재사용) */}
      {editingTemplate && (
        <DailyPlanTemplateModal
          isOpen={modalOpen}
          onClose={() => { setModalOpen(false); setEditingTemplate(null); }}
          templates={toModalItems(editingTemplate.slots)}
          onSave={handleSave}
        />
      )}
    </div>
  );
}
