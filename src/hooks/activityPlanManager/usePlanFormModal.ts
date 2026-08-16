import { useState } from 'react';
import { format, parseISO } from 'date-fns';
import toast from 'react-hot-toast';
import { useAuth } from '../useAuth';
import { useConfirmStore } from '../../store/useConfirmStore';
import { addActivityPlan, updateActivityPlan, deleteActivityPlan } from '../../lib/firestore/activityPlans';
import { enrichPlanCategory, buildProgramCategoryMap } from '../../lib/activityPlanProgramCategory';
import { isBeneficiaryActiveOnDate } from '../../lib/beneficiaryUtils';
import { logger } from '../../lib/logger';
import type { ActivityPlan, ActivityPlanFormData } from '../../types/activityPlan';
import type { Beneficiary } from '../../types/beneficiary';

/**
 * usePlanFormModal — 개별(1:1/그룹 단건) 일정 모달 상태 + 등록/수정/삭제
 * (useActivityPlanManager 의 서브훅)
 *
 * 반 모달과의 상호 배타(수정 진입 시 반 모달 닫기)는 조합 루트가 담당한다.
 */
export function usePlanFormModal(params: {
  plans: ActivityPlan[];
  /** 종결일자 확인용 — 없으면 검증을 건너뛴다(테스트/부분 배선 대비). */
  beneficiaries?: Beneficiary[];
  programCategoryMap: ReturnType<typeof buildProgramCategoryMap>;
  refetchDates: (dates: (string | undefined)[]) => Promise<void>;
  checkAndSubmit: (plansToCheck: ActivityPlanFormData[], executeSubmit: () => Promise<void>) => void;
}) {
  const { plans, beneficiaries = [], programCategoryMap, refetchDates, checkAndSubmit } = params;
  const { userData } = useAuth();
  const confirm = useConfirmStore(state => state.confirm);

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [selectedDate, setSelectedDate] = useState<Date>(new Date());
  const [editingId, setEditingId] = useState<string | null>(null);
  const [planType, setPlanType] = useState<'1:1' | 'group'>('1:1');
  const [formData, setFormData] = useState<Partial<ActivityPlanFormData>>({
    date: format(new Date(), 'yyyy-MM-dd'),
    activityType: '신체활동지원',
    startTime: '09:00',
    endTime: '12:00',
    beneficiaryId: '',
    staffUid: '',
    group: '',
    program: '',
    timeSlot: '오전',
  });

  const handleEditPlan = (e: React.MouseEvent, plan: ActivityPlan) => {
    e.stopPropagation();
    setSelectedDate(parseISO(plan.date));
    setEditingId(plan.id);
    setPlanType(plan.group ? 'group' : '1:1');
    setFormData({
      date: plan.date,
      activityType: plan.activityType || '신체활동지원',
      startTime: plan.startTime || '09:00',
      endTime: plan.endTime || '12:00',
      beneficiaryId: plan.beneficiaryId || '',
      staffUid: plan.staffUid || '',
      group: plan.group || '',
      program: plan.program || '',
      timeSlot: plan.timeSlot || '오전',
    });
    setIsModalOpen(true);
  };

  const handleDeletePlan = async (e: React.MouseEvent, id: string) => {
    e.stopPropagation();
    const ok = await confirm({
      title: '일정 삭제',
      message: '이 일정을 삭제하시겠습니까?',
      confirmText: '삭제',
      confirmColor: 'danger',
    });
    if (ok) {
      try {
        const deletedDate = plans.find(p => p.id === id)?.date;
        await deleteActivityPlan(id);
        toast.success('일정이 삭제되었습니다.');
        refetchDates([deletedDate]);
      } catch (err) {
        logger.error(err);
        toast.error('삭제에 실패했습니다.');
      }
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!userData?.organizationId || !userData?.id) return;
    if (!formData.beneficiaryId) {
      toast.error('당사자를 선택해주세요.');
      return;
    }
    if (!formData.staffUid) {
      toast.error('담당 직원을 선택해주세요.');
      return;
    }
    // 종결일자 이후 날짜에는 개인 계획을 넣을 수 없다 (달력에서 고른 날짜 기준).
    const target = beneficiaries.find(b => b.id === formData.beneficiaryId);
    if (formData.date && target && !isBeneficiaryActiveOnDate(target, formData.date)) {
      toast.error(`${target.name} 이용자는 ${target.endDate}에 종결되어 이후 날짜에는 계획을 등록할 수 없습니다.`);
      return;
    }

    try {
      const rawPlanData = { ...formData } as ActivityPlanFormData;
      if (planType === '1:1') {
        delete rawPlanData.group; delete rawPlanData.program; delete rawPlanData.timeSlot;
      } else {
        delete rawPlanData.startTime; delete rawPlanData.endTime; delete rawPlanData.activityType;
      }
      // 저장 직전 프로그램 대분류/중분류 denormalize (group 계획에서만 program 존재)
      const planData = enrichPlanCategory(rawPlanData, programCategoryMap);

      const exec = async () => {
        // 날짜를 바꿔 수정하면 원래 날짜와 새 날짜 모두 갱신해야 한다
        const originalDate = editingId ? plans.find(p => p.id === editingId)?.date : undefined;
        if (editingId) {
          await updateActivityPlan(editingId, planData);
          toast.success('일정이 수정되었습니다.');
        } else {
          await addActivityPlan(userData.organizationId!, userData.id!, planData);
          toast.success('일정이 등록되었습니다.');
        }
        setIsModalOpen(false);
        refetchDates([planData.date, originalDate]);
      };

      if (planType === 'group' && planData.program) {
        checkAndSubmit([planData], exec);
      } else {
        await exec();
      }
    } catch (err) {
      logger.error(err);
      toast.error('일정 저장에 실패했습니다.');
    }
  };

  return {
    isModalOpen, setIsModalOpen,
    selectedDate, setSelectedDate,
    editingId, setEditingId,
    planType, setPlanType,
    formData, setFormData,
    handleEditPlan, handleDeletePlan, handleSubmit,
  };
}
