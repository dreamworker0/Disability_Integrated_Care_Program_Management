import React, { useState } from 'react';
import { useTodayDashboard } from '../../hooks/useTodayDashboard';
import { useAuth } from '../../hooks/useAuth';
import { format } from 'date-fns';
import { ko } from 'date-fns/locale';
import { Clock, User, CheckCircle, PenTool, X, FileText } from 'lucide-react';
import toast from 'react-hot-toast';
import type { ActivityPlan } from '../../types/activityPlan';
import { addActivityRecord } from '../../lib/firestore/activityRecords';

export default function TodayDashboard() {
  const { isLoading, plans, beneficiaries } = useTodayDashboard();
  const { userData } = useAuth();
  const [activeModal, setActiveModal] = useState<ActivityPlan | null>(null);

  // 폼 상태
  const [recordData, setRecordData] = useState({
    bodyTemp: '',
    supportContent: '',
    notes: '',
  });

  const handleOpenModal = (plan: ActivityPlan) => {
    setActiveModal(plan);
    setRecordData({
      bodyTemp: '36.5',
      supportContent: '',
      notes: '',
    });
  };

  const handleSaveRecord = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeModal || !userData?.organizationId || !userData?.uid) return;

    try {
      const ben = beneficiaries[activeModal.beneficiaryId || ''];
      
      await addActivityRecord(userData.organizationId, userData.uid, {
        beneficiaryId: activeModal.beneficiaryId || '',
        beneficiaryName: ben?.name || '알수없음',
        date: activeModal.date,
        startTime: activeModal.startTime,
        endTime: activeModal.endTime,
        programCategory: activeModal.activityType || '신체활동지원',
        supportContent: recordData.supportContent,
        bodyTemp: recordData.bodyTemp,
        specialNote: recordData.notes,
        paymentApproved: false,
        paymentModified: false
      });
      
      toast.success('활동 일지가 저장되었습니다.');
      setActiveModal(null);
    } catch {
      toast.error('일지 저장에 실패했습니다.');
    }
  };

  if (isLoading) {
    return (
      <div className="flex justify-center items-center h-[50vh] animate-fade-in">
        <span className="animate-spin text-primary-500 text-3xl">⏳</span>
      </div>
    );
  }

  const todayStr = format(new Date(), 'yyyy년 M월 d일 (EEEE)', { locale: ko });

  return (
    <div className="space-y-6 animate-fade-in pb-20">
      <div className="flex flex-col gap-2">
        <h1 className="text-2xl font-bold text-surface-900 dark:text-surface-50 flex items-center gap-2">
          ☀️ 오늘의 활동
        </h1>
        <p className="text-sm font-medium text-surface-500 bg-surface-100 dark:bg-surface-800 dark:text-surface-300 w-fit px-3 py-1 rounded-full">
          {todayStr}
        </p>
      </div>

      {plans.length === 0 ? (
        <div className="card p-12 text-center text-surface-500 flex flex-col items-center justify-center space-y-3">
          <CheckCircle className="w-12 h-12 text-surface-300 dark:text-surface-600" />
          <p>오늘 배정된 활동 일정이 없습니다.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4">
          {plans.map(plan => {
            const ben = plan.beneficiaryId ? beneficiaries[plan.beneficiaryId] : null;
            return (
              <div key={plan.id} className="card p-5 border-l-4 border-l-primary-500 hover:shadow-md transition-shadow relative overflow-hidden group">
                <div className="absolute top-0 right-0 p-3 opacity-10">
                  <FileText className="w-24 h-24" />
                </div>
                
                <div className="flex justify-between items-start mb-4 relative z-10">
                  <div className="space-y-1">
                    <h3 className="font-bold text-lg text-surface-900 dark:text-surface-50 flex items-center gap-2">
                      {ben?.name || '당사자 미지정'}
                      {ben && <span className="text-xs font-normal bg-surface-100 text-surface-600 dark:bg-surface-800 dark:text-surface-400 px-2 py-0.5 rounded-full">{ben.disabilityType}장애</span>}
                    </h3>
                    <p className="text-primary-600 dark:text-primary-400 font-semibold text-sm">
                      {plan.activityType}
                    </p>
                  </div>
                  <div className="flex items-center gap-1 text-surface-600 dark:text-surface-400 bg-surface-50 dark:bg-surface-800 px-3 py-1.5 rounded-lg text-sm font-medium shadow-sm">
                    <Clock className="w-4 h-4 text-primary-500" />
                    <span>{plan.startTime}</span>
                    <span className="text-surface-300 mx-0.5">-</span>
                    <span>{plan.endTime}</span>
                  </div>
                </div>

                <div className="flex gap-2 mt-5 relative z-10">
                  <button className="btn bg-surface-100 hover:bg-surface-200 text-surface-700 dark:bg-surface-800 dark:hover:bg-surface-700 dark:text-surface-200 flex-1 py-3 text-sm">
                    바우처 결제 (구현 예정)
                  </button>
                  <button 
                    onClick={() => handleOpenModal(plan)}
                    className="btn btn-primary flex-1 py-3 text-sm flex items-center justify-center gap-2"
                  >
                    <PenTool className="w-4 h-4" />
                    일지 작성
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Record Modal */}
      {activeModal && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-sm animate-fade-in p-0 sm:p-4">
          <div className="bg-white dark:bg-surface-900 rounded-t-2xl sm:rounded-2xl shadow-xl w-full max-w-lg overflow-hidden flex flex-col max-h-[90vh] animate-slide-up sm:animate-none">
            <div className="p-5 border-b border-surface-100 dark:border-surface-800 flex justify-between items-center bg-surface-50/50 dark:bg-surface-800/30">
              <div>
                <h3 className="text-lg font-bold text-surface-900 dark:text-surface-50">
                  활동 일지 작성
                </h3>
                <p className="text-sm text-surface-500 dark:text-surface-400 mt-0.5">
                  {beneficiaries[activeModal.beneficiaryId || '']?.name || '미지정'} 당사자 ({activeModal.startTime} ~ {activeModal.endTime})
                </p>
              </div>
              <button onClick={() => setActiveModal(null)} className="p-2 text-surface-400 hover:text-surface-600 hover:bg-surface-100 dark:hover:bg-surface-800 rounded-lg">
                <X className="w-5 h-5" />
              </button>
            </div>
            
            <form id="record-form" onSubmit={handleSaveRecord} className="p-5 overflow-y-auto space-y-5">
              <div className="space-y-1.5">
                <label className="text-sm font-medium text-surface-700 dark:text-surface-300">
                  당사자 체온 (°C)
                </label>
                <input 
                  type="number" step="0.1" required 
                  className="input w-full bg-surface-50 dark:bg-surface-800/50"
                  value={recordData.bodyTemp}
                  onChange={e => setRecordData({...recordData, bodyTemp: e.target.value})}
                  placeholder="예: 36.5"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-sm font-medium text-surface-700 dark:text-surface-300">
                  제공 서비스 내용 *
                </label>
                <textarea 
                  required 
                  className="input w-full min-h-[120px] resize-none leading-relaxed"
                  value={recordData.supportContent}
                  onChange={e => setRecordData({...recordData, supportContent: e.target.value})}
                  placeholder="당일 활동 중 제공한 서비스 내용을 구체적으로 기입해주세요.&#10;예) 식사 보조 및 산책 30분 동행"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-sm font-medium text-surface-700 dark:text-surface-300">
                  특이사항 (건강, 심리상태 등)
                </label>
                <textarea 
                  className="input w-full min-h-[80px] resize-none"
                  value={recordData.notes}
                  onChange={e => setRecordData({...recordData, notes: e.target.value})}
                  placeholder="평소와 다른 특이사항이 있다면 작성해주세요."
                />
              </div>
            </form>

            <div className="p-5 border-t border-surface-100 dark:border-surface-800 flex justify-end gap-3 safe-area-pb">
              <button type="button" onClick={() => setActiveModal(null)} className="btn btn-outline flex-1 sm:flex-none">
                취소
              </button>
              <button type="submit" form="record-form" className="btn btn-primary flex-1 sm:flex-none">
                일지 등록 완료
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
