import React, { useState, useEffect, useMemo } from 'react';
import { X, Plus, Trash2, ArrowUp, ArrowDown, Save, Clock, Copy, RotateCcw } from 'lucide-react';
import toast from 'react-hot-toast';
import { logger } from '../../lib/logger';
import ErrorBoundary from '../common/ErrorBoundary';
import { WEEKDAY_LABELS, WEEKDAY_ORDER, type Weekday } from '../../types/dailyPlanTemplate';

export interface DailyPlanTemplateItem {
  id: string;
  name: string;
  startTime: string;
  endTime: string;
  placeholderText?: string;
}

export type SlotsByWeekdayItems = Partial<Record<Weekday, DailyPlanTemplateItem[]>>;

export interface DailyPlanTemplateSaveData {
  slots: DailyPlanTemplateItem[];
  slotsByWeekday?: SlotsByWeekdayItems;
}

interface DailyPlanTemplateModalProps {
  isOpen: boolean;
  onClose: () => void;
  /** 기본(공통) 시간표 */
  templates: DailyPlanTemplateItem[];
  /** 요일별 override (있으면 해당 요일에 적용, 없으면 공통 사용) */
  slotsByWeekday?: SlotsByWeekdayItems;
  onSave: (data: DailyPlanTemplateSaveData) => Promise<void>;
}

const generateId = () => Math.random().toString(36).substring(2, 9);

const DEFAULT_BASE_TEMPLATE = (): DailyPlanTemplateItem[] => [
  { id: generateId(), name: '', placeholderText: '오전송영', startTime: '09:00', endTime: '09:30' },
  { id: generateId(), name: '', placeholderText: '오전',     startTime: '09:30', endTime: '12:00' },
  { id: generateId(), name: '', placeholderText: '점심',     startTime: '12:00', endTime: '13:00' },
  { id: generateId(), name: '', placeholderText: '오후1',    startTime: '13:00', endTime: '15:00' },
  { id: generateId(), name: '', placeholderText: '오후2',    startTime: '15:00', endTime: '17:30' },
  { id: generateId(), name: '', placeholderText: '오후송영', startTime: '17:30', endTime: '18:00' },
];

type Tab = 'base' | Weekday;

function DailyPlanTemplateModal({ isOpen, onClose, templates, slotsByWeekday, onSave }: DailyPlanTemplateModalProps) {
  const [baseSlots, setBaseSlots] = useState<DailyPlanTemplateItem[]>([]);
  // 요일별 override. 키가 존재하면 해당 요일은 별도 시간표 사용. 없으면 공통 상속.
  const [weekdaySlots, setWeekdaySlots] = useState<SlotsByWeekdayItems>({});
  const [activeTab, setActiveTab] = useState<Tab>('base');
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setBaseSlots(templates.length > 0 ? [...templates] : DEFAULT_BASE_TEMPLATE());
    // 깊은 복사 (slot 객체도 새 참조로) — 편집해도 prop이 변하지 않도록
    const cloned: SlotsByWeekdayItems = {};
    if (slotsByWeekday) {
      for (const w of WEEKDAY_ORDER) {
        const arr = slotsByWeekday[w];
        if (arr && arr.length > 0) cloned[w] = arr.map(s => ({ ...s }));
      }
    }
    setWeekdaySlots(cloned);
    setActiveTab('base');
  }, [isOpen, templates, slotsByWeekday]);

  const overriddenWeekdays = useMemo(() => {
    return WEEKDAY_ORDER.filter(w => {
      const arr = weekdaySlots[w];
      return Array.isArray(arr) && arr.length > 0;
    });
  }, [weekdaySlots]);

  if (!isOpen) return null;

  /** 현재 탭이 가리키는 슬롯 리스트와 setter */
  const currentSlots: DailyPlanTemplateItem[] =
    activeTab === 'base' ? baseSlots : (weekdaySlots[activeTab] ?? []);
  const isInherited = activeTab !== 'base' && !(activeTab in weekdaySlots);

  const setCurrentSlots = (next: DailyPlanTemplateItem[]) => {
    if (activeTab === 'base') {
      setBaseSlots(next);
    } else {
      setWeekdaySlots(prev => ({ ...prev, [activeTab]: next }));
    }
  };

  const handleAdd = () => {
    setCurrentSlots([
      ...currentSlots,
      { id: generateId(), name: '', startTime: '09:00', endTime: '10:00' },
    ]);
  };

  const handleRemove = (id: string) => {
    setCurrentSlots(currentSlots.filter(t => t.id !== id));
  };

  const handleChange = (index: number, field: keyof DailyPlanTemplateItem, value: string) => {
    const newSlots = [...currentSlots];
    newSlots[index] = { ...newSlots[index], [field]: value };

    // 시간 연속성 보장
    if (field === 'endTime' && index < newSlots.length - 1) {
      newSlots[index + 1] = { ...newSlots[index + 1], startTime: value };
    } else if (field === 'startTime' && index > 0) {
      newSlots[index - 1] = { ...newSlots[index - 1], endTime: value };
    }
    setCurrentSlots(newSlots);
  };

  const handleMoveUp = (index: number) => {
    if (index === 0) return;
    const next = [...currentSlots];
    [next[index - 1], next[index]] = [next[index], next[index - 1]];
    setCurrentSlots(next);
  };
  const handleMoveDown = (index: number) => {
    if (index === currentSlots.length - 1) return;
    const next = [...currentSlots];
    [next[index + 1], next[index]] = [next[index], next[index + 1]];
    setCurrentSlots(next);
  };

  /** 요일 탭에서 "다르게 설정 시작" — 공통 시간표를 복제해 초기화 */
  const handleStartOverride = () => {
    if (activeTab === 'base') return;
    const cloned = baseSlots.map(s => ({ ...s, id: generateId() }));
    setWeekdaySlots(prev => ({ ...prev, [activeTab]: cloned }));
  };

  /** 요일 탭에서 "공통과 동일하게(재설정)" — override 제거 */
  const handleResetOverride = () => {
    if (activeTab === 'base') return;
    const wd = activeTab;
    setWeekdaySlots(prev => {
      const next = { ...prev };
      delete next[wd];
      return next;
    });
  };

  /** 정규화: 빈 이름은 placeholderText로, 명시 키만 반환 */
  const normalize = (items: DailyPlanTemplateItem[]): DailyPlanTemplateItem[] =>
    items.map(t => ({
      id: t.id,
      name: t.name.trim() === '' && t.placeholderText ? t.placeholderText : t.name.trim(),
      startTime: t.startTime,
      endTime: t.endTime,
    }));

  const handleSave = async () => {
    const normalizedBase = normalize(baseSlots).filter(t => t.name !== '');
    if (normalizedBase.length === 0) {
      toast.error('공통 시간표에 최소 1개 이상의 항목명을 입력해주세요.');
      setActiveTab('base');
      return;
    }
    const hasEmptyTime = normalizedBase.some(t => !t.startTime || !t.endTime);
    if (hasEmptyTime) {
      toast.error('공통 시간표의 모든 항목에 시작/종료 시간을 입력해주세요.');
      setActiveTab('base');
      return;
    }

    const normalizedWeekday: SlotsByWeekdayItems = {};
    for (const w of WEEKDAY_ORDER) {
      const arr = weekdaySlots[w];
      if (!arr) continue;
      const cleaned = normalize(arr).filter(t => t.name !== '');
      if (cleaned.length === 0) continue; // 비어버리면 override를 버린다 (공통 사용)
      const bad = cleaned.some(t => !t.startTime || !t.endTime);
      if (bad) {
        toast.error(`${WEEKDAY_LABELS[w]}요일 시간표의 모든 항목에 시작/종료 시간을 입력해주세요.`);
        setActiveTab(w);
        return;
      }
      normalizedWeekday[w] = cleaned;
    }

    try {
      setIsSaving(true);
      await onSave({
        slots: normalizedBase,
        slotsByWeekday: Object.keys(normalizedWeekday).length > 0 ? normalizedWeekday : undefined,
      });
      toast.success('하루 계획틀이 저장되었습니다.');
      onClose();
    } catch (error) {
      logger.error(error);
      toast.error('저장에 실패했습니다.');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm animate-fade-in">
      <div className="bg-white dark:bg-surface-900 rounded-2xl shadow-xl w-full max-w-2xl overflow-hidden flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="px-6 py-4 border-b border-surface-200 dark:border-surface-800 flex items-center justify-between sticky top-0 bg-white dark:bg-surface-900 z-10">
          <div>
            <h2 className="text-xl font-bold text-surface-900 dark:text-surface-100 flex items-center gap-2">
              <Clock className="w-5 h-5 text-primary-500" />
              하루 계획틀 설정
            </h2>
            <p className="text-sm text-surface-500 mt-1">
              공통 시간표를 만든 뒤, 요일별로 다른 일정이 필요한 요일만 별도 설정하세요.
            </p>
          </div>
          <button
            onClick={onClose}
            className="text-surface-400 hover:text-surface-600 bg-surface-50 hover:bg-surface-100 dark:bg-surface-800 dark:hover:bg-surface-700 p-1.5 rounded-lg transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Tab bar */}
        <div className="px-6 pt-3 pb-2 border-b border-surface-200 dark:border-surface-800 bg-surface-50/40 dark:bg-surface-900/40">
          <div className="flex flex-wrap gap-1.5 items-center">
            <button
              type="button"
              onClick={() => setActiveTab('base')}
              className={`px-3 py-1.5 rounded-lg text-sm font-medium transition-colors ${
                activeTab === 'base'
                  ? 'bg-primary-500 text-white shadow-sm'
                  : 'bg-white dark:bg-surface-800 text-surface-700 dark:text-surface-200 hover:bg-surface-100 dark:hover:bg-surface-700 border border-surface-200 dark:border-surface-700'
              }`}
            >
              공통(기본)
            </button>
            <span className="text-surface-300 dark:text-surface-700 mx-0.5">|</span>
            {WEEKDAY_ORDER.map(w => {
              const isOverridden = overriddenWeekdays.includes(w);
              const isActive = activeTab === w;
              return (
                <button
                  key={w}
                  type="button"
                  onClick={() => setActiveTab(w)}
                  className={`px-2.5 py-1.5 rounded-lg text-sm font-medium transition-colors relative ${
                    isActive
                      ? 'bg-primary-500 text-white shadow-sm'
                      : isOverridden
                        ? 'bg-amber-50 dark:bg-amber-900/30 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800 hover:bg-amber-100 dark:hover:bg-amber-900/50'
                        : 'bg-white dark:bg-surface-800 text-surface-500 dark:text-surface-400 hover:bg-surface-100 dark:hover:bg-surface-700 border border-surface-200 dark:border-surface-700'
                  }`}
                  title={isOverridden ? '이 요일은 공통과 다른 시간표를 사용합니다.' : '공통 시간표를 그대로 사용합니다.'}
                >
                  {WEEKDAY_LABELS[w]}
                  {isOverridden && !isActive && (
                    <span className="absolute -top-1 -right-1 w-2 h-2 rounded-full bg-amber-500 ring-2 ring-white dark:ring-surface-900" />
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {/* Content */}
        <div className="p-6 overflow-y-auto flex-1">
          {/* 요일 탭이고 override가 아직 설정되지 않은 상태 */}
          {isInherited ? (
            <div className="flex flex-col items-center justify-center py-12 px-4 text-center">
              <div className="w-12 h-12 rounded-full bg-surface-100 dark:bg-surface-800 flex items-center justify-center mb-3">
                <Clock className="w-6 h-6 text-surface-400" />
              </div>
              <p className="text-base font-medium text-surface-800 dark:text-surface-200 mb-1">
                {WEEKDAY_LABELS[activeTab as Weekday]}요일은 공통 시간표를 사용 중입니다.
              </p>
              <p className="text-sm text-surface-500 dark:text-surface-400 mb-5">
                이 요일만 다른 일정을 넣고 싶다면 별도 시간표를 설정하세요.
              </p>
              <button
                type="button"
                onClick={handleStartOverride}
                className="btn btn-primary flex items-center gap-2"
              >
                <Copy className="w-4 h-4" />
                공통 시간표를 복제해서 다르게 설정
              </button>
            </div>
          ) : (
            <>
              {/* 요일 탭일 때 안내 + 되돌리기 */}
              {activeTab !== 'base' && (
                <div className="flex items-center justify-between mb-3 px-3 py-2 bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800/50 rounded-lg">
                  <span className="text-sm text-amber-800 dark:text-amber-200">
                    {WEEKDAY_LABELS[activeTab as Weekday]}요일은 별도 시간표를 사용합니다.
                  </span>
                  <button
                    type="button"
                    onClick={handleResetOverride}
                    className="text-xs flex items-center gap-1 px-2 py-1 rounded-md text-amber-700 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-900/40 transition-colors"
                    title="이 요일을 공통 시간표로 되돌립니다."
                  >
                    <RotateCcw className="w-3 h-3" />
                    공통과 동일하게
                  </button>
                </div>
              )}

              <div className="space-y-3">
                {currentSlots.length > 0 && (
                  <div className="hidden sm:flex items-center gap-3 px-3 pb-1">
                    <div className="w-6 shrink-0" />
                    <div className="flex-1 grid grid-cols-3 gap-3">
                      <div className="text-xs font-semibold text-surface-500 px-1">항목명</div>
                      <div className="text-xs font-semibold text-surface-500 px-1">시작 시간</div>
                      <div className="text-xs font-semibold text-surface-500 px-1">종료 시간</div>
                    </div>
                    <div className="w-9 shrink-0" />
                  </div>
                )}
                {currentSlots.map((template, index) => (
                  <div key={template.id} className="flex items-center gap-3 bg-surface-50 dark:bg-surface-800/50 p-3 rounded-xl border border-surface-200 dark:border-surface-700">
                    <div className="flex flex-col gap-1 shrink-0">
                      <button type="button" onClick={() => handleMoveUp(index)} disabled={index === 0} className="p-1 text-surface-400 hover:text-surface-600 disabled:opacity-30 disabled:hover:text-surface-400 transition-colors">
                        <ArrowUp className="w-4 h-4" />
                      </button>
                      <button type="button" onClick={() => handleMoveDown(index)} disabled={index === currentSlots.length - 1} className="p-1 text-surface-400 hover:text-surface-600 disabled:opacity-30 disabled:hover:text-surface-400 transition-colors">
                        <ArrowDown className="w-4 h-4" />
                      </button>
                    </div>

                    <div className="flex-1 grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div>
                        <input
                          type="text"
                          className="input w-full text-sm py-2 bg-white dark:bg-surface-900"
                          placeholder={template.placeholderText || '항목명 (예: 오전)'}
                          value={template.name}
                          onChange={(e) => handleChange(index, 'name', e.target.value)}
                        />
                      </div>
                      <div>
                        <input
                          type="time"
                          className="input w-full text-sm py-2 bg-white dark:bg-surface-900 text-surface-900 dark:text-surface-100 [color-scheme:light] dark:[color-scheme:dark] [&::-webkit-calendar-picker-indicator]:cursor-pointer [&::-webkit-calendar-picker-indicator]:opacity-60 hover:[&::-webkit-calendar-picker-indicator]:opacity-100 transition-all"
                          value={template.startTime}
                          onChange={(e) => handleChange(index, 'startTime', e.target.value)}
                          title="시작 시간"
                        />
                      </div>
                      <div>
                        <input
                          type="time"
                          className="input w-full text-sm py-2 bg-white dark:bg-surface-900 text-surface-900 dark:text-surface-100 [color-scheme:light] dark:[color-scheme:dark] [&::-webkit-calendar-picker-indicator]:cursor-pointer [&::-webkit-calendar-picker-indicator]:opacity-60 hover:[&::-webkit-calendar-picker-indicator]:opacity-100 transition-all"
                          value={template.endTime}
                          onChange={(e) => handleChange(index, 'endTime', e.target.value)}
                          title="종료 시간"
                        />
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => handleRemove(template.id)}
                      className="p-2 text-red-500 hover:bg-red-50 dark:hover:bg-red-900/30 rounded-lg transition-colors shrink-0 self-center"
                    >
                      <Trash2 className="w-5 h-5" />
                    </button>
                  </div>
                ))}

                {currentSlots.length === 0 && (
                  <div className="text-center py-8 text-surface-500 dark:text-surface-400">
                    등록된 항목이 없습니다. 항목을 추가해주세요.
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={handleAdd}
                className="mt-4 w-full py-3 flex items-center justify-center gap-2 border-2 border-dashed border-primary-300 dark:border-primary-800 text-primary-600 dark:text-primary-400 hover:bg-primary-50 dark:hover:bg-primary-900/20 rounded-xl transition-colors font-medium"
              >
                <Plus className="w-5 h-5" />
                항목 추가
              </button>
            </>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-surface-200 dark:border-surface-800 bg-surface-50 dark:bg-surface-900/50 flex justify-between items-center gap-3 sticky bottom-0 z-10">
          <div className="text-xs text-surface-500 dark:text-surface-400">
            {overriddenWeekdays.length > 0
              ? `요일별 시간표: ${overriddenWeekdays.map(w => WEEKDAY_LABELS[w]).join(', ')}`
              : '모든 요일에 공통 시간표가 적용됩니다.'}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="btn btn-outline"
              disabled={isSaving}
            >
              취소
            </button>
            <button
              type="button"
              onClick={handleSave}
              className="btn btn-primary"
              disabled={isSaving}
            >
              {isSaving ? (
                <span className="flex items-center gap-2">
                  <span className="w-4 h-4 border-2 border-white/20 border-t-white rounded-full animate-spin" />
                  저장 중...
                </span>
              ) : (
                <span className="flex items-center gap-2">
                  <Save className="w-4 h-4" />
                  설정 저장
                </span>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}


export default function DailyPlanTemplateModalWrapped(props: Parameters<typeof DailyPlanTemplateModal>[0]) {
  return (
    <ErrorBoundary>
      <DailyPlanTemplateModal {...props} />
    </ErrorBoundary>
  );
}
