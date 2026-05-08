import React, { useState, useEffect } from 'react';
import { useAuth } from '../../hooks/useAuth';
import { getBeneficiaries, updateBeneficiary } from '../../lib/firestore/beneficiaries';
import { getOrganizationMembers, getOrganization, updateOrganization } from '../../lib/firestore';
import { getClassMatchings, saveClassMatchings, deleteClassMatching } from '../../lib/firestore/classMatchings';
import { getDailyPlanTemplates } from '../../lib/firestore/dailyPlanTemplates';
import { getActivityPlansByDateAndGroup, replaceGroupActivityPlansBatch } from '../../lib/firestore/activityPlans';
import type { ActivityPlan } from '../../types/activityPlan';
import type { DailyPlanTemplateSlot } from '../../types/dailyPlanTemplate';
import type { Beneficiary, BeneficiaryFormData } from '../../types/beneficiary';
import type { DailyPlanTemplate } from '../../types/dailyPlanTemplate';
import type { User } from '../../types/user';
import type { Organization } from '../../types/organization';
import type { ClassMatching } from '../../types/classMatching';
import { getGroupsForYearMonth } from '../../lib/groupHistory';
import { Users, Loader2, Save, Calendar as CalendarIcon, Settings, Plus, X, UserPlus, ChevronLeft, ChevronRight, Edit2, ClipboardList } from 'lucide-react';
import toast from 'react-hot-toast';
import { getBeneficiaryEmoji } from '../../lib/emojiUtils';
import StaffMultiSelect from './ClassMatching/StaffMultiSelect';
import UnassignedChip from './ClassMatching/UnassignedChip';
import AddMemberDropdown from './ClassMatching/AddMemberDropdown';
import BeneficiaryEditModal from './ClassMatching/BeneficiaryEditModal';
import GroupActivityPlanPanel from './ClassMatching/GroupActivityPlanPanel';

export default function ClassMatchingManager() {
  const { userData } = useAuth();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [beneficiaries, setBeneficiaries] = useState<Beneficiary[]>([]);
  const [staffs, setStaffs] = useState<User[]>([]);
  const [groups, setGroups] = useState<string[]>([]);
  const [matchings, setMatchings] = useState<ClassMatching[]>([]);
  const [savedMatchings, setSavedMatchings] = useState<ClassMatching[]>([]); // 저장된 스냅샷
  const [deletedMatchingIds, setDeletedMatchingIds] = useState<string[]>([]);

  const today = new Date();
  const [selectedYear, setSelectedYear] = useState(today.getFullYear());
  const [selectedMonth, setSelectedMonth] = useState(today.getMonth() + 1);
  const yearMonth = `${selectedYear}-${String(selectedMonth).padStart(2, '0')}`;

  // Group Manager
  const [isGroupManagerOpen, setIsGroupManagerOpen] = useState(false);
  const [localGroups, setLocalGroups] = useState<string[]>([]);
  const [savingGroups, setSavingGroups] = useState(false);

  // 미배정 영역 이용자 검색
  const [unassignedSearch, setUnassignedSearch] = useState('');

  // 당사자 수정 모달
  const [editingBeneficiary, setEditingBeneficiary] = useState<Beneficiary | null>(null);
  const [templates, setTemplates] = useState<DailyPlanTemplate[]>([]);

  // 반별 일정 입력 패널
  const [selectedGroupForPlan, setSelectedGroupForPlan] = useState<string | null>(null);
  const todayStr = new Date().toISOString().split('T')[0];
  const [planDate, setPlanDate] = useState<string>(todayStr);

  const fetchData = async () => {
    if (!userData?.organizationId) return;
    setLoading(true);
    try {
      const [y, m] = yearMonth.split('-');
      let prevY = parseInt(y);
      let prevM = parseInt(m) - 1;
      if (prevM === 0) { prevY -= 1; prevM = 12; }
      const prevYearMonth = `${prevY}-${String(prevM).padStart(2, '0')}`;

      const [benData, staffData, orgData, matchingData, prevMatchingData] = await Promise.all([
        getBeneficiaries(userData.organizationId),
        getOrganizationMembers(userData.organizationId),
        getOrganization(userData.organizationId),
        getClassMatchings(userData.organizationId, yearMonth),
        getClassMatchings(userData.organizationId, prevYearMonth),
      ]);

      setBeneficiaries(benData);
      setStaffs(staffData.filter(s => s.role !== 'superAdmin' && s.status !== 'disabled') as User[]);
      if (orgData) {
        setGroups(getGroupsForYearMonth(orgData as Organization, yearMonth));
      }
      const tmplData = await getDailyPlanTemplates(userData.organizationId);
      setTemplates(tmplData);

      const activeBeneficiaries = benData.filter(b => {
        if (!b.isActive) return false;
        if (!b.registrationDate) return true;
        return b.registrationDate.substring(0, 7) <= yearMonth;
      });

      const allMatchings = activeBeneficiaries.map(ben => {
        const existing = matchingData.find(m => m.beneficiaryId === ben.id);
        if (existing) return existing;
        const prev = prevMatchingData.find(m => m.beneficiaryId === ben.id);
        if (prev) return { ...prev, id: `temp-${Date.now()}-${ben.id}-${Math.random().toString(36).substring(2,9)}`, yearMonth, createdAt: new Date().toISOString().split('T')[0] } as ClassMatching;
        return { id: `temp-${Date.now()}-${ben.id}-${Math.random().toString(36).substring(2,9)}`, organizationId: userData.organizationId, yearMonth, group: '', beneficiaryId: ben.id, staffId: '', reasonForReducedHours: '', authorName: userData.name || userData.email || '', createdAt: new Date().toISOString().split('T')[0] } as ClassMatching;
      });

      const inactiveMatchings = matchingData.filter(m => {
        if (activeBeneficiaries.some(b => b.id === m.beneficiaryId)) return false;
        const ben = benData.find(b => b.id === m.beneficiaryId);
        if (ben && ben.registrationDate && ben.registrationDate.substring(0, 7) > yearMonth) return false;
        return true;
      });

      const finalMatchings = [...allMatchings, ...inactiveMatchings];
      setMatchings(finalMatchings);
      setSavedMatchings(JSON.parse(JSON.stringify(finalMatchings))); // 깊은 복사 스냅샷
      setDeletedMatchingIds([]);
    } catch (error) {
      console.error(error);
      toast.error('데이터를 불러오는데 실패했습니다.');
    } finally {
      setLoading(false);
    }
  };

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { fetchData();   }, [userData?.organizationId, yearMonth]);

  const handleSaveGroups = async () => {
    if (!userData?.organizationId) return;
    setSavingGroups(true);
    try {
      const newGroups = localGroups.map(g => g.trim()).filter(Boolean);
      const orgData = await getOrganization(userData.organizationId) as Organization;
      const history = orgData?.groupHistory || [];
      const existingIdx = history.findIndex(h => h.yearMonth === yearMonth);
      const newHistory = [...history];
      
      // 최초 저장 시, 기존 반 설정값을 이전 달력의 이력으로 보존
      if (history.length === 0 && orgData?.beneficiaryGroups) {
        const [y, m] = yearMonth.split('-');
        let prevY = parseInt(y);
        let prevM = parseInt(m) - 1;
        if (prevM === 0) { prevY -= 1; prevM = 12; }
        const prevYearMonth = `${prevY}-${String(prevM).padStart(2, '0')}`;
        
        newHistory.push({ yearMonth: prevYearMonth, groups: orgData.beneficiaryGroups });
      }

      if (existingIdx >= 0) {
        newHistory[existingIdx] = { yearMonth, groups: newGroups };
      } else {
        newHistory.push({ yearMonth, groups: newGroups });
      }

      // 내림차순 정렬
      newHistory.sort((a, b) => b.yearMonth.localeCompare(a.yearMonth));

      await updateOrganization(userData.organizationId, { 
        beneficiaryGroups: newGroups,
        groupHistory: newHistory
      });
      
      setGroups(newGroups);
      setIsGroupManagerOpen(false);
      toast.success('반 목록이 저장되었습니다.');
    } catch { toast.error('저장에 실패했습니다.'); }
    finally { setSavingGroups(false); }
  };

  const handleSaveAll = async () => {
    if (!userData?.organizationId) return;
    setSaving(true);
    try {
      for (const delId of deletedMatchingIds) await deleteClassMatching(delId);
      const toSave = matchings.map(m => m.id.startsWith('temp-') ? { ...m, id: '' } : m);
      await saveClassMatchings(userData.organizationId, toSave);
      toast.success('저장되었습니다.');
      fetchData(); // fetchData 내부에서 savedMatchings도 갱신됨
    } catch { toast.error('저장에 실패했습니다.'); }
    finally { setSaving(false); }
  };

  const getGroupStaffIds = (group: string): string[] => {
    const m = matchings.find(m2 => m2.group === group);
    if (!m) return [];
    if (m.staffIds && m.staffIds.length > 0) return m.staffIds;
    if (m.staffId) return [m.staffId];
    return [];
  };

  // 이용자를 특정 반에 배정
  const assignToGroup = (beneficiaryId: string, group: string) => {
    const staffIds = getGroupStaffIds(group);
    const staffId = staffIds[0] || '';
    setMatchings(prev => prev.map(m => m.beneficiaryId === beneficiaryId ? { ...m, group, staffIds, staffId } : m));
  };

  // 이용자를 반에서 제거 (미배정으로)
  const removeFromGroup = (beneficiaryId: string) => {
    setMatchings(prev => prev.map(m => m.beneficiaryId === beneficiaryId ? { ...m, group: '', staffId: '', staffIds: [] } : m));
  };

  // 반의 담당 인력(복수) 변경
  const setGroupStaffs = (group: string, newStaffIds: string[]) => {
    const staffId = newStaffIds[0] || '';
    setMatchings(prev => prev.map(m => m.group === group ? { ...m, staffIds: newStaffIds, staffId } : m));
  };

  const getBeneficiaryName = (id: string) => beneficiaries.find(b => b.id === id)?.name || id;

  const prevMonth = () => { if (selectedMonth === 1) { setSelectedYear(y => y - 1); setSelectedMonth(12); } else setSelectedMonth(m => m - 1); };
  const nextMonth = () => { if (selectedMonth === 12) { setSelectedYear(y => y + 1); setSelectedMonth(1); } else setSelectedMonth(m => m + 1); };

  const unassigned = matchings.filter(m => !m.group);
  const filteredUnassigned = unassigned.filter(m => getBeneficiaryName(m.beneficiaryId).includes(unassignedSearch));

  // 현재 상태와 저장된 스냅샷 비교 → 미저장 변경 감지
  const isDirty = (() => {
    if (deletedMatchingIds.length > 0) return true;
    if (matchings.length !== savedMatchings.length) return true;
    const toKey = (m: ClassMatching) => JSON.stringify({
      id: m.id.startsWith('temp-') ? '__new__' : m.id,
      beneficiaryId: m.beneficiaryId,
      group: m.group,
      staffId: m.staffId,
      staffIds: [...(m.staffIds ?? [])].sort(),
    });
    const currentKeys = new Set(matchings.map(toKey));
    const savedKeys = new Set(savedMatchings.map(toKey));
    if (currentKeys.size !== savedKeys.size) return true;
    for (const k of currentKeys) if (!savedKeys.has(k)) return true;
    return false;
  })();

  return (
    <div className="space-y-5 animate-fade-in pb-20">
      {/* 헤더 */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
        <div>
          <h1 className="text-2xl font-bold text-surface-900 dark:text-surface-50 flex items-center gap-2">
            <Users className="w-6 h-6 text-primary-500" />
            반별 매칭2
          </h1>
          <div className="flex items-center gap-2 mt-1 flex-wrap">
            <p className="text-surface-500 dark:text-surface-400">카드 형태로 반을 구성하고 이용자를 배정합니다.</p>
            {isDirty && (
              <span className="text-xs text-orange-500 dark:text-orange-400 font-medium whitespace-nowrap">● 미저장 변경 있음</span>
            )}
          </div>
        </div>
        <div className="flex gap-2 w-full sm:w-auto items-center shrink-0">
          <button onClick={() => { setLocalGroups([...groups]); setIsGroupManagerOpen(true); }} className="btn btn-outline flex-1 sm:flex-none shadow-sm">
            <Settings className="w-4 h-4 mr-2" /> 반 관리
          </button>
          <button
            onClick={handleSaveAll}
            disabled={saving}
            className={`btn flex-1 sm:flex-none shadow-sm ${
              isDirty ? 'btn-primary' : 'btn-outline'
            }`}
          >
            {saving ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <Save className="w-4 h-4 mr-2" />}
            저장
          </button>
        </div>
      </div>

      {/* 월 네비게이션 */}
      <div className="card p-3 flex items-center gap-3">
        <button onClick={prevMonth} className="btn-icon bg-surface-100 hover:bg-surface-200 dark:bg-surface-800 dark:hover:bg-surface-700">
          <ChevronLeft className="w-5 h-5" />
        </button>
        <div className="flex items-center gap-2 font-bold text-lg text-surface-900 dark:text-surface-50 min-w-[130px] justify-center">
          <CalendarIcon className="w-5 h-5 text-primary-500" />
          {selectedYear}년 {selectedMonth}월
        </div>
        <button onClick={nextMonth} className="btn-icon bg-surface-100 hover:bg-surface-200 dark:bg-surface-800 dark:hover:bg-surface-700">
          <ChevronRight className="w-5 h-5" />
        </button>
        {isDirty && (
          <span className="text-xs bg-orange-100 text-orange-600 dark:bg-orange-900/30 dark:text-orange-400 px-2.5 py-1 rounded-full font-medium whitespace-nowrap">미저장</span>
        )}
      </div>

      {loading ? (
        <div className="flex justify-center p-16">
          <Loader2 className="w-8 h-8 animate-spin text-primary-500" />
        </div>
      ) : (
        <div className="flex flex-col lg:flex-row gap-5 items-start">
          {/* 왼쪽: 반 카드 그리드 */}
          <div className="flex-1 min-w-0">
            {groups.length === 0 ? (
              <div className="card p-12 text-center">
                <Users className="w-12 h-12 text-surface-300 dark:text-surface-600 mx-auto mb-3" />
                <p className="text-surface-500 dark:text-surface-400 font-medium">등록된 반이 없습니다.</p>
                <p className="text-sm text-surface-400 dark:text-surface-500 mt-1">상단 "반 관리" 버튼으로 반을 먼저 추가해 주세요.</p>
                <button onClick={() => { setLocalGroups([]); setIsGroupManagerOpen(true); }} className="btn btn-primary mt-4 mx-auto">
                  <Plus className="w-4 h-4 mr-2" /> 반 추가하기
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                {groups.map(group => {
                  const groupMembers = matchings.filter(m => m.group === group);
                  return (
                    <div key={group} className="card flex flex-col" style={{overflow: 'visible'}}>
                      {/* 카드 헤더 */}
                      <div
                        className="px-4 py-3 bg-primary-50 dark:bg-primary-900/20 border-b border-primary-100 dark:border-primary-800/30 flex items-center justify-between cursor-pointer hover:bg-primary-100 dark:hover:bg-primary-900/30 transition-colors"
                        onClick={() => { setSelectedGroupForPlan(group); setEditingBeneficiary(null); }}
                        title={`${group} 일정 입력`}
                      >
                        <div className="flex items-center gap-2">
                          <div className="w-7 h-7 rounded-lg bg-primary-500 flex items-center justify-center text-white text-xs font-bold">
                            {group.charAt(0)}
                          </div>
                          <h3 className="font-bold text-surface-900 dark:text-surface-50">{group}</h3>
                          <span className="text-xs bg-primary-100 dark:bg-primary-900/40 text-primary-600 dark:text-primary-400 px-2 py-0.5 rounded-full">
                            {groupMembers.length}명
                          </span>
                        </div>
                        <ClipboardList className="w-4 h-4 text-primary-400 opacity-60 group-hover:opacity-100" />
                      </div>

                      {/* 이용자 칩 목록 */}
                      <div className="p-3 flex-1">
                        {groupMembers.length === 0 ? (
                          <div className="flex flex-col items-center justify-center py-6 text-surface-400 dark:text-surface-600">
                            <UserPlus className="w-6 h-6 mb-1.5 opacity-50" />
                            <p className="text-xs">아래 미배정 목록에서 추가하세요</p>
                          </div>
                        ) : (
                          <div className="flex flex-wrap gap-1.5">
                            {groupMembers.map(m => {
                              const ben = beneficiaries.find(b => b.id === m.beneficiaryId);
                              const emoji = ben ? getBeneficiaryEmoji(ben.id, ben.gender) : '👤';
                              return (
                                <span key={m.id} className="inline-flex items-center gap-1 pl-1.5 pr-1.5 py-1 bg-white dark:bg-surface-800 border border-surface-200 dark:border-surface-700 rounded-full text-sm text-surface-800 dark:text-surface-200 shadow-sm group">
                                  <button
                                    onClick={() => ben && setEditingBeneficiary(ben)}
                                    className="flex items-center gap-1 hover:text-primary-600 dark:hover:text-primary-400 transition-colors pl-1"
                                    title="당사자 정보 수정"
                                  >
                                    <span className="text-base leading-none">{emoji}</span>
                                    {getBeneficiaryName(m.beneficiaryId)}
                                  </button>
                                <button
                                  onClick={() => removeFromGroup(m.beneficiaryId)}
                                  className="w-4 h-4 rounded-full flex items-center justify-center text-surface-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-900/30 transition-colors"
                                  title="배정 해제"
                                >
                                  <X className="w-3 h-3" />
                                </button>
                              </span>
                            )})}
                          </div>
                        )}
                      </div>

                      {/* 미배정 이용자 추가 드롭다운 */}
                      {unassigned.length > 0 && (
                        <div className="px-3 pb-3">
                          <AddMemberDropdown
                            unassigned={unassigned}
                            getBeneficiaryName={getBeneficiaryName}
                            getBeneficiaryEmoji={(id) => {
                              const b = beneficiaries.find(b => b.id === id);
                              return b ? getBeneficiaryEmoji(id, b.gender) : '👤';
                            }}
                            onAdd={(beneficiaryId) => assignToGroup(beneficiaryId, group)}
                          />
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            {/* 미배정 이용자 풀 */}
            <div className="mt-5 card overflow-hidden">
              <div className="px-4 py-3 border-b border-surface-100 dark:border-surface-700 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <h3 className="font-semibold text-surface-700 dark:text-surface-200 text-sm">미배정 이용자</h3>
                  <span className="text-xs bg-surface-100 dark:bg-surface-700 text-surface-500 dark:text-surface-400 px-2 py-0.5 rounded-full">{unassigned.length}명</span>
                </div>
                <input
                  type="text"
                  value={unassignedSearch}
                  onChange={e => setUnassignedSearch(e.target.value)}
                  placeholder="이름 검색..."
                  className="input text-sm py-1 w-36"
                />
              </div>
              <div className="p-3">
                {filteredUnassigned.length === 0 ? (
                  <p className="text-center text-sm text-surface-400 dark:text-surface-500 py-4">
                    {unassigned.length === 0 ? '모든 이용자가 반에 배정되었습니다. 🎉' : '검색 결과가 없습니다.'}
                  </p>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    {filteredUnassigned.map(m => {
                      const ben = beneficiaries.find(b => b.id === m.beneficiaryId);
                      const emoji = ben ? getBeneficiaryEmoji(ben.id, ben.gender) : '👤';
                      return (
                        <UnassignedChip
                          key={m.id}
                          name={getBeneficiaryName(m.beneficiaryId)}
                          emoji={emoji}
                          groups={groups}
                          onAssign={(group) => assignToGroup(m.beneficiaryId, group)}
                          onEdit={() => ben && setEditingBeneficiary(ben)}
                        />
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* 오른쪽: 인력 / 일정 입력 / 당사자 수정 패널 */}
          <div className="w-full lg:w-[360px] xl:w-[400px] shrink-0">
            {editingBeneficiary ? (
              <BeneficiaryEditModal
                key={editingBeneficiary.id}
                beneficiary={editingBeneficiary}
                templates={templates}
                onClose={() => setEditingBeneficiary(null)}
                onSaved={(updated) => {
                  setBeneficiaries(prev => prev.map(b => b.id === updated.id ? updated : b));
                  setEditingBeneficiary(null);
                }}
              />
            ) : selectedGroupForPlan ? (
              <GroupActivityPlanPanel
                key={selectedGroupForPlan + planDate}
                group={selectedGroupForPlan}
                date={planDate}
                onDateChange={setPlanDate}
                groupMembers={matchings.filter(m => m.group === selectedGroupForPlan)}
                beneficiaries={beneficiaries}
                templates={templates}
                orgId={userData?.organizationId || ''}
                uid={userData?.uid || ''}
                onClose={() => setSelectedGroupForPlan(null)}
              />
            ) : (
              <div className="card overflow-hidden lg:sticky lg:top-4">
                <div className="px-4 py-3 border-b border-surface-100 dark:border-surface-700 flex items-center gap-2">
                  <UserPlus className="w-4 h-4 text-primary-500" />
                  <h3 className="font-semibold text-surface-800 dark:text-surface-100 text-sm">반별 담당 인력</h3>
                </div>
                <div className="p-3 space-y-2">
                  {groups.length === 0 ? (
                    <p className="text-xs text-surface-400 dark:text-surface-500 text-center py-4">반을 먼저 추가해 주세요.</p>
                  ) : (
                    groups.map(group => {
                      const groupStaffIds = getGroupStaffIds(group);
                      const memberCount = matchings.filter(m => m.group === group).length;
                      return (
                        <div key={group} className="rounded-xl border border-surface-100 dark:border-surface-700 bg-surface-50 dark:bg-surface-800/40 p-3 space-y-2">
                          <div className="flex items-center gap-2">
                            <div className="w-6 h-6 rounded-md bg-primary-500 flex items-center justify-center text-white text-xs font-bold shrink-0">
                              {group.charAt(0)}
                            </div>
                            <span className="font-medium text-sm text-surface-800 dark:text-surface-100">{group}</span>
                            <span className="text-xs text-surface-400 ml-auto">{memberCount}명</span>
                          </div>
                          <StaffMultiSelect
                            value={groupStaffIds}
                            staffs={staffs}
                            onChange={(newIds) => setGroupStaffs(group, newIds)}
                          />
                        </div>
                      );
                    })
                  )}
                </div>
                <div className="px-3 pb-3">
                  <p className="text-xs text-surface-400 dark:text-surface-500 text-center">반 카드 헤더를 클릭하면 일정을 입력할 수 있습니다.</p>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* 반 관리 모달 */}
      {isGroupManagerOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm animate-fade-in">
          <div className="bg-white dark:bg-surface-900 rounded-2xl shadow-xl w-full max-w-md overflow-hidden flex flex-col max-h-[90vh]">
            <div className="p-6 border-b border-surface-100 dark:border-surface-800">
              <h2 className="text-xl font-bold text-surface-900 dark:text-surface-50">반 관리</h2>
              <p className="text-sm text-surface-500 mt-1">이용자를 분류할 반 목록을 관리합니다.</p>
              <div className="mt-2 text-xs bg-primary-50 dark:bg-primary-900/30 text-primary-600 dark:text-primary-400 p-2 rounded-lg">
                ℹ️ 여기서 저장한 반 목록은 <strong>{selectedYear}년 {selectedMonth}월</strong>부터 적용됩니다.
              </div>
            </div>
            <div className="p-6 overflow-y-auto">
              <div className="space-y-2 mb-4">
                {localGroups.map((group, idx) => (
                  <div key={idx} className="flex items-center gap-2">
                    <input
                      type="text"
                      value={group}
                      onChange={e => { const next = [...localGroups]; next[idx] = e.target.value; setLocalGroups(next); }}
                      className="input text-sm flex-1"
                      placeholder="반 이름 (예: 햇살반, 청소년부)"
                    />
                    <button onClick={() => setLocalGroups(localGroups.filter((_, i) => i !== idx))} className="btn-icon btn-sm text-surface-400 hover:text-red-500">
                      <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                      </svg>
                    </button>
                  </div>
                ))}
              </div>
              <button onClick={() => setLocalGroups([...localGroups, ''])} className="btn btn-outline w-full border-dashed">
                + 반 추가
              </button>
            </div>
            <div className="p-6 border-t border-surface-100 dark:border-surface-800 flex justify-end gap-2 bg-surface-50 dark:bg-surface-800/30">
              <button onClick={() => setIsGroupManagerOpen(false)} className="btn btn-ghost">취소</button>
              <button onClick={handleSaveGroups} className="btn btn-primary">저장</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
