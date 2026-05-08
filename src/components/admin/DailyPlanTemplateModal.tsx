import React, { useState, useEffect } from 'react';
import { X, Plus, Trash2, ArrowUp, ArrowDown, Save, Clock } from 'lucide-react';
import toast from 'react-hot-toast';
import { logger } from '../../lib/logger';
import ErrorBoundary from '../common/ErrorBoundary';

export interface DailyPlanTemplateItem {
  id: string;
  name: string;
  startTime: string;
  endTime: string;
  placeholderText?: string;
}

interface DailyPlanTemplateModalProps {
  isOpen: boolean;
  onClose: () => void;
  templates: DailyPlanTemplateItem[];
  onSave: (newTemplates: DailyPlanTemplateItem[]) => Promise<void>;
}

const generateId = () => Math.random().toString(36).substring(2, 9);

function DailyPlanTemplateModal({ isOpen, onClose, templates, onSave }: DailyPlanTemplateModalProps) {
  const [localTemplates, setLocalTemplates] = useState<DailyPlanTemplateItem[]>([]);
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setLocalTemplates(templates.length > 0 ? [...templates] : [
        { id: generateId(), name: '', placeholderText: '오전송영', startTime: '09:00', endTime: '09:30' },
        { id: generateId(), name: '', placeholderText: '오전', startTime: '09:30', endTime: '12:00' },
        { id: generateId(), name: '', placeholderText: '점심', startTime: '12:00', endTime: '13:00' },
        { id: generateId(), name: '', placeholderText: '오후1', startTime: '13:00', endTime: '15:00' },
        { id: generateId(), name: '', placeholderText: '오후2', startTime: '15:00', endTime: '17:30' },
        { id: generateId(), name: '', placeholderText: '오후송영', startTime: '17:30', endTime: '18:00' },
      ]);
    }
  }, [isOpen, templates]);

  if (!isOpen) return null;

  const handleAdd = () => {
    setLocalTemplates([...localTemplates, { id: generateId(), name: '', startTime: '09:00', endTime: '10:00' }]);
  };

  const handleRemove = (id: string) => {
    setLocalTemplates(localTemplates.filter(t => t.id !== id));
  };

  const handleChange = (index: number, field: keyof DailyPlanTemplateItem, value: string) => {
    const newTemplates = [...localTemplates];
    newTemplates[index] = { ...newTemplates[index], [field]: value };
    
    // 시간 연속성 보장 로직
    if (field === 'endTime' && index < newTemplates.length - 1) {
      newTemplates[index + 1] = { ...newTemplates[index + 1], startTime: value };
    } else if (field === 'startTime' && index > 0) {
      newTemplates[index - 1] = { ...newTemplates[index - 1], endTime: value };
    }

    setLocalTemplates(newTemplates);
  };

  const handleMoveUp = (index: number) => {
    if (index === 0) return;
    const newTemplates = [...localTemplates];
    [newTemplates[index - 1], newTemplates[index]] = [newTemplates[index], newTemplates[index - 1]];
    setLocalTemplates(newTemplates);
  };

  const handleMoveDown = (index: number) => {
    if (index === localTemplates.length - 1) return;
    const newTemplates = [...localTemplates];
    [newTemplates[index + 1], newTemplates[index]] = [newTemplates[index], newTemplates[index + 1]];
    setLocalTemplates(newTemplates);
  };

  const handleSave = async () => {
    // 빈 이름은 placeholderText로 대체하고, Firebase 오류를 막기 위해 명시적인 속성만 반환
    const templatesToSave = localTemplates.map(t => {
      const savedName = t.name.trim() === '' && t.placeholderText ? t.placeholderText : t.name.trim();
      return {
        id: t.id,
        name: savedName,
        startTime: t.startTime,
        endTime: t.endTime,
      };
    });

    // Validation
    const validTemplates = templatesToSave.filter(t => t.name !== '');
    if (validTemplates.length === 0) {
      toast.error('최소 1개 이상의 항목명을 입력해주세요. (빈 칸은 저장되지 않습니다)');
      return;
    }
    
    const hasEmptyTime = validTemplates.some(t => !t.startTime || !t.endTime);
    if (hasEmptyTime) {
      toast.error('모든 항목의 시작 시간과 종료 시간을 입력해주세요.');
      return;
    }

    try {
      setIsSaving(true);
      await onSave(validTemplates);
      toast.success('하루 계획틀이 저장되었습니다.');
      onClose();
    } catch (error) {
      { logger.error(error); toast.error('오류가 발생했습니다.'); };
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
            <p className="text-sm text-surface-500 mt-1">우리 기관만의 시간표(항목, 시간)를 자유롭게 설정하세요.</p>
          </div>
          <button
            onClick={onClose}
            className="text-surface-400 hover:text-surface-600 bg-surface-50 hover:bg-surface-100 dark:bg-surface-800 dark:hover:bg-surface-700 p-1.5 rounded-lg transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content */}
        <div className="p-6 overflow-y-auto flex-1">
          <div className="space-y-3">
            {localTemplates.length > 0 && (
              <div className="hidden sm:flex items-center gap-3 px-3 pb-1">
                <div className="w-6 shrink-0"></div>{/* 화살표 버튼 공간 확보 */}
                <div className="flex-1 grid grid-cols-3 gap-3">
                  <div className="text-xs font-semibold text-surface-500 px-1">항목명</div>
                  <div className="text-xs font-semibold text-surface-500 px-1">시작 시간</div>
                  <div className="text-xs font-semibold text-surface-500 px-1">종료 시간</div>
                </div>
                <div className="w-9 shrink-0"></div>{/* 쓰레기통 버튼 공간 확보 */}
              </div>
            )}
            {localTemplates.map((template, index) => (
              <div key={template.id} className="flex items-center gap-3 bg-surface-50 dark:bg-surface-800/50 p-3 rounded-xl border border-surface-200 dark:border-surface-700">
                <div className="flex flex-col gap-1 shrink-0">
                  <button type="button" onClick={() => handleMoveUp(index)} disabled={index === 0} className="p-1 text-surface-400 hover:text-surface-600 disabled:opacity-30 disabled:hover:text-surface-400 transition-colors">
                    <ArrowUp className="w-4 h-4" />
                  </button>
                  <button type="button" onClick={() => handleMoveDown(index)} disabled={index === localTemplates.length - 1} className="p-1 text-surface-400 hover:text-surface-600 disabled:opacity-30 disabled:hover:text-surface-400 transition-colors">
                    <ArrowDown className="w-4 h-4" />
                  </button>
                </div>
                
                <div className="flex-1 grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <input
                      type="text"
                      className="input w-full text-sm py-2 bg-white dark:bg-surface-900"
                      placeholder={template.placeholderText || "항목명 (예: 오전)"}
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
            
            {localTemplates.length === 0 && (
              <div className="text-center py-8 text-surface-500 dark:text-surface-400">
                등록된 하루 계획틀 항목이 없습니다. 항목을 추가해주세요.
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
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-surface-200 dark:border-surface-800 bg-surface-50 dark:bg-surface-900/50 flex justify-end gap-3 sticky bottom-0 z-10">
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
                <span className="w-4 h-4 border-2 border-white/20 border-t-white rounded-full animate-spin"></span>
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
  );
}


export default function DailyPlanTemplateModalWrapped(props: Parameters<typeof DailyPlanTemplateModal>[0]) {
  return (
    <ErrorBoundary>
      <DailyPlanTemplateModal {...props} />
    </ErrorBoundary>
  );
}
