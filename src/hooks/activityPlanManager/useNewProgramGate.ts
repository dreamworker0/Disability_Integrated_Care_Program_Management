import { useState } from 'react';
import { useAuth } from '../useAuth';
import type { ActivityPlan, ActivityPlanFormData } from '../../types/activityPlan';
import { resolveNewProgramDefaults } from '../../lib/activityPlanProgramCategory';

/**
 * useNewProgramGate — 계획 저장 전 '신규 프로그램' 확인 게이트
 * (useActivityPlanManager 의 서브훅)
 *
 * 저장하려는 계획들에 등록되지 않은 프로그램명이 있으면 신규 프로그램 등록 모달을
 * 먼저 띄우고 저장 콜백을 보류한다. 없으면 즉시 저장을 실행한다.
 */
export function useNewProgramGate(params: {
  plans: ActivityPlan[];
  /** 비활성 포함 전체 프로그램 이름 집합 (활성 목록을 쓰면 비활성 프로그램이 신규로 잡힘) */
  knownProgramNames: Set<string>;
}) {
  const { plans, knownProgramNames } = params;
  const { userData } = useAuth();

  const [newProgramModalOpen, setNewProgramModalOpen] = useState(false);
  const [pendingNewPrograms, setPendingNewPrograms] = useState<{ subCategory: string, mainCategory: string, midCategory: string }[]>([]);
  const [submitCallback, setSubmitCallback] = useState<(() => Promise<void>) | null>(null);

  const checkAndSubmit = (plansToCheck: ActivityPlanFormData[], executeSubmit: () => Promise<void>) => {
    if (!userData?.organizationId) return;
    const usedPrograms = Array.from(new Set(plansToCheck.map(p => p.program).filter(Boolean))) as string[];
    // 비활성 포함 전체 이름 기준으로 신규 판별 (활성 목록 programs 를 쓰면 비활성 프로그램이 신규로 잡힘)
    const newProgNames = usedPrograms.filter(p => !knownProgramNames.has(p));

    if (newProgNames.length > 0) {
      // 삭제된 프로그램이 계획에 대분류를 남겼다면 그 값으로 복원(예: 외부), 없으면 '기타'
      setPendingNewPrograms(resolveNewProgramDefaults(newProgNames, plans));
      setSubmitCallback(() => executeSubmit);
      setNewProgramModalOpen(true);
    } else {
      executeSubmit();
    }
  };

  return {
    newProgramModalOpen, setNewProgramModalOpen,
    pendingNewPrograms, setPendingNewPrograms,
    submitCallback, setSubmitCallback,
    checkAndSubmit,
  };
}
