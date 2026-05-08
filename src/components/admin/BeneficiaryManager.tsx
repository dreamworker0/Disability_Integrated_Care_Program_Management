import { useState, useEffect } from 'react';
import { useAuth } from '../../hooks/useAuth';
import { getBeneficiaries, addBeneficiary, updateBeneficiary, deleteBeneficiary } from '../../lib/firestore/beneficiaries';
import { getDailyPlanTemplates } from '../../lib/firestore/dailyPlanTemplates';
import type { Beneficiary, BeneficiaryFormData } from '../../types/beneficiary';
import type { DailyPlanTemplate } from '../../types/dailyPlanTemplate';
import { Plus, Edit2, Trash2, User as UserIcon, Search, Loader2, Upload } from 'lucide-react';
import { useConfirmStore } from '../../store/useConfirmStore';
import toast from 'react-hot-toast';
import BeneficiaryBulkInputModal from './BeneficiaryBulkInputModal';
import { getBeneficiaryEmoji, FEMALE_EMOJIS, MALE_EMOJIS } from '../../lib/emojiUtils';


export default function BeneficiaryManager() {
  const { userData } = useAuth();
  const [beneficiaries, setBeneficiaries] = useState<Beneficiary[]>([]);
  const [templates, setTemplates] = useState<DailyPlanTemplate[]>([]);
  // const [staffs, setStaffs] = useState<User[]>([]);
  // const [beneficiaryGroups, setBeneficiaryGroups] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  
  // Bulk Input Modal state
  const [isBulkInputModalOpen, setIsBulkInputModalOpen] = useState(false);

  // Panel & Form state
  const [selectedBeneficiaryId, setSelectedBeneficiaryId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [showAddForm, setShowAddForm] = useState(false);
  const today = new Date().toISOString().split('T')[0];
  const [formData, setFormData] = useState<BeneficiaryFormData & { assignedStaffUids: string[] }>({
    name: '',
    birthDate: '',
    gender: '남',
    allottedHours: 132,
    disabilityType: '지적',
    group: '',
    emoji: undefined,
    note: '',
    registrationDate: today,
    isActive: true,
    assignedStaffUids: [],
    dailyPlanTemplateId: '',
  });

  const confirm = useConfirmStore(state => state.confirm);

  const fetchData = async () => {
    if (!userData?.organizationId) return;
    try {
      setLoading(true);
      const [benData, tmplData] = await Promise.all([
        getBeneficiaries(userData.organizationId),
        getDailyPlanTemplates(userData.organizationId),
      ]);
      setBeneficiaries(benData);
      setTemplates(tmplData);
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
  }, [userData?.organizationId]);

  const handleEditBeneficiary = (b: Beneficiary) => {
    setEditingId(b.id);
    setFormData({
      name: b.name,
      birthDate: b.birthDate,
      gender: b.gender,
      allottedHours: b.allottedHours,
      disabilityType: b.disabilityType,
      group: b.group || '',
      emoji: b.emoji || undefined,
      note: b.note || '',
      registrationDate: b.registrationDate || today,
      isActive: b.isActive,
      assignedStaffUids: b.assignedStaffUids || [],
      dailyPlanTemplateId: b.dailyPlanTemplateId || '',
    });
    setShowAddForm(false);
  };

  const handleAddNew = () => {
    setEditingId(null);
    setSelectedBeneficiaryId(null);
    setFormData({
      name: '',
      birthDate: '',
      gender: '남',
      allottedHours: 132,
      disabilityType: '지적',
      group: '',
      emoji: undefined,
      note: '',
      registrationDate: today,
      isActive: true,
      assignedStaffUids: [],
      dailyPlanTemplateId: '',
    });
    setShowAddForm(true);
  };

  const handleCancelEdit = () => {
    setEditingId(null);
    setShowAddForm(false);
  };

  /*
  const handleToggleStaff = (uid: string) => {
    setFormData(prev => {
      const uids = prev.assignedStaffUids || [];
      if (uids.includes(uid)) {
        return { ...prev, assignedStaffUids: uids.filter(id => id !== uid) };
      } else {
        return { ...prev, assignedStaffUids: [...uids, uid] };
      }
    });
  };
  */

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!userData?.organizationId) return;

    try {
      if (editingId) {
        await updateBeneficiary(editingId, formData);
        toast.success('수정되었습니다.');
      } else {
        await addBeneficiary(userData.organizationId, formData);
        toast.success('등록되었습니다.');
      }
      handleCancelEdit();
      fetchData();
    } catch (error) {
      console.error('Error saving beneficiary:', error);
      toast.error('저장에 실패했습니다.');
    }
  };

  const handleDelete = async (b: Beneficiary) => {
    const isConfirmed = await confirm({
      title: '삭제 확인',
      message: `'${b.name}' 이용자를 삭제하시겠습니까?\n이 작업은 되돌릴 수 없습니다.`,
      confirmText: '삭제',
      confirmColor: 'danger'
    });

    if (isConfirmed) {
      try {
        await deleteBeneficiary(b.id);
        toast.success('삭제되었습니다.');
        fetchData();
      } catch (error) {
        console.error('Error deleting:', error);
        toast.error('삭제에 실패했습니다.');
      }
    }
  };

  const filtered = beneficiaries
    .filter(b => b.name.includes(searchTerm) || b.disabilityType.includes(searchTerm))
    .sort((a, b) => a.name.localeCompare(b.name));

  // 현재 편집 중인 당사자를 제외한 다른 사람들이 직접 선택한 이모티콘 수집
  const usedEmojis = new Set(
    beneficiaries
      .filter(b => b.id !== editingId && b.emoji)
      .map(b => b.emoji as string)
  );
  const emojiPool = (formData.gender === '여' ? FEMALE_EMOJIS : MALE_EMOJIS)
    .filter(em => !usedEmojis.has(em));

  const renderFormFields = () => (
    <div className="space-y-4">
      {/* 이모티콘 선택 */}
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <label className="text-xs font-medium text-surface-700 dark:text-surface-300">이모티콘</label>
          {formData.emoji && (
            <button
              type="button"
              onClick={() => setFormData({ ...formData, emoji: undefined })}
              className="text-xs text-surface-400 hover:text-primary-500 transition-colors"
            >
              자동 배정으로 초기화
            </button>
          )}
        </div>
        <div className="grid grid-cols-8 gap-1 p-2 bg-surface-50 dark:bg-surface-800/50 rounded-xl border border-surface-200 dark:border-surface-700 max-h-36 overflow-y-auto">
          {emojiPool.map((em) => (
            <button
              key={em}
              type="button"
              onClick={() => setFormData({ ...formData, emoji: em })}
              className={`text-xl p-1 rounded-lg transition-all hover:bg-primary-100 dark:hover:bg-primary-900/30 ${
                formData.emoji === em
                  ? 'bg-primary-100 dark:bg-primary-900/40 ring-2 ring-primary-500 scale-110'
                  : ''
              }`}
              title={em}
            >
              {em}
            </button>
          ))}
        </div>
        <p className="text-xs text-surface-400">
          현재: {formData.emoji ?? '자동 배정 (ID 기반)'}
        </p>
      </div>
      <div className="grid grid-cols-2 gap-4">
        <div className="space-y-1">
          <label className="text-xs font-medium text-surface-700 dark:text-surface-300">이름 *</label>
          <input required type="text" className="input w-full py-1.5 text-sm" value={formData.name} onChange={e => setFormData({...formData, name: e.target.value})} />
        </div>
        <div className="space-y-1">
          <label className="text-xs font-medium text-surface-700 dark:text-surface-300">생년월일 *</label>
          <input required type="date" className="input w-full py-1.5 text-sm" value={formData.birthDate} onChange={e => {
            let val = e.target.value;
            if (val) {
              const parts = val.split('-');
              if (parts[0].length > 4) {
                parts[0] = parts[0].slice(0, 4);
                val = parts.join('-');
              }
            }
            setFormData({...formData, birthDate: val});
          }} min="1900-01-01" max={new Date().toISOString().split('T')[0]} />
        </div>
      </div>

      <div className="grid grid-cols-2 gap-4">
        <div className="space-y-1">
          <label className="text-xs font-medium text-surface-700 dark:text-surface-300">성별 *</label>
          <select className="input w-full py-1.5 text-sm" value={formData.gender} onChange={e => setFormData({...formData, gender: e.target.value as '남'|'여'})}>
            <option value="남">남성</option>
            <option value="여">여성</option>
          </select>
        </div>
        <div className="space-y-1">
          <label className="text-xs font-medium text-surface-700 dark:text-surface-300">장애유형 *</label>
          <select className="input w-full py-1.5 text-sm" value={formData.disabilityType} onChange={e => setFormData({...formData, disabilityType: e.target.value})}>
            <option value="지적">지적장애</option>
            <option value="자폐성">자폐성장애</option>
            <option value="지체">지체장애</option>
            <option value="뇌병변">뇌병변장애</option>
            <option value="기타">기타</option>
          </select>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-4">
        <div className="space-y-1">
          <label className="text-xs font-medium text-surface-700 dark:text-surface-300">월 배정시간 *</label>
          <select className="input w-full py-1.5 text-sm" value={formData.allottedHours} onChange={e => setFormData({...formData, allottedHours: Number(e.target.value) as 132|176})}>
            <option value={132}>132시간</option>
            <option value={176}>176시간</option>
          </select>
        </div>
        <div className="space-y-1 flex flex-col justify-end">
          <label className="flex items-center gap-2 cursor-pointer p-1.5">
            <input type="checkbox" checked={formData.isActive} onChange={e => setFormData({...formData, isActive: e.target.checked})} className="w-4 h-4 text-primary-600 rounded border-surface-300" />
            <span className="text-sm font-medium text-surface-700 dark:text-surface-300">활성 상태</span>
          </label>
        </div>
      </div>

      <div className="space-y-1">
        <label className="text-xs font-medium text-surface-700 dark:text-surface-300">등록일자 *</label>
        <input
          required
          type="date"
          className="input w-full py-1.5 text-sm"
          value={formData.registrationDate || ''}
          onChange={e => setFormData({...formData, registrationDate: e.target.value})}
          max={new Date().toISOString().split('T')[0]}
        />
      </div>

      <div className="space-y-1">
        <label className="text-xs font-medium text-surface-700 dark:text-surface-300">특이사항 (선택)</label>
        <textarea className="input w-full min-h-[60px] resize-none py-1.5 text-sm" value={formData.note} onChange={e => setFormData({...formData, note: e.target.value})} placeholder="복용 약물, 주의사항 등" />
      </div>

      <div className="space-y-1">
        <label className="text-xs font-medium text-surface-700 dark:text-surface-300">하루 계획틀</label>
        <select
          className="input w-full py-1.5 text-sm"
          value={formData.dailyPlanTemplateId ?? ''}
          onChange={e => setFormData({...formData, dailyPlanTemplateId: e.target.value || undefined})}
        >
          <option value="">— 미지정 —</option>
          {templates.map(t => (
            <option key={t.id} value={t.id}>{t.label}</option>
          ))}
        </select>
        {templates.length === 0 && (
          <p className="text-xs text-surface-400 mt-0.5">등록된 계획틀이 없습니다. 먼저 '하루 계획틀' 메뉴에서 추가하세요.</p>
        )}
      </div>

      <div className="flex gap-2 pt-2">
        <button type="button" onClick={handleCancelEdit} className="btn-secondary flex-1 py-1.5 text-sm">취소</button>
        <button type="submit" className="btn-primary flex-1 py-1.5 text-sm">저장</button>
      </div>
    </div>
  );

  return (
    <div className="space-y-6 animate-fade-in">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h1 className="text-2xl font-bold text-surface-900 dark:text-surface-50 flex items-center gap-2">
            <UserIcon className="w-6 h-6 text-primary-500" />
            당사자(이용자) 관리
            <span className="text-sm font-normal text-surface-500 bg-surface-100 dark:bg-surface-800 px-2 py-0.5 rounded-full ml-2">
              전체: {filtered.length}명
            </span>
          </h1>
          <p className="text-surface-500 dark:text-surface-400 mt-1">당사자 등록 및 담당 활동지원사 매칭을 관리합니다.</p>
        </div>
        <div className="flex gap-2 w-full sm:w-auto">
          <button onClick={() => setIsBulkInputModalOpen(true)} className="btn btn-outline w-full sm:w-auto shadow-sm">
            <Upload className="w-4 h-4 mr-2" />
            당사자 일괄 등록
          </button>
          <button onClick={handleAddNew} className="btn btn-primary w-full sm:w-auto shadow-sm">
            <Plus className="w-4 h-4 mr-2" />
            당사자 등록
          </button>
        </div>
      </div>

      <div className="flex flex-col lg:flex-row gap-6 items-start">
        {/* 좌측 리스트 영역 */}
        <div className="flex-1 w-full flex flex-col gap-4">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-surface-400" />
            <input 
              type="text" 
              placeholder="이름, 장애유형 검색..." 
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="input w-full pl-10"
            />
          </div>

          {loading ? (
            <div className="flex justify-center p-12">
              <Loader2 className="w-8 h-8 animate-spin text-primary-500" />
            </div>
          ) : filtered.length === 0 ? (
            <div className="card p-12 text-center text-surface-500">
              검색 결과가 없습니다.
            </div>
          ) : (
            <div className="space-y-3">
              {filtered.map(b => (
                <div 
                  key={b.id} 
                  className={`glass-card p-4 hover:shadow-glass-lg transition-all cursor-pointer ${!b.isActive ? 'opacity-80 border-l-4 border-surface-400' : ''} ${selectedBeneficiaryId === b.id ? 'ring-2 ring-primary-500 bg-primary-50/50 dark:bg-primary-900/20' : ''}`}
                  onClick={() => { setSelectedBeneficiaryId(b.id); setShowAddForm(false); setEditingId(null); }}
                >
                  <div className="flex items-center gap-4">
                    <div className={`w-10 h-10 rounded-full ${!b.isActive ? 'bg-surface-100 dark:bg-surface-800' : 'bg-primary-50 dark:bg-primary-900/20'} flex items-center justify-center text-xl flex-shrink-0`}>
                      {getBeneficiaryEmoji(b.id, b.gender, b.emoji)}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap mb-1">
                        <p className="font-medium text-surface-900 dark:text-surface-100 truncate">{b.name}</p>
                        {!b.isActive && <span className="badge badge-neutral text-xs">비활성</span>}
                        {!b.registrationDate && <span className="badge bg-orange-100 text-orange-600 dark:bg-orange-900/30 dark:text-orange-400 text-xs">등록일자 미설정</span>}
                      </div>
                      <p className="text-sm text-surface-500 truncate">
                        {b.birthDate} ({b.gender}) / {b.disabilityType} / {b.allottedHours}시간
                        {b.dailyPlanTemplateId ? ` / ${templates.find(t => t.id === b.dailyPlanTemplateId)?.label ?? ''}` : ''}
                        {b.registrationDate ? ` / 등록: ${b.registrationDate}` : ''}
                      </p>
                    </div>
                    <div className="flex items-center gap-1 flex-shrink-0">
                      <button onClick={(e) => { e.stopPropagation(); handleDelete(b); }} className="btn-icon btn-sm text-surface-400 hover:text-red-500">
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* 우측 상세 패널 */}
        <div className="w-full lg:w-[440px] flex-shrink-0 sticky top-24">
          {showAddForm ? (
            <div className="glass-card p-6 border-t-4 border-t-primary-500 animate-fade-in shadow-glass-lg">
              <div className="flex justify-between items-start mb-6">
                <h3 className="text-lg font-bold text-surface-900 dark:text-surface-100">새 당사자 등록</h3>
                <button onClick={handleCancelEdit} className="text-surface-400 hover:text-surface-600 bg-surface-50 hover:bg-surface-100 dark:bg-surface-800 dark:hover:bg-surface-700 p-1.5 rounded-lg">
                  <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M6 18 18 6M6 6l12 12" />
                  </svg>
                </button>
              </div>
              <form id="beneficiary-add-form" onSubmit={handleSave}>
                {renderFormFields()}
              </form>
            </div>
          ) : selectedBeneficiaryId ? (
            (() => {
              const selectedB = beneficiaries.find(b => b.id === selectedBeneficiaryId);
              if (!selectedB) return null;
              
              return (
                <div className="glass-card p-6 border-t-4 border-t-primary-500 animate-fade-in shadow-glass-lg">
                  <div className="flex justify-between items-start mb-6">
                    <h3 className="text-lg font-bold text-surface-900 dark:text-surface-100">당사자 상세 정보</h3>
                    <div className="flex items-center gap-2">
                      {editingId !== selectedB.id && (
                        <button onClick={() => handleEditBeneficiary(selectedB)} className="text-surface-400 hover:text-primary-600 bg-surface-50 hover:bg-surface-100 dark:bg-surface-800 dark:hover:bg-surface-700 p-1.5 rounded-lg" title="정보 수정">
                          <Edit2 className="w-4 h-4" />
                        </button>
                      )}
                      <button onClick={() => setSelectedBeneficiaryId(null)} className="text-surface-400 hover:text-surface-600 bg-surface-50 hover:bg-surface-100 dark:bg-surface-800 dark:hover:bg-surface-700 p-1.5 rounded-lg" title="닫기">
                        <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
                            <path strokeLinecap="round" strokeLinejoin="round" d="M6 18 18 6M6 6l12 12" />
                        </svg>
                      </button>
                    </div>
                  </div>

                  <div className="flex flex-col items-center text-center mb-8">
                      <div className={`w-24 h-24 rounded-full flex items-center justify-center text-5xl mb-4 ${!selectedB.isActive ? 'bg-surface-100 dark:bg-surface-800' : 'bg-primary-50 dark:bg-primary-900/20'}`}>
                          {getBeneficiaryEmoji(selectedB.id, selectedB.gender, selectedB.emoji)}
                      </div>
                      
                      {editingId === selectedB.id ? (
                        <form id="beneficiary-edit-form" onSubmit={handleSave} className="w-full mt-2 text-left bg-surface-50 dark:bg-surface-800/50 p-4 rounded-xl border border-surface-200 dark:border-surface-700">
                          {renderFormFields()}
                        </form>
                      ) : (
                        <>
                           <h4 className="text-xl font-bold text-surface-900 dark:text-surface-100">{selectedB.name}</h4>
                           <div className="flex gap-2 mt-3">
                              {!selectedB.isActive && <span className="badge badge-neutral">비활성</span>}
                           </div>
                        </>
                      )}
                  </div>
                  
                  {/* 상세 정보 (편집 모드가 아닐 때만 표시) */}
                  {editingId !== selectedB.id && (
                    <div className="space-y-4 border-t border-surface-200 dark:border-surface-700 pt-6 text-sm">
                      <div className="grid grid-cols-2 gap-4">
                        <div>
                          <p className="font-semibold text-surface-500 dark:text-surface-400 mb-1">생년월일</p>
                          <p className="text-surface-900 dark:text-surface-100 font-medium">{selectedB.birthDate}</p>
                        </div>
                        <div>
                          <p className="font-semibold text-surface-500 dark:text-surface-400 mb-1">성별</p>
                          <p className="text-surface-900 dark:text-surface-100 font-medium">{selectedB.gender}</p>
                        </div>
                        <div>
                          <p className="font-semibold text-surface-500 dark:text-surface-400 mb-1">장애유형</p>
                          <p className="text-surface-900 dark:text-surface-100 font-medium">{selectedB.disabilityType}</p>
                        </div>
                        <div>
                          <p className="font-semibold text-surface-500 dark:text-surface-400 mb-1">월 배정시간</p>
                          <p className="text-surface-900 dark:text-surface-100 font-medium">{selectedB.allottedHours}시간</p>
                        </div>
                        <div className="col-span-2">
                          <p className="font-semibold text-surface-500 dark:text-surface-400 mb-1">하루 계획틀</p>
                          <p className="text-surface-900 dark:text-surface-100 font-medium">
                            {selectedB.dailyPlanTemplateId
                              ? (templates.find(t => t.id === selectedB.dailyPlanTemplateId)?.label ?? '알 수 없음')
                              : <span className="text-surface-400">미지정</span>}
                          </p>
                        </div>
                        <div className="col-span-2">
                          <p className="font-semibold text-surface-500 dark:text-surface-400 mb-1">등록일자</p>
                          <p className="text-surface-900 dark:text-surface-100 font-medium">{selectedB.registrationDate || <span className="text-orange-500">미설정</span>}</p>
                        </div>
                      </div>
                      {selectedB.note && (
                        <div>
                          <p className="font-semibold text-surface-500 dark:text-surface-400 mb-1">특이사항</p>
                          <p className="text-surface-900 dark:text-surface-100 font-medium bg-surface-50 dark:bg-surface-800/50 p-3 rounded-lg whitespace-pre-wrap">{selectedB.note}</p>
                        </div>
                      )}
                    </div>
                  )}

                </div>
              );
            })()
          ) : (
            <div className="glass-card p-12 flex flex-col items-center justify-center text-center h-full min-h-[300px] border-dashed border-2 border-surface-200 dark:border-surface-700 bg-surface-50/50 dark:bg-surface-900/20">
              <div className="w-16 h-16 rounded-full bg-surface-100 dark:bg-surface-800 flex items-center justify-center mb-4">
                <UserIcon className="w-8 h-8 text-surface-400" />
              </div>
              <h3 className="text-lg font-bold text-surface-900 dark:text-surface-100 mb-1">당사자 상세 정보</h3>
              <p className="text-surface-500 dark:text-surface-400 text-sm max-w-[200px]">
                왼쪽 목록에서 이용자를 선택하면 상세 정보가 표시됩니다
              </p>
            </div>
          )}
        </div>
      </div>

      {/* Bulk Input Modal */}
      <BeneficiaryBulkInputModal
        isOpen={isBulkInputModalOpen}
        onClose={() => setIsBulkInputModalOpen(false)}
        existingBeneficiaries={beneficiaries}
        organizationId={userData?.organizationId || ''}
        onSuccess={fetchData}
      />
    </div>
  );
}
