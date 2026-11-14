import { useState } from 'react';
import { format } from 'date-fns';
import toast from '../../lib/toast';
import { useAuth } from '../useAuth';
import { useConfirmStore } from '../../store/useConfirmStore';
import { replaceGroupActivityPlansBatch, upsertCommonSlotActivityPlansBatch } from '../../lib/firestore/activityPlans';
import { enrichPlanCategory, buildProgramCategoryMap } from '../../lib/activityPlanProgramCategory';
import { logger } from '../../lib/logger';
import { formatGroupLabel } from '../../lib/groupLabel';
import type { ActivityPlan, ActivityPlanFormData, TimeSlot } from '../../types/activityPlan';
import type { DailyPlanTemplate } from '../../types/dailyPlanTemplate';
import { getSlotsForDate } from '../../types/dailyPlanTemplate';
import type { ClassMatching } from '../../types/classMatching';
import type { BeneficiaryMonthlyActivity } from '../../types/beneficiaryMonthlyActivity';
import type { GroupCustomSlot } from '../../components/admin/ActivityPlan/ActivityPlanGroupModal';

/** 그룹 모달의 임의 슬롯 행 id 생성 */
const genCustomSlotId = () => Math.random().toString(36).substring(2, 9);

/**
 * useGroupPlanModals — 반(그룹) 일정 모달 + 공통 일정 모달 상태와 저장/초기화
 * (useActivityPlanManager 의 서브훅)
 *
 * 계획틀(dailyPlanTemplate) 슬롯 채우기, 계획틀 밖 임의 슬롯 시드/저장,
 * 반 전체 교체 저장(replaceGroupActivityPlansBatch), 공통 슬롯 upsert 를 담당한다.
 * 개별 일정 모달과의 상호 배타(반 모달 진입 시 개별 모달 닫기)는 조합 루트가 담당한다.
 */
export function useGroupPlanModals(params: {
  plans: ActivityPlan[];
  classMatchings: ClassMatching[];
  beneficiaryActivities: BeneficiaryMonthlyActivity[];
  dailyPlanTemplatesData: DailyPlanTemplate[];
  programCategoryMap: ReturnType<typeof buildProgramCategoryMap>;
  refetchDates: (dates: (string | undefined)[]) => Promise<void>;
  checkAndSubmit: (plansToCheck: ActivityPlanFormData[], executeSubmit: () => Promise<void>) => void;
}) {
  const {
    plans, classMatchings, beneficiaryActivities, dailyPlanTemplatesData,
    programCategoryMap, refetchDates, checkAndSubmit,
  } = params;
  const { userData } = useAuth();
  const confirm = useConfirmStore(state => state.confirm);

  const [isGroupModalOpen, setIsGroupModalOpen] = useState(false);
  const [isGroupEditing, setIsGroupEditing] = useState(false);
  const [selectedGroupModal, setSelectedGroupModal] = useState<{date: Date, group: string} | null>(null);
  const [groupFormData, setGroupFormData] = useState<Record<string, Record<string, string>>>({});
  // 계획틀에 없는 요일/추가 시간대에 입력하는 임의 슬롯 (tmplId 별). 자체 시작·종료 시간 보유.
  const [groupCustomSlots, setGroupCustomSlots] = useState<Record<string, GroupCustomSlot[]>>({});

  const [isCommonModalOpen, setIsCommonModalOpen] = useState(false);

  const handleGroupClick = (e: React.MouseEvent, date: Date, group: string) => {
    e.stopPropagation();
    const dateStr = format(date, 'yyyy-MM-dd');
    const dayPlans = plans.filter(p => p.date === dateStr && p.group === group);
    const initData: Record<string, Record<string, string>> = {};
    const groupMembers = classMatchings.filter(m => m.group === group);
    const usedTemplateIds = new Set<string>();

    groupMembers.forEach(m => {
      const act = beneficiaryActivities.find(a => a.beneficiaryId === m.beneficiaryId);
      if (act?.dailyPlanTemplateId) usedTemplateIds.add(act.dailyPlanTemplateId);
    });

    const initCustom: Record<string, GroupCustomSlot[]> = {};
    usedTemplateIds.forEach(tmplId => {
      const tmpl = dailyPlanTemplatesData.find(t => t.id === tmplId);
      if (!tmpl) return;
      // members/firstBenId은 슬롯과 무관하게 동일 → 템플릿당 1회만 계산
      const members = groupMembers.filter(m => {
        const act = beneficiaryActivities.find(a => a.beneficiaryId === m.beneficiaryId);
        return act?.dailyPlanTemplateId === tmplId;
      });
      const firstBenId = members[0]?.beneficiaryId;
      const slots = getSlotsForDate(tmpl, date);
      const slotNames = new Set(slots.map(s => s.name));
      initData[tmplId] = {};
      slots.forEach(slot => {
        const p = dayPlans.find(x => x.timeSlot === slot.name && x.beneficiaryId === firstBenId);
        initData[tmplId][slot.name] = p?.program || '';
      });
      // 템플릿 밖 슬롯에 이미 저장된 계획을 임의 슬롯으로 시드한다.
      // (replaceGroupActivityPlansBatch가 날짜+반 전체를 교체하므로, 시드하지 않으면 저장 시 사라진다)
      initCustom[tmplId] = dayPlans
        .filter(x => x.beneficiaryId === firstBenId && x.timeSlot && !slotNames.has(x.timeSlot) && (x.program || x.planTitle))
        .map(x => ({
          id: genCustomSlotId(),
          name: x.timeSlot as string,
          startTime: x.startTime || '',
          endTime: x.endTime || '',
          program: x.program || x.planTitle || '',
        }));
    });

    setSelectedGroupModal({ date, group });
    setGroupFormData(initData);
    setGroupCustomSlots(initCustom);
    setIsGroupModalOpen(true);
    setIsGroupEditing(false);
  };

  const handleGroupClear = async () => {
    if (!selectedGroupModal || !userData?.organizationId || !userData?.id) return;
    const dateStr = format(selectedGroupModal.date, 'yyyy-MM-dd');
    const group = selectedGroupModal.group;
    const ok = await confirm({
      title: '일정 초기화',
      message: `${dateStr} ${formatGroupLabel(group)}의 모든 일정을 초기화하시겠습니까?`,
      confirmText: '초기화',
      confirmColor: 'danger',
    });
    if (!ok) return;

    try {
      await replaceGroupActivityPlansBatch(userData.organizationId, dateStr, group, [], userData.id);
      toast.success('일정이 초기화되었습니다.');
      setGroupFormData({});
      setGroupCustomSlots({});
      setIsGroupEditing(false);
      refetchDates([dateStr]);
    } catch (err) {
      console.error('Group clear error:', err);
      toast.error('일정 초기화 중 오류가 발생했습니다.');
    }
  };

  const handleGroupSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedGroupModal || !userData?.organizationId || !userData?.id) return;
    const dateStr = format(selectedGroupModal.date, 'yyyy-MM-dd');
    const group = selectedGroupModal.group;
    const newPlans: ActivityPlanFormData[] = [];
    const groupMembers = classMatchings.filter(m => m.group === group);

    Object.entries(groupFormData).forEach(([tmplId, slotMap]) => {
      const tmpl = dailyPlanTemplatesData.find(t => t.id === tmplId);
      if (!tmpl) return;
      const members = groupMembers.filter(m => {
        const act = beneficiaryActivities.find(a => a.beneficiaryId === m.beneficiaryId);
        return act?.dailyPlanTemplateId === tmplId;
      });
      // 슬롯 목록은 멤버와 무관 → 템플릿당 1회만 계산
      const slots = getSlotsForDate(tmpl, dateStr);
      members.forEach(m => {
        slots.forEach(slot => {
          const program = slotMap[slot.name];
          if (program && program.trim()) {
            newPlans.push({ date: dateStr, group, beneficiaryId: m.beneficiaryId, timeSlot: slot.name as TimeSlot, program: program.trim() });
          }
        });
      });
    });

    // 임의 슬롯(계획틀에 없는 요일/추가 시간대): 자체 시작·종료 시간을 가진 계획으로 저장
    Object.entries(groupCustomSlots).forEach(([tmplId, customs]) => {
      const tmpl = dailyPlanTemplatesData.find(t => t.id === tmplId);
      if (!tmpl) return;
      const members = groupMembers.filter(m => {
        const act = beneficiaryActivities.find(a => a.beneficiaryId === m.beneficiaryId);
        return act?.dailyPlanTemplateId === tmplId;
      });
      members.forEach(m => {
        customs.forEach(cs => {
          const name = cs.name.trim();
          const program = cs.program.trim();
          if (name && program && cs.startTime && cs.endTime) {
            newPlans.push({
              date: dateStr, group, beneficiaryId: m.beneficiaryId,
              timeSlot: name as TimeSlot, program,
              startTime: cs.startTime, endTime: cs.endTime,
            });
          }
        });
      });
    });

    // 저장 직전 각 계획에 프로그램 대분류/중분류를 denormalize (삭제 후 복원용)
    const plansToSave = newPlans.map(p => enrichPlanCategory(p, programCategoryMap));

    const exec = async () => {
      try {
        await replaceGroupActivityPlansBatch(userData.organizationId!, dateStr, group, plansToSave, userData.id!);
        toast.success(group + '반 일정이 저장되었습니다.');
        setIsGroupEditing(false);
        refetchDates([dateStr]);
      } catch (err) {
        logger.error(err);
        toast.error('일정 저장에 실패했습니다.');
      }
    };
    checkAndSubmit(plansToSave, exec);
  };

  const handleCommonInputSubmit = async (date: Date, templateId: string, timeSlots: string[], program: string) => {
    if (!userData?.organizationId || !userData?.id) return;
    const dateStr = format(date, 'yyyy-MM-dd');

    // 선택된 템플릿에 해당하는 당사자만 필터링
    const targetMatchings = classMatchings.filter(m => {
      const act = beneficiaryActivities.find(a => a.beneficiaryId === m.beneficiaryId);
      return act?.dailyPlanTemplateId === templateId;
    });

    if (targetMatchings.length === 0) {
      toast.error('선택한 하루 계획틀이 적용된 당사자가 없습니다.');
      setIsCommonModalOpen(false);
      return;
    }

    const commonCategory = programCategoryMap.get(program);
    const exec = async () => {
      try {
        await upsertCommonSlotActivityPlansBatch(
          userData.organizationId!,
          dateStr,
          timeSlots,
          program,
          userData.id!,
          targetMatchings.map(m => ({ group: m.group, beneficiaryId: m.beneficiaryId })),
          commonCategory ? { programMainCategory: commonCategory.main, programMidCategory: commonCategory.mid || null } : undefined
        );
        toast.success(`${dateStr}의 ${timeSlots.length}개 슬롯에 일정이 공통 적용되었습니다.`);
        setIsCommonModalOpen(false);
        refetchDates([dateStr]);
      } catch (err) {
        logger.error(err);
        toast.error('공통 일정 적용에 실패했습니다.');
      }
    };

    // program 이름 검증을 위해 임시 객체를 만들어 전달 (공통 일정은 1개 프로그램만 사용)
    const tempPlan: ActivityPlanFormData = {
      date: dateStr,
      program: program || '',
      group: null,
      dailyPlanTemplateLabel: null,
      programId: null,
      timeSlot: null,
      staffUid: null,
      beneficiaryId: null,
      startTime: null,
      endTime: null,
      activityType: null,
      clientId: null,
      clientName: null,
      status: 'planned',
      programCategory: null,
      substituteStaffUid: null,
      substituteStaffName: null,
      recordDetail: null,
      note: null,
      planTitle: null,
    };
    checkAndSubmit([tempPlan], exec);
  };

  return {
    isGroupModalOpen, setIsGroupModalOpen,
    isGroupEditing, setIsGroupEditing,
    selectedGroupModal, setSelectedGroupModal,
    groupFormData, setGroupFormData,
    groupCustomSlots, setGroupCustomSlots,
    isCommonModalOpen, setIsCommonModalOpen,
    handleGroupClick, handleGroupClear, handleGroupSubmit, handleCommonInputSubmit,
  };
}
