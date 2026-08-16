import { useState } from 'react';
import { useAuth } from './useAuth';
import { useActivityPlanData } from './activityPlanManager/useActivityPlanData';
import { useNewProgramGate } from './activityPlanManager/useNewProgramGate';
import { usePlanFormModal } from './activityPlanManager/usePlanFormModal';
import { useGroupPlanModals } from './activityPlanManager/useGroupPlanModals';
import type { ActivityPlan } from '../types/activityPlan';

/**
 * useActivityPlanManager — 활동계획 관리 화면(ActivityPlanManager)의 조합 루트
 *
 * 실제 로직은 activityPlanManager/ 서브훅 4개에 나뉘어 있다:
 * - useActivityPlanData: 데이터 로드(static/월별)·달력 뷰·필터·부분 재조회
 * - useNewProgramGate: 저장 전 신규 프로그램 확인 게이트
 * - usePlanFormModal: 개별 일정 모달 + 등록/수정/삭제
 * - useGroupPlanModals: 반(그룹)·공통 일정 모달 + 저장/초기화
 * 이 훅은 서브훅을 배선하고(모달 상호 배타 포함) 기존 반환 형태를 유지한다.
 */
export function useActivityPlanManager() {
  const { userData } = useAuth();

  const data = useActivityPlanData();

  const newProgramGate = useNewProgramGate({
    plans: data.plans,
    knownProgramNames: data.knownProgramNames,
  });

  const planModal = usePlanFormModal({
    plans: data.plans,
    beneficiaries: data.beneficiaries,
    programCategoryMap: data.programCategoryMap,
    refetchDates: data.refetchDates,
    checkAndSubmit: newProgramGate.checkAndSubmit,
  });

  const groupModals = useGroupPlanModals({
    plans: data.plans,
    classMatchings: data.classMatchings,
    beneficiaryActivities: data.beneficiaryActivities,
    dailyPlanTemplatesData: data.dailyPlanTemplatesData,
    programCategoryMap: data.programCategoryMap,
    refetchDates: data.refetchDates,
    checkAndSubmit: newProgramGate.checkAndSubmit,
  });

  // Bulk states
  const [isBulkModalOpen, setIsBulkModalOpen] = useState(false);
  const [isDirectInputModalOpen, setIsDirectInputModalOpen] = useState(false);

  // 모달 상호 배타 — 반 모달을 열면 개별 일정 모달을 닫고, 개별 수정에 진입하면 반 모달을 닫는다.
  const handleGroupClick = (e: React.MouseEvent, date: Date, group: string) => {
    planModal.setIsModalOpen(false);
    groupModals.handleGroupClick(e, date, group);
  };
  const handleEditPlan = (e: React.MouseEvent, plan: ActivityPlan) => {
    groupModals.setIsGroupModalOpen(false);
    planModal.handleEditPlan(e, plan);
  };

  return {
    userData,
    ...data,
    ...newProgramGate,
    ...planModal,
    ...groupModals,
    isBulkModalOpen, setIsBulkModalOpen,
    isDirectInputModalOpen, setIsDirectInputModalOpen,
    // 모달 상호 배타 래퍼가 서브훅의 원본 핸들러를 덮는다 (스프레드 뒤에 두어 우선)
    handleGroupClick,
    handleEditPlan,
  };
}
