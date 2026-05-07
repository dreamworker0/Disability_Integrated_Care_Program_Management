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

export default function ClassMatchingManager2() {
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
  const getStaffName = (id: string) => staffs.find(s => s.id === id)?.name || '';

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
                    <button onClick={() => setLocalGroups(localGroups.filter((_, i) => i !== idx))} className="text-red-400 hover:text-red-600 p-1">
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
              <button onClick={() => setLocalGroups([...localGroups, ''])} className="text-sm text-primary-500 hover:text-primary-700 font-medium">
                + 반 추가
              </button>
            </div>
            <div className="p-6 border-t border-surface-100 dark:border-surface-800 bg-surface-50 dark:bg-surface-800/30 flex justify-end gap-3">
              <button onClick={() => setIsGroupManagerOpen(false)} className="btn btn-outline" disabled={savingGroups}>취소</button>
              <button onClick={handleSaveGroups} className="btn btn-primary" disabled={savingGroups}>
                {savingGroups ? '저장 중...' : '저장'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// 반별 담당인력 멀티선택: 태그 + 검색 드롭다운
function StaffMultiSelect({
  value,
  staffs,
  onChange,
}: {
  value: string[];
  staffs: User[];
  onChange: (newIds: string[]) => void;
}) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');

  const selectedStaffs = staffs.filter(s => value.includes(s.id));
  const unselectedStaffs = staffs.filter(
    s => !value.includes(s.id) && s.name.includes(search)
  );

  const handleAdd = (staffId: string) => {
    onChange([...value, staffId]);
    setSearch('');
    setOpen(false);
  };

  const handleRemove = (staffId: string) => {
    onChange(value.filter(id => id !== staffId));
  };

  return (
    <div className="space-y-2">
      {/* 선택된 인력 태그 */}
      {selectedStaffs.length > 0 ? (
        <div className="flex flex-wrap gap-1">
          {selectedStaffs.map(s => (
            <span
              key={s.id}
              className="inline-flex items-center gap-1 pl-2 pr-1 py-0.5 bg-primary-50 dark:bg-primary-900/30 border border-primary-100 dark:border-primary-800/40 text-primary-600 dark:text-primary-400 rounded-full text-xs font-medium"
            >
              {s.name}
              <button
                onClick={() => handleRemove(s.id)}
                className="w-3.5 h-3.5 rounded-full flex items-center justify-center hover:bg-primary-200 dark:hover:bg-primary-800/60 transition-colors"
                title="제거"
              >
                <X className="w-2.5 h-2.5" />
              </button>
            </span>
          ))}
        </div>
      ) : (
        <p className="text-xs text-surface-400 dark:text-surface-500">담당 인력 미지정</p>
      )}

      {/* 추가 드롭다운 */}
      <div className="relative">
        <button
          onClick={() => { setOpen(v => !v); setSearch(''); }}
          className="w-full flex items-center justify-center gap-1.5 py-1.5 rounded-lg border border-dashed border-surface-300 dark:border-surface-600 text-xs text-surface-400 dark:text-surface-500 hover:border-primary-400 hover:text-primary-500 dark:hover:border-primary-600 dark:hover:text-primary-400 transition-colors"
        >
          <Plus className="w-3.5 h-3.5" /> 담당인력 추가
        </button>
        {open && (
          <div className="absolute top-full mt-1 left-0 right-0 z-30 bg-white dark:bg-surface-800 border border-surface-200 dark:border-surface-600 rounded-xl shadow-xl overflow-hidden">
            <div className="p-2 border-b border-surface-100 dark:border-surface-700">
              <input
                type="text"
                value={search}
                onChange={e => setSearch(e.target.value)}
                placeholder="이름 검색..."
                className="input text-sm py-1 w-full"
                autoFocus
              />
            </div>
            <div className="max-h-40 overflow-y-auto">
              {unselectedStaffs.length === 0 ? (
                <p className="text-xs text-surface-400 text-center py-3">
                  {staffs.length === 0 ? '등록된 인력이 없습니다.' : '모든 인력이 배정되었습니다.'}
                </p>
              ) : (
                unselectedStaffs.map(s => (
                  <button
                    key={s.id}
                    onClick={() => handleAdd(s.id)}
                    className="w-full text-left px-3 py-2 text-sm text-surface-700 dark:text-surface-200 hover:bg-primary-50 dark:hover:bg-primary-900/20 hover:text-primary-600 dark:hover:text-primary-400 transition-colors"
                  >
                    {s.name}
                  </button>
                ))
              )}
            </div>
            <div className="p-2 border-t border-surface-100 dark:border-surface-700">
              <button
                onClick={() => setOpen(false)}
                className="w-full text-xs text-surface-400 hover:text-surface-600 py-1"
              >
                닫기
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function UnassignedChip({ name, emoji, groups, onAssign, onEdit }: { name: string; emoji: string; groups: string[]; onAssign: (g: string) => void; onEdit: () => void }) {
  return (
    <div className="inline-flex items-center gap-0 bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800/40 rounded-full text-sm overflow-hidden">
      <button
        onClick={onEdit}
        className="pl-2.5 pr-2 py-1.5 text-amber-800 dark:text-amber-300 font-medium whitespace-nowrap flex items-center gap-1 hover:text-primary-600 dark:hover:text-primary-400 transition-colors"
        title="당사자 정보 수정"
      >
        <span className="text-base leading-none">{emoji}</span>
        {name}
      </button>
      <select
        className="h-full pr-2 py-1.5 text-xs bg-amber-100 dark:bg-amber-900/40 text-amber-700 dark:text-amber-300 border-l border-amber-200 dark:border-amber-800/40 focus:outline-none cursor-pointer"
        value=""
        onChange={e => { if (e.target.value) onAssign(e.target.value); }}
      >
        <option value="" className="bg-white dark:bg-surface-800 text-surface-900 dark:text-surface-100">반 선택 ▾</option>
        {groups.map(g => (
          <option key={g} value={g} className="bg-white dark:bg-surface-800 text-surface-900 dark:text-surface-100">{g}</option>
        ))}
      </select>
    </div>
  );
}

// 카드 내 추가 버튼 드롭다운
function AddMemberDropdown({ unassigned, getBeneficiaryName, getBeneficiaryEmoji, onAdd }: {
  unassigned: ClassMatching[];
  getBeneficiaryName: (id: string) => string;
  getBeneficiaryEmoji: (id: string) => string;
  onAdd: (id: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const filtered = unassigned.filter(m => getBeneficiaryName(m.beneficiaryId).includes(search));

  return (
    <div className="relative">
      <button
        onClick={() => { setOpen(v => !v); setSearch(''); }}
        className="w-full flex items-center justify-center gap-1.5 py-1.5 rounded-lg border border-dashed border-surface-300 dark:border-surface-600 text-xs text-surface-400 dark:text-surface-500 hover:border-primary-400 hover:text-primary-500 dark:hover:border-primary-600 dark:hover:text-primary-400 transition-colors"
      >
        <Plus className="w-3.5 h-3.5" /> 이용자 추가
      </button>
      {open && (
        <div className="absolute top-full mt-1 left-0 right-0 z-30 bg-white dark:bg-surface-800 border border-surface-200 dark:border-surface-600 rounded-xl shadow-xl overflow-hidden">
          <div className="p-2 border-b border-surface-100 dark:border-surface-700">
            <input
              type="text"
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="이름 검색..."
              className="input text-sm py-1 w-full"
              autoFocus
            />
          </div>
          <div className="max-h-40 overflow-y-auto">
            {filtered.length === 0 ? (
              <p className="text-xs text-surface-400 text-center py-3">미배정 이용자가 없습니다.</p>
            ) : (
              filtered.map(m => (
                <button
                  key={m.id}
                  onClick={() => { onAdd(m.beneficiaryId); setOpen(false); }}
                  className="w-full text-left px-3 py-2 text-sm text-surface-700 dark:text-surface-200 hover:bg-primary-50 dark:hover:bg-primary-900/20 hover:text-primary-600 dark:hover:text-primary-400 transition-colors flex items-center gap-2"
                >
                  <span className="text-base leading-none">{getBeneficiaryEmoji(m.beneficiaryId)}</span>
                  {getBeneficiaryName(m.beneficiaryId)}
                </button>
              ))
            )}
          </div>
          <div className="p-2 border-t border-surface-100 dark:border-surface-700">
            <button onClick={() => setOpen(false)} className="w-full text-xs text-surface-400 hover:text-surface-600 py-1">닫기</button>
          </div>
        </div>
      )}
    </div>
  );
}

// ──────────────────────────────────────────────
// 당사자 수정 모달
// ──────────────────────────────────────────────
function BeneficiaryEditModal({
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
      console.error(err);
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

// ──────────────────────────────────────────────
// 반별 일정 입력 패널
// ──────────────────────────────────────────────
function GroupActivityPlanPanel({
  group,
  date,
  onDateChange,
  groupMembers,
  beneficiaries,
  templates,
  orgId,
  uid,
  onClose,
}: {
  group: string;
  date: string;
  onDateChange: (d: string) => void;
  groupMembers: ClassMatching[];
  beneficiaries: Beneficiary[];
  templates: DailyPlanTemplate[];
  orgId: string;
  uid: string;
  onClose: () => void;
}) {
  const [programs, setPrograms] = useState<Record<string, Record<string, string>>>({});
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!orgId || !date || !group) return;
    setLoading(true);
    getActivityPlansByDateAndGroup(orgId, date, group)
      .then((existing: ActivityPlan[]) => {
        const map: Record<string, Record<string, string>> = {};
        existing.forEach(plan => {
          if (plan.beneficiaryId && plan.timeSlot) {
            if (!map[plan.beneficiaryId]) map[plan.beneficiaryId] = {};
            map[plan.beneficiaryId][plan.timeSlot] = plan.program || '';
          }
        });
        setPrograms(map);
      })
      .catch(() => toast.error('기존 일정을 불러오지 못했습니다.'))
      .finally(() => setLoading(false));
  }, [orgId, date, group]);

  const handleChange = (beneficiaryId: string, slotName: string, value: string) => {
    setPrograms(prev => ({
      ...prev,
      [beneficiaryId]: { ...(prev[beneficiaryId] || {}), [slotName]: value },
    }));
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      const plans: Parameters<typeof replaceGroupActivityPlansBatch>[3] = [];
      groupMembers.forEach(m => {
        const ben = beneficiaries.find(b => b.id === m.beneficiaryId);
        if (!ben) return;
        const tmpl = templates.find(t => t.id === ben.dailyPlanTemplateId);
        if (!tmpl) return;
        tmpl.slots.forEach((slot: DailyPlanTemplateSlot) => {
          const prog = programs[ben.id]?.[slot.name] || '';
          if (prog) {
            plans.push({
              date,
              group,
              beneficiaryId: ben.id,
              timeSlot: slot.name,
              program: prog,
              status: 'planned' as const,
            });
          }
        });
      });
      await replaceGroupActivityPlansBatch(orgId, date, group, plans, uid);
      toast.success('일정이 저장되었습니다.');
    } catch {
      toast.error('저장에 실패했습니다.');
    } finally {
      setSaving(false);
    }
  };

  const membersWithTemplate = groupMembers.filter(m =>
    !!beneficiaries.find(b => b.id === m.beneficiaryId)?.dailyPlanTemplateId
  );
  const membersWithoutTemplate = groupMembers.filter(m =>
    !beneficiaries.find(b => b.id === m.beneficiaryId)?.dailyPlanTemplateId
  );

  return (
    <div className="card overflow-hidden flex flex-col lg:sticky lg:top-4 max-h-[calc(100vh-6rem)] animate-fade-in">
      {/* 헤더 */}
      <div className="px-4 py-3 border-b border-surface-100 dark:border-surface-700 flex items-center justify-between bg-primary-50 dark:bg-primary-900/20 shrink-0">
        <div className="flex items-center gap-2">
          <div className="w-7 h-7 rounded-lg bg-primary-500 flex items-center justify-center text-white text-xs font-bold shrink-0">
            {group.charAt(0)}
          </div>
          <div>
            <h3 className="font-bold text-surface-900 dark:text-surface-50 text-sm">{group} 일정 입력</h3>
            <p className="text-xs text-surface-400 mt-0.5">이용자별 계획틀에 프로그램을 입력하세요</p>
          </div>
        </div>
        <button
          onClick={onClose}
          className="text-surface-400 hover:text-surface-600 dark:hover:text-surface-200 p-1.5 rounded-lg hover:bg-surface-100 dark:hover:bg-surface-800 transition-colors"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* 날짜 선택 */}
      <div className="px-4 py-3 border-b border-surface-100 dark:border-surface-700 shrink-0">
        <label className="text-xs font-medium text-surface-600 dark:text-surface-400 mb-1 block">날짜 선택</label>
        <input
          type="date"
          className="input w-full py-1.5 text-sm"
          value={date}
          onChange={e => onDateChange(e.target.value)}
        />
      </div>

      {/* 이용자별 슬롯 입력 */}
      <div className="overflow-y-auto flex-1 p-3 space-y-3">
        {loading ? (
          <div className="flex justify-center py-8">
            <Loader2 className="w-6 h-6 animate-spin text-primary-500" />
          </div>
        ) : groupMembers.length === 0 ? (
          <p className="text-center text-sm text-surface-400 py-8">배정된 이용자가 없습니다.</p>
        ) : (
          <>
            {membersWithTemplate.map(m => {
              const ben = beneficiaries.find(b => b.id === m.beneficiaryId);
              if (!ben) return null;
              const tmpl = templates.find(t => t.id === ben.dailyPlanTemplateId);
              if (!tmpl) return null;
              const emoji = getBeneficiaryEmoji(ben.id, ben.gender);
              return (
                <div key={ben.id} className="rounded-xl border border-surface-100 dark:border-surface-700 bg-surface-50 dark:bg-surface-800/40 overflow-hidden">
                  <div className="px-3 py-2 bg-white dark:bg-surface-800 border-b border-surface-100 dark:border-surface-700 flex items-center gap-2">
                    <span className="text-base leading-none">{emoji}</span>
                    <span className="font-semibold text-sm text-surface-800 dark:text-surface-100">{ben.name}</span>
                    <span className="text-xs text-surface-400 bg-surface-100 dark:bg-surface-700 px-1.5 py-0.5 rounded-full ml-auto">{tmpl.label}</span>
                  </div>
                  <div className="divide-y divide-surface-100 dark:divide-surface-700">
                    {tmpl.slots.map((slot: DailyPlanTemplateSlot) => (
                      <div key={slot.id} className="flex items-center gap-2 px-3 py-2">
                        <div className="min-w-[72px]">
                          <span className="text-xs font-medium text-surface-600 dark:text-surface-300">{slot.name}</span>
                          <p className="text-[10px] text-surface-400">{slot.startTime}–{slot.endTime}</p>
                        </div>
                        <input
                          type="text"
                          placeholder="프로그램명"
                          className="input flex-1 py-1 text-xs"
                          value={programs[ben.id]?.[slot.name] || ''}
                          onChange={e => handleChange(ben.id, slot.name, e.target.value)}
                        />
                      </div>
                    ))}
                  </div>
                </div>
              );
            })}

            {membersWithoutTemplate.length > 0 && (
              <div className="rounded-xl border border-amber-200 dark:border-amber-800/40 bg-amber-50 dark:bg-amber-900/20 p-3">
                <p className="text-xs font-medium text-amber-700 dark:text-amber-400 mb-1.5">⚠️ 하루 계획틀 미지정 이용자</p>
                <div className="flex flex-wrap gap-1">
                  {membersWithoutTemplate.map(m => {
                    const ben = beneficiaries.find(b => b.id === m.beneficiaryId);
                    return (
                      <span key={m.id} className="text-xs bg-white dark:bg-surface-800 border border-amber-200 dark:border-amber-700 text-amber-700 dark:text-amber-300 px-2 py-0.5 rounded-full">
                        {ben?.name || m.beneficiaryId}
                      </span>
                    );
                  })}
                </div>
                <p className="text-[10px] text-amber-500 mt-1.5">이용자 관리에서 계획틀 지정 후 입력 가능합니다.</p>
              </div>
            )}
          </>
        )}
      </div>

      {/* 푸터 */}
      <div className="px-4 py-3 border-t border-surface-100 dark:border-surface-700 bg-surface-50 dark:bg-surface-800/30 flex gap-2 shrink-0">
        <button onClick={onClose} className="btn btn-outline flex-1 py-1.5 text-sm" disabled={saving}>
          취소
        </button>
        <button onClick={handleSave} className="btn btn-primary flex-1 py-1.5 text-sm" disabled={saving || loading}>
          {saving ? <Loader2 className="w-4 h-4 animate-spin mr-1.5" /> : <Save className="w-4 h-4 mr-1.5" />}
          저장
        </button>
      </div>
    </div>
  );
}
