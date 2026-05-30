import React, { useState, useMemo } from 'react';
import { X, Plus, Trash2, ArrowUp, ArrowDown, Save, Clock, RotateCcw, Copy } from 'lucide-react';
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
  templates: DailyPlanTemplateItem[];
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

type Mode = 'common' | 'perday';

/** props로부터 초기 상태를 계산 (lazy init용) */
function buildInitialState(templates: DailyPlanTemplateItem[], slotsByWeekday: SlotsByWeekdayItems | undefined) {
  const baseSlots = templates.length > 0 ? [...templates] : DEFAULT_BASE_TEMPLATE();
  const weekdaySlots: SlotsByWeekdayItems = {};
  if (slotsByWeekday) {
    for (const w of WEEKDAY_ORDER) {
      const arr = slotsByWeekday[w];
      if (arr && arr.length > 0) weekdaySlots[w] = arr.map(s => ({ ...s }));
    }
  }
  const firstOverride = WEEKDAY_ORDER.find(w => {
    const arr = slotsByWeekday?.[w];
    return Array.isArray(arr) && arr.length > 0;
  });
  return {
    mode: (firstOverride !== undefined ? 'perday' : 'common') as Mode,
    activeTab: (firstOverride ?? 1) as Weekday,
    baseSlots,
    weekdaySlots,
  };
}

function DailyPlanTemplateModal({ isOpen, onClose, templates, slotsByWeekday, onSave }: DailyPlanTemplateModalProps) {
  // 마운트 시 props에서 초기 상태 계산 (key 기반 리마운트와 함께 사용)
  const [mode, setMode] = useState<Mode>(() => buildInitialState(templates, slotsByWeekday).mode);
  const [baseSlots, setBaseSlots] = useState<DailyPlanTemplateItem[]>(() => buildInitialState(templates, slotsByWeekday).baseSlots);
  const [weekdaySlots, setWeekdaySlots] = useState<SlotsByWeekdayItems>(() => buildInitialState(templates, slotsByWeekday).weekdaySlots);
  const [activeTab, setActiveTab] = useState<Weekday>(() => buildInitialState(templates, slotsByWeekday).activeTab);
  const [isSaving, setIsSaving] = useState(false);

  const weekdaysWithData = useMemo(
    () => WEEKDAY_ORDER.filter(w => Array.isArray(weekdaySlots[w]) && weekdaySlots[w]!.length > 0),
    [weekdaySlots],
  );

  if (!isOpen) return null;

  /** 요일별 모드에서 현재 탭의 슬롯 */
  const currentSlots: DailyPlanTemplateItem[] =
    mode === 'common' ? baseSlots : (weekdaySlots[activeTab] ?? []);

  const isDayEmpty = mode === 'perday' && !(activeTab in weekdaySlots);

  const setCurrentSlots = (next: DailyPlanTemplateItem[]) => {
    if (mode === 'common') {
      setBaseSlots(next);
    } else {
      setWeekdaySlots(prev => ({ ...prev, [activeTab]: next }));
    }
  };

  /** 공통 모드 전환: 요일별 데이터 초기화 */
  const switchToCommon = () => {
    setWeekdaySlots({});
    if (baseSlots.length === 0) setBaseSlots(DEFAULT_BASE_TEMPLATE());
    setMode('common');
  };

  /** 요일별 모드 전환: 공통 데이터 초기화 */
  const switchToPerday = () => {
    setBaseSlots([]);
    setMode('perday');
    const firstWithData = WEEKDAY_ORDER.find(w => Array.isArray(weekdaySlots[w]) && weekdaySlots[w]!.length > 0);
    setActiveTab(firstWithData ?? 1);
  };

  const handleAdd = () => {
    setCurrentSlots([
      ...currentSlots,
      { id: generateId(), name: '', startTime: '09:00', endTime: '10:00' },
    ]);
  };

  const handleRemove = (id: string) => {
    const next = currentSlots.filter(t => t.id !== id);
    if (mode === 'perday' && next.length === 0) {
      // 모든 항목 삭제 시 해당 요일 override 제거
      setWeekdaySlots(prev => {
        const copy = { ...prev };
        delete copy[activeTab];
        return copy;
      });
    } else {
      setCurrentSlots(next);
    }
  };

  const handleChange = (index: number, field: keyof DailyPlanTemplateItem, value: string) => {
    const newSlots = [...currentSlots];
    newSlots[index] = { ...newSlots[index], [field]: value };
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

  /** 요일별 모드에서 해당 요일 시간표 시작 (기본 템플릿으로 초기화) */
  const handleStartDay = () => {
    const cloned = DEFAULT_BASE_TEMPLATE();
    setWeekdaySlots(prev => ({ ...prev, [activeTab]: cloned }));
  };

  /** 요일별 모드에서 해당 요일 시간표 삭제 */
  const handleResetDay = () => {
    setWeekdaySlots(prev => {
      const copy = { ...prev };
      delete copy[activeTab];
      return copy;
    });
  };

  /** 다른 요일에서 일정 가져오기 */
  const handleCopyFromDay = (sourceDay: Weekday) => {
    const sourceSlots = weekdaySlots[sourceDay];
    if (!sourceSlots || sourceSlots.length === 0) return;
    const cloned = sourceSlots.map(s => ({ ...s, id: generateId() }));
    setWeekdaySlots(prev => ({ ...prev, [activeTab]: cloned }));
    toast.success(`${WEEKDAY_LABELS[sourceDay]}요일 일정을 가져왔습니다.`);
  };

  /** 현재 탭 제외, 데이터가 있는 다른 요일 목록 */
  const copyableDays = WEEKDAY_ORDER.filter(
    w => w !== activeTab && Array.isArray(weekdaySlots[w]) && weekdaySlots[w]!.length > 0
  );

  const normalize = (items: DailyPlanTemplateItem[]): DailyPlanTemplateItem[] =>
    items.map(t => ({
      id: t.id,
      name: t.name.trim() === '' && t.placeholderText ? t.placeholderText : t.name.trim(),
      startTime: t.startTime,
      endTime: t.endTime,
    }));

  const handleSave = async () => {
    if (mode === 'common') {
      const normalizedBase = normalize(baseSlots).filter(t => t.name !== '');
      if (normalizedBase.length === 0) {
        toast.error('공통 시간표에 최소 1개 이상의 항목명을 입력해주세요.');
        return;
      }
      if (normalizedBase.some(t => !t.startTime || !t.endTime)) {
        toast.error('공통 시간표의 모든 항목에 시작/종료 시간을 입력해주세요.');
        return;
      }
      try {
        setIsSaving(true);
        await onSave({ slots: normalizedBase, slotsByWeekday: undefined });
        toast.success('하루 계획틀이 저장되었습니다.');
        onClose();
      } catch (error) {
        logger.error(error);
        toast.error('저장에 실패했습니다.');
      } finally {
        setIsSaving(false);
      }
    } else {
      // perday mode
      const normalizedWeekday: SlotsByWeekdayItems = {};
      for (const w of WEEKDAY_ORDER) {
        const arr = weekdaySlots[w];
        if (!arr) continue;
        const cleaned = normalize(arr).filter(t => t.name !== '');
        if (cleaned.length === 0) continue;
        if (cleaned.some(t => !t.startTime || !t.endTime)) {
          toast.error(`${WEEKDAY_LABELS[w]}요일 시간표의 모든 항목에 시작/종료 시간을 입력해주세요.`);
          setActiveTab(w);
          return;
        }
        normalizedWeekday[w] = cleaned;
      }
      if (Object.keys(normalizedWeekday).length === 0) {
        toast.error('최소 1개 요일의 시간표를 입력해주세요.');
        return;
      }
      try {
        setIsSaving(true);
        await onSave({ slots: [], slotsByWeekday: normalizedWeekday });
        toast.success('하루 계획틀이 저장되었습니다.');
        onClose();
      } catch (error) {
        logger.error(error);
        toast.error('저장에 실패했습니다.');
      } finally {
        setIsSaving(false);
      }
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
              모든 요일에 같은 시간표를 쓸지, 요일마다 다르게 설정할지 선택하세요.
            </p>
          </div>
          <button
            onClick={onClose}
            className="text-surface-400 hover:text-surface-600 bg-surface-50 hover:bg-surface-100 dark:bg-surface-800 dark:hover:bg-surface-700 p-1.5 rounded-lg transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Mode toggle + tab bar */}
        <div className="px-6 pt-3 pb-2 border-b border-surface-200 dark:border-surface-800 bg-surface-50/40 dark:bg-surface-900/40">
          {/* Mode toggle */}
          <div className="flex items-center gap-1.5 mb-2">
            <button
              type="button"
              onClick={switchToCommon}
              className={`px-3 py-1.5 rounded-lg text-sm font-medium transition-colors ${
                mode === 'common'
                  ? 'bg-primary-500 text-white shadow-sm'
                  : 'bg-white dark:bg-surface-800 text-surface-600 dark:text-surface-300 hover:bg-surface-100 dark:hover:bg-surface-700 border border-surface-200 dark:border-surface-700'
              }`}
            >
              공통 (모든 요일 동일)
            </button>
            <button
              type="button"
              onClick={switchToPerday}
              className={`px-3 py-1.5 rounded-lg text-sm font-medium transition-colors ${
                mode === 'perday'
                  ? 'bg-amber-500 text-white shadow-sm'
                  : 'bg-white dark:bg-surface-800 text-surface-600 dark:text-surface-300 hover:bg-surface-100 dark:hover:bg-surface-700 border border-surface-200 dark:border-surface-700'
              }`}
            >
              요일별 (요일마다 다르게)
            </button>
          </div>

          {/* Weekday tabs — only in perday mode */}
          {mode === 'perday' && (
            <div className="flex flex-wrap gap-1.5 items-center">
              {WEEKDAY_ORDER.map(w => {
                const hasData = Array.isArray(weekdaySlots[w]) && weekdaySlots[w]!.length > 0;
                const isActive = activeTab === w;
                return (
                  <button
                    key={w}
                    type="button"
                    onClick={() => setActiveTab(w)}
                    className={`px-2.5 py-1.5 rounded-lg text-sm font-medium transition-colors relative ${
                      isActive
                        ? 'bg-amber-500 text-white shadow-sm'
                        : hasData
                          ? 'bg-amber-50 dark:bg-amber-900/30 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800 hover:bg-amber-100 dark:hover:bg-amber-900/50'
                          : 'bg-white dark:bg-surface-800 text-surface-500 dark:text-surface-400 hover:bg-surface-100 dark:hover:bg-surface-700 border border-surface-200 dark:border-surface-700'
                    }`}
                    title={hasData ? `${WEEKDAY_LABELS[w]}요일: 별도 시간표` : `${WEEKDAY_LABELS[w]}요일: 미설정`}
                  >
                    {WEEKDAY_LABELS[w]}
                    {hasData && !isActive && (
                      <span className="absolute -top-1 -right-1 w-2 h-2 rounded-full bg-amber-500 ring-2 ring-white dark:ring-surface-900" />
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Content */}
        <div className="p-6 overflow-y-auto flex-1">
          {/* 요일별 모드: 해당 요일 데이터가 없는 경우 */}
          {mode === 'perday' && isDayEmpty ? (
            <div className="flex flex-col items-center justify-center py-12 px-4 text-center">
              <div className="w-12 h-12 rounded-full bg-surface-100 dark:bg-surface-800 flex items-center justify-center mb-3">
                <Clock className="w-6 h-6 text-surface-400" />
              </div>
              <p className="text-base font-medium text-surface-800 dark:text-surface-200 mb-1">
                {WEEKDAY_LABELS[activeTab]}요일 시간표가 없습니다.
              </p>
              <p className="text-sm text-surface-500 dark:text-surface-400 mb-5">
                새로 추가하거나, 다른 요일에서 가져올 수 있어요.
              </p>
              <div className="flex flex-col sm:flex-row items-center gap-3">
                <button
                  type="button"
                  onClick={handleStartDay}
                  className="btn btn-primary flex items-center gap-2"
                >
                  <Plus className="w-4 h-4" />
                  기본 시간표로 시작
                </button>
                {copyableDays.length > 0 && (
                  <div className="relative group">
                    <button
                      type="button"
                      className="btn btn-outline flex items-center gap-2 border-amber-300 dark:border-amber-700 text-amber-700 dark:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-900/20"
                    >
                      <Copy className="w-4 h-4" />
                      다른 요일에서 가져오기
                    </button>
                    <div className="absolute top-full left-1/2 -translate-x-1/2 mt-1.5 bg-white dark:bg-surface-800 border border-surface-200 dark:border-surface-700 rounded-xl shadow-lg py-1.5 min-w-[200px] z-20 opacity-0 invisible group-hover:opacity-100 group-hover:visible transition-all duration-150">
                      {copyableDays.map(w => (
                        <button
                          key={w}
                          type="button"
                          onClick={() => handleCopyFromDay(w)}
                          className="w-full text-left px-4 py-2 text-sm text-surface-700 dark:text-surface-200 hover:bg-primary-50 dark:hover:bg-primary-900/30 hover:text-primary-700 dark:hover:text-primary-300 transition-colors flex items-center gap-2 whitespace-nowrap"
                        >
                          <span className="w-5 h-5 rounded-full bg-amber-100 dark:bg-amber-900/40 text-amber-600 dark:text-amber-400 flex items-center justify-center text-xs font-bold shrink-0">{WEEKDAY_LABELS[w]}</span>
                          {weekdaySlots[w]!.length}개 항목
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>
          ) : (
            <>
              {/* 요일별 모드: 해당 요일 데이터가 있는 경우 안내 */}
              {mode === 'perday' && (
                <div className="flex items-center justify-between mb-3 px-3 py-2 bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800/50 rounded-lg">
                  <span className="text-sm text-amber-800 dark:text-amber-200">
                    {WEEKDAY_LABELS[activeTab]}요일 전용 시간표
                  </span>
                  <div className="flex items-center gap-1">
                    {copyableDays.length > 0 && (
                      <div className="relative group/copy">
                        <button
                          type="button"
                          className="text-xs flex items-center gap-1 px-2 py-1 rounded-md text-amber-700 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-900/40 transition-colors"
                          title="다른 요일의 일정을 현재 요일에 덮어씁니다."
                        >
                          <Copy className="w-3 h-3" />
                          일정 가져오기
                        </button>
                        <div className="absolute top-full right-0 mt-1 bg-white dark:bg-surface-800 border border-surface-200 dark:border-surface-700 rounded-xl shadow-lg py-1.5 min-w-[200px] z-20 opacity-0 invisible group-hover/copy:opacity-100 group-hover/copy:visible transition-all duration-150">
                          {copyableDays.map(w => (
                            <button
                              key={w}
                              type="button"
                              onClick={() => handleCopyFromDay(w)}
                              className="w-full text-left px-4 py-2 text-sm text-surface-700 dark:text-surface-200 hover:bg-primary-50 dark:hover:bg-primary-900/30 hover:text-primary-700 dark:hover:text-primary-300 transition-colors flex items-center gap-2 whitespace-nowrap"
                            >
                              <span className="w-5 h-5 rounded-full bg-amber-100 dark:bg-amber-900/40 text-amber-600 dark:text-amber-400 flex items-center justify-center text-xs font-bold shrink-0">{WEEKDAY_LABELS[w]}</span>
                              {weekdaySlots[w]!.length}개 항목
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                    <button
                      type="button"
                      onClick={handleResetDay}
                      className="text-xs flex items-center gap-1 px-2 py-1 rounded-md text-amber-700 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-900/40 transition-colors"
                      title="이 요일 시간표를 삭제합니다."
                    >
                      <RotateCcw className="w-3 h-3" />
                      이 요일 삭제
                    </button>
                  </div>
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
            {mode === 'common'
              ? '모든 요일에 공통 시간표가 적용됩니다.'
              : weekdaysWithData.length > 0
                ? `설정된 요일: ${weekdaysWithData.map(w => WEEKDAY_LABELS[w]).join(', ')}`
                : '요일 시간표를 최소 1개 설정해주세요.'}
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
