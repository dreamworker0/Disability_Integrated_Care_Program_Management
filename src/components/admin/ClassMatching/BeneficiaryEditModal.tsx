import React, { useState } from 'react';
import { Edit2, X, Loader2 } from 'lucide-react';
import toast from 'react-hot-toast';
import { updateBeneficiary } from '../../../lib/firestore/beneficiaries';
import { getBeneficiaryEmoji } from '../../../lib/emojiUtils';
import type { Beneficiary, BeneficiaryFormData } from '../../../types/beneficiary';
import type { DailyPlanTemplate } from '../../../types/dailyPlanTemplate';
import { logger } from '../../../lib/logger';

export default function BeneficiaryEditModal({
  beneficiary,
  templates,
  onClose,
  onSaved,
}: {
  beneficiary: Beneficiary;
  templates: DailyPlanTemplate[];
  onClose: () => void;
  onSaved: (updated: Beneficiary) => void;
}) {
  const today = new Date().toISOString().split('T')[0];
  const [saving, setSaving] = useState(false);
  const [formData, setFormData] = useState<BeneficiaryFormData & { assignedStaffUids: string[] }>({
    name: beneficiary.name,
    birthDate: beneficiary.birthDate,
    gender: beneficiary.gender,
    allottedHours: beneficiary.allottedHours,
    disabilityType: beneficiary.disabilityType,
    group: beneficiary.group || '',
    note: beneficiary.note || '',
    registrationDate: beneficiary.registrationDate || today,
    isActive: beneficiary.isActive,
    assignedStaffUids: beneficiary.assignedStaffUids || [],
    dailyPlanTemplateId: beneficiary.dailyPlanTemplateId || '',
  });

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await updateBeneficiary(beneficiary.id, formData);
      const updated: Beneficiary = {
        ...beneficiary,
        ...formData,
        updatedAt: new Date().toISOString(),
      };
      toast.success(`${formData.name} 정보가 수정되었습니다.`);
      onSaved(updated);
    } catch (err) {
      { logger.error(err); toast.error('오류가 발생했습니다.'); };
      toast.error('저장에 실패했습니다.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="card overflow-hidden flex flex-col lg:sticky lg:top-4 max-h-[calc(100vh-2rem)] animate-fade-in">
        {/* 헤더 */}
        <div className="p-5 border-b border-surface-100 dark:border-surface-800 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-full bg-primary-50 dark:bg-primary-900/20 flex items-center justify-center text-2xl">
              {getBeneficiaryEmoji(beneficiary.id, beneficiary.gender)}
            </div>
            <div>
              <h2 className="text-lg font-bold text-surface-900 dark:text-surface-50">당사자 정보 수정</h2>
              <p className="text-xs text-surface-400 mt-0.5 flex items-center gap-1">
                <Edit2 className="w-3 h-3" /> {beneficiary.name}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="text-surface-400 hover:text-surface-600 dark:hover:text-surface-200 p-1.5 rounded-lg hover:bg-surface-100 dark:hover:bg-surface-800 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* 폼 */}
        <form onSubmit={handleSave} className="overflow-y-auto flex-1">
          <div className="p-5 space-y-4">
            {/* 이름 & 생년월일 */}
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-xs font-medium text-surface-600 dark:text-surface-400">이름 *</label>
                <input
                  required
                  type="text"
                  className="input w-full py-1.5 text-sm"
                  value={formData.name}
                  onChange={e => setFormData({ ...formData, name: e.target.value })}
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium text-surface-600 dark:text-surface-400">생년월일 *</label>
                <input
                  required
                  type="date"
                  className="input w-full py-1.5 text-sm"
                  value={formData.birthDate}
                  onChange={e => setFormData({ ...formData, birthDate: e.target.value })}
                  min="1900-01-01"
                  max={today}
                />
              </div>
            </div>

            {/* 성별 & 장애유형 */}
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-xs font-medium text-surface-600 dark:text-surface-400">성별 *</label>
                <select
                  className="input w-full py-1.5 text-sm"
                  value={formData.gender}
                  onChange={e => setFormData({ ...formData, gender: e.target.value as '남' | '여' })}
                >
                  <option value="남">남성</option>
                  <option value="여">여성</option>
                </select>
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium text-surface-600 dark:text-surface-400">장애유형 *</label>
                <select
                  className="input w-full py-1.5 text-sm"
                  value={formData.disabilityType}
                  onChange={e => setFormData({ ...formData, disabilityType: e.target.value })}
                >
                  <option value="지적">지적장애</option>
                  <option value="자폐성">자폐성장애</option>
                  <option value="지체">지체장애</option>
                  <option value="뇌병변">뇌병변장애</option>
                  <option value="기타">기타</option>
                </select>
              </div>
            </div>

            {/* 월 배정시간 & 활성 상태 */}
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-xs font-medium text-surface-600 dark:text-surface-400">월 배정시간 *</label>
                <select
                  className="input w-full py-1.5 text-sm"
                  value={formData.allottedHours}
                  onChange={e => setFormData({ ...formData, allottedHours: Number(e.target.value) as 132 | 176 })}
                >
                  <option value={132}>132시간</option>
                  <option value={176}>176시간</option>
                </select>
              </div>
              <div className="space-y-1 flex flex-col justify-end">
                <label className="flex items-center gap-2 cursor-pointer p-1.5">
                  <input
                    type="checkbox"
                    checked={formData.isActive}
                    onChange={e => setFormData({ ...formData, isActive: e.target.checked })}
                    className="w-4 h-4 text-primary-600 rounded border-surface-300"
                  />
                  <span className="text-sm font-medium text-surface-700 dark:text-surface-300">활성 상태</span>
                </label>
              </div>
            </div>

            {/* 등록일자 */}
            <div className="space-y-1">
              <label className="text-xs font-medium text-surface-600 dark:text-surface-400">등록일자 *</label>
              <input
                required
                type="date"
                className="input w-full py-1.5 text-sm"
                value={formData.registrationDate || ''}
                onChange={e => setFormData({ ...formData, registrationDate: e.target.value })}
                max={today}
              />
            </div>

            {/* 하루 계획틀 */}
            <div className="space-y-1">
              <label className="text-xs font-medium text-surface-600 dark:text-surface-400">하루 계획틀</label>
              <select
                className="input w-full py-1.5 text-sm"
                value={formData.dailyPlanTemplateId ?? ''}
                onChange={e => setFormData({ ...formData, dailyPlanTemplateId: e.target.value || undefined })}
              >
                <option value="">— 미지정 —</option>
                {templates.map(t => (
                  <option key={t.id} value={t.id}>{t.label}</option>
                ))}
              </select>
            </div>

            {/* 특이사항 */}
            <div className="space-y-1">
              <label className="text-xs font-medium text-surface-600 dark:text-surface-400">특이사항 (선택)</label>
              <textarea
                className="input w-full min-h-[72px] resize-none py-1.5 text-sm"
                value={formData.note}
                onChange={e => setFormData({ ...formData, note: e.target.value })}
                placeholder="복용 약물, 주의사항 등"
              />
            </div>
          </div>

          {/* 푸터 */}
          <div className="p-5 border-t border-surface-100 dark:border-surface-800 bg-surface-50 dark:bg-surface-800/30 flex gap-3">
            <button
              type="button"
              onClick={onClose}
              className="btn btn-outline flex-1"
              disabled={saving}
            >
              취소
            </button>
            <button
              type="submit"
              className="btn btn-primary flex-1"
              disabled={saving}
            >
              {saving ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : null}
              저장
            </button>
          </div>
        </form>
    </div>
  );
}
