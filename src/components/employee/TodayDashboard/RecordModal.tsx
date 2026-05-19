import React from 'react';
import { X, Lock } from 'lucide-react';

export type ModalState = {
  mode: 'create' | 'edit';
  source: 'plan' | 'matching';
  beneficiaryId: string;
  planId?: string;
  recordId?: string;
  defaultStartTime: string;
  defaultEndTime: string;
};

export interface RecordFormData {
  bodyTemp: string;
  supportContent: string;
  notes: string;
  startTime: string;
  endTime: string;
}

interface RecordModalProps {
  activeModal: ModalState;
  onClose: () => void;
  onSave: (e: React.FormEvent) => void;
  isReadOnly: boolean;
  recordData: RecordFormData;
  setRecordData: React.Dispatch<React.SetStateAction<RecordFormData>>;
  beneficiaryName: string;
}

export default function RecordModal({
  activeModal,
  onClose,
  onSave,
  isReadOnly,
  recordData,
  setRecordData,
  beneficiaryName,
}: RecordModalProps) {
  return (
    <div className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-sm animate-fade-in p-0 sm:p-4">
      <div className="bg-white dark:bg-surface-900 rounded-t-2xl sm:rounded-2xl shadow-xl w-full sm:max-w-2xl overflow-hidden flex flex-col max-h-[90vh] animate-slide-up sm:animate-none">
        <div className="p-5 border-b border-surface-100 dark:border-surface-800 flex justify-between items-center bg-surface-50/50 dark:bg-surface-800/30 shrink-0">
          <div>
            <h3 className="text-lg font-bold text-surface-900 dark:text-surface-50">
              {isReadOnly ? '활동 일지 확인' : activeModal.mode === 'edit' ? '활동 일지 수정' : '활동 일지 작성'}
            </h3>
            <p className="text-sm text-surface-500 dark:text-surface-400 mt-0.5">
              {beneficiaryName} 당사자
            </p>
          </div>
          <button onClick={onClose} className="p-2 text-surface-400 hover:text-surface-600 hover:bg-surface-100 dark:hover:bg-surface-800 rounded-lg">
            <X className="w-5 h-5" />
          </button>
        </div>
        
        <form id="record-form" onSubmit={onSave} className="flex flex-col flex-1 min-h-0 overflow-hidden">
          <div className="p-5 flex-1 flex flex-col gap-4 overflow-y-auto min-h-0">
            {isReadOnly && (
              <div className="flex items-center gap-2 px-3 py-2 bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-700/40 rounded-xl text-sm text-amber-700 dark:text-amber-400">
                <Lock className="w-4 h-4 shrink-0" />
                <span>7일 이전 기록은 수정할 수 없습니다.</span>
              </div>
            )}

            {/* 등원 / 하원 시간 */}
            <div className="flex flex-col sm:flex-row gap-3">
              <div className="flex-1 min-w-0">
                <label className="block text-sm font-semibold text-surface-700 dark:text-surface-300 mb-1.5">
                  🚌 등원 시간
                </label>
                <input
                  type="time"
                  disabled={isReadOnly}
                  className={`input w-full ${
                    isReadOnly
                      ? 'bg-surface-100 dark:bg-surface-800 text-surface-400 cursor-not-allowed'
                      : ''
                  }`}
                  value={recordData.startTime}
                  onChange={e => !isReadOnly && setRecordData({ ...recordData, startTime: e.target.value })}
                />
              </div>
              <div className="flex-1 min-w-0">
                <label className="block text-sm font-semibold text-surface-700 dark:text-surface-300 mb-1.5">
                  🏠 하원 시간
                </label>
                <input
                  type="time"
                  disabled={isReadOnly}
                  className={`input w-full ${
                    isReadOnly
                      ? 'bg-surface-100 dark:bg-surface-800 text-surface-400 cursor-not-allowed'
                      : ''
                  }`}
                  value={recordData.endTime}
                  onChange={e => !isReadOnly && setRecordData({ ...recordData, endTime: e.target.value })}
                />
              </div>
            </div>

            {/* 활동 내용 및 관찰 기록 */}
            <div className="flex flex-col flex-1 min-h-[200px]">
              <label className="block text-sm font-semibold text-surface-700 dark:text-surface-300 mb-1.5">
                활동 내용 및 관찰 기록
              </label>
              <textarea
                readOnly={isReadOnly}
                className={`input w-full flex-1 min-h-[200px] resize-none leading-relaxed p-4 text-base ${
                  isReadOnly
                    ? 'bg-surface-100 dark:bg-surface-800 text-surface-500 dark:text-surface-400 cursor-not-allowed'
                    : 'bg-surface-50 dark:bg-surface-800/50'
                }`}
                value={recordData.supportContent}
                onChange={e => !isReadOnly && setRecordData({ ...recordData, supportContent: e.target.value })}
                placeholder={isReadOnly ? '(기록 없음)' : '당일 활동에 대한 자유로운 의견, 제공한 서비스, 당사자의 건강 및 심리상태 등 다양한 정보를 편하게 남겨주세요.'}
              />
            </div>
          </div>

          <div className="p-5 border-t border-surface-100 dark:border-surface-800 flex justify-end gap-3 safe-area-pb shrink-0 bg-white dark:bg-surface-900 mt-auto">
            <button type="button" onClick={onClose} className="btn btn-outline flex-1 sm:flex-none">
              {isReadOnly ? '닫기' : '취소'}
            </button>
            {!isReadOnly && (
              <button type="submit" className="btn btn-primary flex-1 sm:flex-none">
                {activeModal.mode === 'edit' ? '수정 저장' : '일지 등록 완료'}
              </button>
            )}
          </div>
        </form>
      </div>
    </div>
  );
}
