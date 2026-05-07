import React, { useState, useEffect } from 'react';
import { useAuth } from '../../hooks/useAuth';
import { getBeneficiaries } from '../../lib/firestore/beneficiaries';
import { getOrganizationMembers, getOrganization, updateOrganization } from '../../lib/firestore';
import { getClassMatchings, saveClassMatchings, deleteClassMatching } from '../../lib/firestore/classMatchings';
import { getGroupsForYearMonth } from '../../lib/groupHistory';
import type { Beneficiary } from '../../types/beneficiary';
import type { User } from '../../types/user';
import type { Organization } from '../../types/organization';
import type { ClassMatching } from '../../types/classMatching';
import { Users, Search, Loader2, Plus, Trash2, Save, Calendar as CalendarIcon, Settings } from 'lucide-react';
import toast from 'react-hot-toast';
import SearchableSelect from '../common/SearchableSelect';

export default function ClassMatchingManager() {
  const { userData } = useAuth();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  
  // Data states
  const [beneficiaries, setBeneficiaries] = useState<Beneficiary[]>([]);
  const [staffs, setStaffs] = useState<User[]>([]);
  const [groups, setGroups] = useState<string[]>([]);
  const [matchings, setMatchings] = useState<ClassMatching[]>([]);
  const [deletedMatchingIds, setDeletedMatchingIds] = useState<string[]>([]);
  
  // UI states
  const today = new Date();
  const [selectedYear, setSelectedYear] = useState(today.getFullYear());
  const [selectedMonth, setSelectedMonth] = useState(today.getMonth() + 1);
  const yearMonth = `${selectedYear}-${String(selectedMonth).padStart(2, '0')}`;

  // Group Manager states
  const [isGroupManagerOpen, setIsGroupManagerOpen] = useState(false);
  const [localGroups, setLocalGroups] = useState<string[]>([]);
  const [savingGroups, setSavingGroups] = useState(false);

  // const confirm = useConfirmStore(state => state.confirm);

  const fetchData = async () => {
    if (!userData?.organizationId) return;
    setLoading(true);
    try {
      // 이전 달 yearMonth 계산
      const [y, m] = yearMonth.split('-');
      let prevY = parseInt(y);
      let prevM = parseInt(m) - 1;
      if (prevM === 0) {
        prevY -= 1;
        prevM = 12;
      }
      const prevYearMonth = `${prevY}-${String(prevM).padStart(2, '0')}`;

      const [benData, staffData, orgData, matchingData, prevMatchingData] = await Promise.all([
        getBeneficiaries(userData.organizationId),
        getOrganizationMembers(userData.organizationId),
        getOrganization(userData.organizationId),
        getClassMatchings(userData.organizationId, yearMonth),
        getClassMatchings(userData.organizationId, prevYearMonth)
      ]);
      
      setBeneficiaries(benData);
      setStaffs(staffData.filter(s => s.role !== 'superAdmin' && s.status !== 'disabled') as User[]);
      if (orgData) {
        const org = orgData as Organization;
        const currentGroups = getGroupsForYearMonth(org, yearMonth);
        setGroups(currentGroups);
      }
      
      // 활성 상태 + 등록일자가 선택 월 이하인 당사자만 포함
      // registrationDate가 없는 기존 데이터는 제한 없이 포함
      const activeBeneficiaries = benData.filter(b => {
        if (!b.isActive) return false;
        if (!b.registrationDate) return true; // 등록일자 없으면 제한 없음 (기존 데이터 호환)
        // 'YYYY-MM-DD' 앞 7글자('YYYY-MM')와 yearMonth 비교
        return b.registrationDate.substring(0, 7) <= yearMonth;
      });
      
      // 활성 당사자별로 이번 달 매칭이 없으면, 저번 달 데이터를 찾거나 빈 행(temp) 생성
      const allMatchings = activeBeneficiaries.map(ben => {
        // 1. 이번 달에 이미 등록된 매칭 확인
        const existing = matchingData.find(m => m.beneficiaryId === ben.id);
        if (existing) return existing;
        
        // 2. 없으면 저번 달 매칭 복사
        const prev = prevMatchingData.find(m => m.beneficiaryId === ben.id);
        if (prev) {
          return {
            ...prev,
            id: `temp-${Date.now()}-${ben.id}-${Math.random().toString(36).substring(2, 9)}`,
            yearMonth: yearMonth,
            createdAt: new Date().toISOString().split('T')[0]
          } as ClassMatching;
        }
        
        // 3. 저번 달도 없으면 완전 빈 깡통 생성
        return {
          id: `temp-${Date.now()}-${ben.id}-${Math.random().toString(36).substring(2, 9)}`,
          organizationId: userData.organizationId,
          yearMonth,
          group: '',
          beneficiaryId: ben.id,
          staffId: '',
          reasonForReducedHours: '',
          authorName: userData.name || userData.email || '',
          createdAt: new Date().toISOString().split('T')[0]
        } as ClassMatching;
      });

      // 비활성 당사자이지만 이미 매칭 데이터가 등록된 경우 보존
      // 단, 등록일자가 선택 월보다 이후인 이용자의 데이터는 제외
      const inactiveMatchings = matchingData.filter(m => {
        // 이미 activeBeneficiaries에 포함된 이용자는 건너뜀
        if (activeBeneficiaries.some(b => b.id === m.beneficiaryId)) return false;
        // 해당 이용자의 등록일자 확인
        const ben = benData.find(b => b.id === m.beneficiaryId);
        if (ben && ben.registrationDate && ben.registrationDate.substring(0, 7) > yearMonth) {
          return false; // 등록일자가 선택 월보다 이후 → 이 월에 표시하지 않음
        }
        return true; // 비활성(isActive=false) 이용자의 기존 매칭 데이터는 유지
      });

      setMatchings([...allMatchings, ...inactiveMatchings]);
      setDeletedMatchingIds([]);
    } catch (error) {
      console.error('Error fetching data:', error);
      toast.error('데이터를 불러오는데 실패했습니다.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userData?.organizationId, yearMonth]);

  // Group Management
  const handleOpenGroupManager = () => {
    setLocalGroups([...groups]);
    setIsGroupManagerOpen(true);
  };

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
      
      // 내림차순 정렬 (최신 월이 먼저 오도록)
      newHistory.sort((a, b) => b.yearMonth.localeCompare(a.yearMonth));

      await updateOrganization(userData.organizationId, { 
        beneficiaryGroups: newGroups, // 하위 호환성 유지
        groupHistory: newHistory
      });
      setGroups(newGroups);
      setIsGroupManagerOpen(false);
      toast.success('반 목록이 저장되었습니다.');
    } catch (error) {
      console.error('Error saving groups:', error);
      toast.error('저장에 실패했습니다.');
    } finally {
      setSavingGroups(false);
    }
  };

  // Matching Table Handlers
  const handleAddRow = () => {
    const newMatching: ClassMatching = {
      id: `temp-${Date.now()}-${Math.random().toString(36).substring(2, 9)}`,
      organizationId: userData?.organizationId || '',
      yearMonth,
      group: '',
      beneficiaryId: '',
      staffId: '',
      reasonForReducedHours: '',
      authorName: userData?.name || userData?.email || '',
      createdAt: new Date().toISOString().split('T')[0]
    };
    setMatchings([...matchings, newMatching]);
  };

  const handleRowChange = (id: string, field: keyof ClassMatching, value: string) => {
    if (field === 'beneficiaryId' && value) {
      const currentMatching = matchings.find(m => m.id === id);
      const duplicateMatching = matchings.find(m => m.id !== id && m.beneficiaryId === value);

      if (currentMatching && duplicateMatching) {
        // 이미 다른 행에 선택된 이용자가 있다면 서로 위치(이용자)를 바꾼다 (Swap)
        setMatchings(matchings.map(m => {
          if (m.id === id) {
            return { ...m, [field]: value };
          }
          if (m.id === duplicateMatching.id) {
            return { ...m, beneficiaryId: currentMatching.beneficiaryId };
          }
          return m;
        }));
        return; // 스왑 후 기본 로직 건너뜀
      }
    }

    setMatchings(matchings.map(m => m.id === id ? { ...m, [field]: value } : m));
  };

  const handleRemoveRow = (id: string) => {
    if (!id.startsWith('temp-')) {
      setDeletedMatchingIds([...deletedMatchingIds, id]);
    }
    setMatchings(matchings.filter(m => m.id !== id));
  };

  const handleSaveAll = async () => {
    if (!userData?.organizationId) return;
    setSaving(true);
    try {
      // 1. Delete removed rows from DB
      for (const delId of deletedMatchingIds) {
        await deleteClassMatching(delId);
      }
      
      // 2. Save current rows (upsert)
      // Remove temp ids before saving so they get new firestore ids
      const toSave = matchings.map(m => {
        if (m.id.startsWith('temp-')) {
          return { ...m, id: '' };
        }
        return m;
      });
      await saveClassMatchings(userData.organizationId, toSave);
      toast.success('매칭 정보가 저장되었습니다.');
      
      // Refresh to get real IDs
      fetchData();
    } catch (error) {
      console.error('Error saving matchings:', error);
      toast.error('저장에 실패했습니다.');
    } finally {
      setSaving(false);
    }
  };

  // Month navigation
  const prevMonth = () => {
    if (selectedMonth === 1) {
      setSelectedYear(y => y - 1);
      setSelectedMonth(12);
    } else {
      setSelectedMonth(m => m - 1);
    }
  };

  const nextMonth = () => {
    if (selectedMonth === 12) {
      setSelectedYear(y => y + 1);
      setSelectedMonth(1);
    } else {
      setSelectedMonth(m => m + 1);
    }
  };

  return (
    <div className="space-y-6 animate-fade-in pb-20">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h1 className="text-2xl font-bold text-surface-900 dark:text-surface-50 flex items-center gap-2">
            <Users className="w-6 h-6 text-primary-500" />
            반별 매칭
          </h1>
          <p className="text-surface-500 dark:text-surface-400 mt-1">월 단위로 반과 이용자, 담당 제공인력을 매칭합니다.</p>
        </div>
        <div className="flex gap-2 w-full sm:w-auto">
          <button onClick={handleOpenGroupManager} className="btn btn-outline w-full sm:w-auto shadow-sm">
            <Settings className="w-4 h-4 mr-2" />
            반 관리
          </button>
          <button onClick={handleSaveAll} disabled={saving} className="btn btn-primary w-full sm:w-auto shadow-sm">
            {saving ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <Save className="w-4 h-4 mr-2" />}
            저장
          </button>
        </div>
      </div>

      <div className="card p-4 flex flex-col sm:flex-row justify-between items-center gap-4">
        <div className="flex items-center gap-4">
          <button onClick={prevMonth} className="btn-icon bg-surface-100 hover:bg-surface-200 dark:bg-surface-800 dark:hover:bg-surface-700">
            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="M15.75 19.5L8.25 12l7.5-7.5" /></svg>
          </button>
          <div className="flex items-center gap-2 font-bold text-lg text-surface-900 dark:text-surface-50 min-w-[120px] justify-center">
            <CalendarIcon className="w-5 h-5 text-primary-500" />
            {selectedYear}년 {selectedMonth}월
          </div>
          <button onClick={nextMonth} className="btn-icon bg-surface-100 hover:bg-surface-200 dark:bg-surface-800 dark:hover:bg-surface-700">
            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="M8.25 4.5l7.5 7.5-7.5 7.5" /></svg>
          </button>
        </div>
        <div>
           <button onClick={handleAddRow} className="btn btn-secondary shadow-sm text-primary-700 dark:text-primary-400">
             <Plus className="w-4 h-4" /> 행 추가
           </button>
        </div>
      </div>

      {loading ? (
        <div className="flex justify-center p-12">
          <Loader2 className="w-8 h-8 animate-spin text-primary-500" />
        </div>
      ) : (
        <div className="card overflow-hidden">
          {matchings.some(m => m.id.startsWith('temp-')) && (
            <div className="flex items-center gap-2 px-4 py-2.5 bg-orange-50 dark:bg-orange-900/20 border-b border-orange-200 dark:border-orange-800/30">
              <span className="px-1.5 py-0.5 text-[10px] bg-orange-100 text-orange-600 dark:bg-orange-900/30 dark:text-orange-400 rounded-sm font-semibold border border-orange-200 dark:border-orange-800/30">미저장</span>
              <span className="text-xs text-orange-600 dark:text-orange-400">저장되지 않은 데이터가 있습니다. 저장 버튼을 눌러 반영해 주세요.</span>
            </div>
          )}
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="text-xs text-surface-500 bg-surface-50 dark:bg-surface-800/50 uppercase border-b border-surface-200 dark:border-surface-700">
                <tr>
                  <th className="px-4 py-3 whitespace-nowrap">년월</th>
                  <th className="px-4 py-3 whitespace-nowrap min-w-[120px]">반</th>
                  <th className="px-4 py-3 whitespace-nowrap min-w-[150px]">이용자</th>
                  <th className="px-4 py-3 whitespace-nowrap min-w-[150px]">제공인력</th>
                  <th className="px-4 py-3 whitespace-nowrap min-w-[200px]">계획시간 축소 사유</th>
                  <th className="px-4 py-3 whitespace-nowrap">작성자</th>
                  <th className="px-4 py-3 whitespace-nowrap">작성일자</th>
                  <th className="px-4 py-3 whitespace-nowrap w-[60px]"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-surface-200 dark:divide-surface-700">
                {matchings.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="px-4 py-8 text-center text-surface-500">
                      등록된 매칭 데이터가 없습니다. 행을 추가하여 매칭을 시작하세요.
                    </td>
                  </tr>
                ) : (
                  [...matchings]
                    .sort((a, b) => {
                      // 반 미선택(빈 값)은 맨 뒤로
                      if (!a.group && !b.group) return 0;
                      if (!a.group) return 1;
                      if (!b.group) return -1;
                      return a.group.localeCompare(b.group, 'ko');
                    })
                    .map((m) => (
                    <tr key={m.id} className={`hover:bg-surface-50 dark:hover:bg-surface-800/30 transition-colors ${m.id.startsWith('temp-') ? 'bg-orange-50 dark:bg-orange-900/10' : ''}`}>
                      <td className="px-4 py-3 font-medium text-surface-900 dark:text-surface-100">
                        {m.yearMonth}
                      </td>
                      <td className="px-4 py-3">
                        <select 
                          className="input w-full py-1.5 text-sm" 
                          value={m.group} 
                          onChange={(e) => handleRowChange(m.id, 'group', e.target.value)}
                        >
                          <option value="">반 선택</option>
                          {groups.map(g => <option key={g} value={g}>{g}</option>)}
                        </select>
                      </td>
                      <td className="px-4 py-3">
                        <SearchableSelect
                          options={beneficiaries.map(b => ({ value: b.id, label: b.name }))}
                          value={m.beneficiaryId}
                          onChange={(val) => handleRowChange(m.id, 'beneficiaryId', val)}
                          placeholder="이름 검색..."
                          emptyLabel="이용자 선택"
                        />
                      </td>
                      <td className="px-4 py-3">
                        <SearchableSelect
                          options={staffs.map(s => ({ value: s.id, label: s.name }))}
                          value={m.staffId}
                          onChange={(val) => handleRowChange(m.id, 'staffId', val)}
                          placeholder="이름 검색..."
                          emptyLabel="제공인력 선택"
                        />
                      </td>
                      <td className="px-4 py-3">
                        <input 
                          type="text" 
                          className="input w-full py-1.5 text-sm" 
                          placeholder="사유 입력" 
                          value={m.reasonForReducedHours || ''} 
                          onChange={(e) => handleRowChange(m.id, 'reasonForReducedHours', e.target.value)}
                        />
                      </td>
                      <td className="px-4 py-3 text-surface-600 dark:text-surface-400">{m.authorName}</td>
                      <td className="px-4 py-3 text-surface-600 dark:text-surface-400">{m.createdAt}</td>
                      <td className="px-4 py-3 text-center">
                        <button onClick={() => handleRemoveRow(m.id)} className="p-1.5 text-surface-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-md transition-colors" title="삭제">
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Group Manager Modal */}
      {isGroupManagerOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm animate-fade-in">
          <div className="bg-white dark:bg-surface-900 rounded-2xl shadow-xl w-full max-w-md overflow-hidden flex flex-col max-h-[90vh]">
            <div className="p-6 border-b border-surface-100 dark:border-surface-800">
              <h2 className="text-xl font-bold text-surface-900 dark:text-surface-50">반 관리</h2>
              <p className="text-sm text-surface-500 mt-1">당사자(이용자)를 분류할 매칭반 목록을 관리합니다. (예: 햇살반, 늘품반 등)</p>
              <div className="mt-3 p-3 bg-blue-50 dark:bg-blue-900/20 text-blue-700 dark:text-blue-300 text-sm rounded-lg border border-blue-100 dark:border-blue-800/30 flex items-start gap-2">
                <CalendarIcon className="w-4 h-4 mt-0.5 shrink-0" />
                <span>선택한 <strong>{selectedYear}년 {selectedMonth}월</strong>부터 적용되는 반 목록입니다.<br/>기관의 상황에 따라 월별로 다르게 관리할 수 있습니다.</span>
              </div>
            </div>
            
            <div className="p-6 overflow-y-auto">
              <div className="space-y-2 mb-4">
                {localGroups.map((group, idx) => (
                  <div key={idx} className="flex items-center gap-2">
                    <input
                      type="text"
                      value={group}
                      onChange={e => {
                        const next = [...localGroups];
                        next[idx] = e.target.value;
                        setLocalGroups(next);
                      }}
                      onKeyDown={e => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleSaveGroups();
                        }
                      }}
                      className="input text-sm flex-1"
                      placeholder="반 이름 (예: 햇살반, 청소년부 등)"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        const next = localGroups.filter((_, i) => i !== idx);
                        setLocalGroups(next);
                      }}
                      className="text-red-400 hover:text-red-600 transition-colors p-1"
                      title="삭제"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
              <button
                type="button"
                onClick={() => setLocalGroups([...localGroups, ''])}
                className="text-sm text-primary-500 hover:text-primary-700 font-medium"
              >
                + 반 추가
              </button>
            </div>

            <div className="p-6 border-t border-surface-100 dark:border-surface-800 bg-surface-50 dark:bg-surface-800/30 flex justify-end gap-3">
              <button type="button" onClick={() => setIsGroupManagerOpen(false)} className="btn btn-outline" disabled={savingGroups}>취소</button>
              <button type="button" onClick={handleSaveGroups} className="btn btn-primary" disabled={savingGroups}>
                {savingGroups ? '저장 중...' : '저장'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
