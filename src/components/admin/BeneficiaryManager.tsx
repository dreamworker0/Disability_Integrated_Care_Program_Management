import { lazy, Suspense } from 'react';
import { User as UserIcon, Search, Loader2, Plus, Upload, Trash2, Edit2 } from 'lucide-react';
import { getBeneficiaryEmoji, FEMALE_EMOJIS, MALE_EMOJIS } from '../../lib/emojiUtils';

const BeneficiaryBulkInputModal = lazy(() => import('./BeneficiaryBulkInputModal'));
import ErrorBoundary from '../common/ErrorBoundary';
import { useBeneficiaryManager } from '../../hooks/useBeneficiaryManager';
import type { Beneficiary } from '../../types/beneficiary';

function BeneficiaryManager() {
  const {
    userData,
    beneficiaries,
    organization,
    loading,
    searchTerm,
    setSearchTerm,
    isBulkInputModalOpen,
    setIsBulkInputModalOpen,
    selectedBeneficiaryId,
    setSelectedBeneficiaryId,
    editingId,
    setEditingId,
    editingBasicId,
    editingAdditionalId,
    showAddForm,
    setShowAddForm,
    formData,
    setFormData,
    basicFormData,
    setBasicFormData,
    additionalFormData,
    setAdditionalFormData,
    handleEditBeneficiary,
    handleEditBasic,
    handleCancelBasic,
    handleSaveBasic,
    handleEditAdditional,
    handleCancelAdditional,
    handleSaveAdditional,
    handleAddNew,
    handleCancelEdit,
    handleSave,
    handleDelete,
    handleToggleActive,
    filtered,
    fetchData,
    currentCityHoursDefault,
  } = useBeneficiaryManager();

  // 기관의 시비 기본시간 (설정된 경우에만 체크박스 표시)
  const cityHoursDefault = currentCityHoursDefault;

  // 현재 편집 중인 당사자를 제외한 다른 사람들이 직접 선택한 이모티콘 수집
  const usedEmojis = new Set(
    beneficiaries
      .filter(b => b.id !== editingId && b.emoji)
      .map(b => b.emoji as string)
  );
  const emojiPool = (formData.gender === '여' ? FEMALE_EMOJIS : MALE_EMOJIS)
    .filter(em => !usedEmojis.has(em));

  const usedEmojisBasic = new Set(
    beneficiaries
      .filter(b => b.id !== editingBasicId && b.emoji)
      .map(b => b.emoji as string)
  );
  const emojiPoolBasic = (basicFormData.gender === '여' ? FEMALE_EMOJIS : MALE_EMOJIS)
    .filter(em => !usedEmojisBasic.has(em));

  const renderFormFields = () => (
    <div className="space-y-4">
      {/* 이모티콘 선택 */}
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <span id="emoji-group-label" className="text-xs font-medium text-surface-700 dark:text-surface-300">이모티콘</span>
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
        <div 
          role="group" 
          aria-labelledby="emoji-group-label" 
          className="grid grid-cols-8 gap-1 p-2 bg-surface-50 dark:bg-surface-800/50 rounded-xl border border-surface-200 dark:border-surface-700 max-h-36 overflow-y-auto"
        >
          {emojiPool.map((em) => (
            <button
              key={em}
              type="button"
              aria-pressed={formData.emoji === em}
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
          <label htmlFor="beneficiary-name" className="text-xs font-medium text-surface-700 dark:text-surface-300">이름 *</label>
          <input id="beneficiary-name" required type="text" className="input w-full py-1.5 text-sm" value={formData.name} onChange={e => setFormData({...formData, name: e.target.value})} />
        </div>
        <div className="space-y-1">
          <label htmlFor="beneficiary-birthdate" className="text-xs font-medium text-surface-700 dark:text-surface-300">생년월일 *</label>
          <input id="beneficiary-birthdate" required type="date" className="input w-full py-1.5 text-sm" value={formData.birthDate} onChange={e => {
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
          <label htmlFor="beneficiary-gender" className="text-xs font-medium text-surface-700 dark:text-surface-300">성별 *</label>
          <select id="beneficiary-gender" className="input w-full py-1.5 text-sm" value={formData.gender} onChange={e => setFormData({...formData, gender: e.target.value as '남'|'여'})}>
            <option value="남">남성</option>
            <option value="여">여성</option>
          </select>
        </div>
        <div className="space-y-1">
          <label htmlFor="beneficiary-disability-type" className="text-xs font-medium text-surface-700 dark:text-surface-300">장애유형 *</label>
          <select id="beneficiary-disability-type" className="input w-full py-1.5 text-sm" value={formData.disabilityType} onChange={e => setFormData({...formData, disabilityType: e.target.value})}>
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
          <label htmlFor="beneficiary-allotted-hours" className="text-xs font-medium text-surface-700 dark:text-surface-300">월 배정시간(국비) *</label>
          <select id="beneficiary-allotted-hours" className="input w-full py-1.5 text-sm" value={formData.allottedHours} onChange={e => setFormData({...formData, allottedHours: Number(e.target.value) as 132|176})}>
            <option value={132}>132시간</option>
            <option value={176}>176시간</option>
          </select>
        </div>
        <div className="space-y-1 flex flex-col justify-center">
          {cityHoursDefault != null ? (
            <>
              <span className="text-xs font-medium text-surface-700 dark:text-surface-300">시비(시 추가급여) 신청</span>
              <label className="flex items-center gap-2 cursor-pointer p-1.5 bg-orange-50 dark:bg-orange-900/20 rounded-lg border border-orange-200 dark:border-orange-800">
                <input
                  type="checkbox"
                  checked={formData.cityHours != null}
                  onChange={e => setFormData({
                    ...formData,
                    cityHours: e.target.checked ? cityHoursDefault : undefined
                  })}
                  className="w-4 h-4 text-orange-500 rounded border-surface-300"
                />
                <span className="text-sm font-medium text-orange-700 dark:text-orange-300">시비 {cityHoursDefault}시간 신청</span>
              </label>
              <p className="text-xs text-surface-400">국비 소진 후 구청 추가 지급</p>
            </>
          ) : (
            <p className="text-xs text-surface-400 mt-4">설정 페이지에서 시비 시간을 설정하세요</p>
          )}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-4">
        <div className="space-y-1 flex flex-col justify-end">
          <label className="flex items-center gap-2 cursor-pointer p-1.5">
            <input type="checkbox" checked={formData.isActive} onChange={e => setFormData({...formData, isActive: e.target.checked})} className="w-4 h-4 text-primary-600 rounded border-surface-300" />
            <span className="text-sm font-medium text-surface-700 dark:text-surface-300">활성 상태</span>
          </label>
        </div>
      </div>

      <div className="space-y-1">
        <label htmlFor="beneficiary-registration-date" className="text-xs font-medium text-surface-700 dark:text-surface-300">등록일자 *</label>
        <input
          id="beneficiary-registration-date"
          required
          type="date"
          className="input w-full py-1.5 text-sm"
          value={formData.registrationDate || ''}
          onChange={e => setFormData({...formData, registrationDate: e.target.value})}
          max={new Date().toISOString().split('T')[0]}
        />
      </div>

      <div className="space-y-1">
        <label htmlFor="beneficiary-note" className="text-xs font-medium text-surface-700 dark:text-surface-300">특이사항 (선택)</label>
        <textarea id="beneficiary-note" className="input w-full min-h-[60px] resize-none py-1.5 text-sm" value={formData.note} onChange={e => setFormData({...formData, note: e.target.value})} placeholder="복용 약물, 주의사항 등" />
      </div>

      {editingId && (
        <div className="p-4 bg-primary-50/50 dark:bg-primary-900/10 rounded-xl border border-primary-100 dark:border-primary-900/30 space-y-3 mt-2">
          <span className="text-xs font-semibold text-primary-700 dark:text-primary-300">이력 변경 설정</span>
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-1">
              <label htmlFor="applied-ym" className="text-xs font-medium text-surface-700 dark:text-surface-300">적용 시작 월 *</label>
              <input 
                id="applied-ym" 
                required 
                type="month" 
                className="input w-full py-1.5 text-sm" 
                value={formData.appliedYearMonth} 
                onChange={e => setFormData({ ...formData, appliedYearMonth: e.target.value })} 
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="change-reason" className="text-xs font-medium text-surface-700 dark:text-surface-300">변경 사유 *</label>
              <input 
                id="change-reason" 
                required 
                placeholder="예: 등급 조정" 
                type="text" 
                className="input w-full py-1.5 text-sm" 
                value={formData.changeReason} 
                onChange={e => setFormData({ ...formData, changeReason: e.target.value })} 
              />
            </div>
          </div>
        </div>
      )}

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
            <label htmlFor="search-beneficiary" className="sr-only">당사자 검색</label>
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-surface-400" aria-hidden="true" />
            <input 
              id="search-beneficiary"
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
                  role="button"
                  tabIndex={0}
                  className={`glass-card p-4 hover:shadow-glass-lg transition-all cursor-pointer ${!b.isActive ? 'opacity-80 border-l-4 border-surface-400' : ''} ${selectedBeneficiaryId === b.id ? 'ring-2 ring-primary-500 bg-primary-50/50 dark:bg-primary-900/20' : ''}`}
                  onClick={() => { setSelectedBeneficiaryId(b.id); setShowAddForm(false); setEditingId(null); }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setSelectedBeneficiaryId(b.id); setShowAddForm(false); setEditingId(null);
                    }
                  }}
                  aria-pressed={selectedBeneficiaryId === b.id}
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
                        {b.registrationDate ? ` / 등록: ${b.registrationDate}` : ''}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 flex-shrink-0">
                      <button
                        onClick={(e) => handleToggleActive(b, e)}
                        className={`relative inline-flex h-5 w-9 flex-shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none focus:ring-2 focus:ring-primary-500 focus:ring-offset-2 dark:focus:ring-offset-surface-900 ${
                          b.isActive ? 'bg-primary-500' : 'bg-surface-300 dark:bg-surface-600'
                        }`}
                        role="switch"
                        aria-checked={b.isActive}
                        title={b.isActive ? '클릭 시 비활성화' : '클릭 시 활성화'}
                      >
                        <span
                          aria-hidden="true"
                          className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out ${
                            b.isActive ? 'translate-x-4' : 'translate-x-0'
                          }`}
                        />
                      </button>
                      <button onClick={(e) => { e.stopPropagation(); handleDelete(b); }} className="btn-icon btn-sm text-surface-400 hover:text-red-500" title="삭제">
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
            <div className="glass-card p-6 border-t-4 border-t-primary-500 animate-fade-in shadow-glass-lg max-h-[calc(100vh-8rem)] overflow-y-auto">
              <div className="flex justify-between items-start mb-6">
                <h3 className="text-lg font-bold text-surface-900 dark:text-surface-100">새 당사자 등록</h3>
                <button 
                  onClick={handleCancelEdit} 
                  className="text-surface-400 hover:text-surface-600 bg-surface-50 hover:bg-surface-100 dark:bg-surface-800 dark:hover:bg-surface-700 p-1.5 rounded-lg"
                  title="닫기"
                >
                  <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M6 18 18 6M6 6l12 12" />
                  </svg>
                </button>
              </div>
              <form onSubmit={handleSave} className="space-y-4">
                {renderFormFields()}
              </form>
            </div>
          ) : selectedBeneficiaryId ? (() => {
              const selectedB = beneficiaries.find(b => b.id === selectedBeneficiaryId);
              if (!selectedB) return null;
              return (
                <div className="glass-card p-6 border-t-4 border-t-primary-500 animate-fade-in shadow-glass-lg max-h-[calc(100vh-8rem)] overflow-y-auto">
                  <div className="flex justify-between items-start mb-6">
                    <h3 className="text-lg font-bold text-surface-900 dark:text-surface-100">당사자 정보</h3>
                    <div className="flex items-center gap-2">
                      <button onClick={() => setSelectedBeneficiaryId(null)} className="text-surface-400 hover:text-surface-600 bg-surface-50 hover:bg-surface-100 dark:bg-surface-800 dark:hover:bg-surface-700 p-1.5 rounded-lg" title="닫기">
                        <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
                            <path strokeLinecap="round" strokeLinejoin="round" d="M6 18 18 6M6 6l12 12" />
                        </svg>
                      </button>
                    </div>
                  </div>

                  <div className="flex flex-col items-center text-center mb-6">
                      <div className={`w-20 h-20 rounded-full flex items-center justify-center text-4xl mb-3 ${!selectedB.isActive ? 'bg-surface-100 dark:bg-surface-800' : 'bg-primary-50 dark:bg-primary-900/20'}`}>
                          {getBeneficiaryEmoji(selectedB.id, selectedB.gender, selectedB.emoji)}
                      </div>
                      <h4 className="text-lg font-bold text-surface-900 dark:text-surface-100">{selectedB.name}</h4>
                      <div className="flex gap-2 mt-2">
                          {!selectedB.isActive && <span className="badge badge-neutral text-xs">비활성</span>}
                      </div>
                  </div>
                  
                  {/* 상세 정보 구획 */}
                  <div className="space-y-6 border-t border-surface-200 dark:border-surface-700 pt-6 text-sm">
                    {/* 섹션 1: 당사자 기본 정보 */}
                    <div className="space-y-3">
                      <div className="flex justify-between items-center">
                        <h5 className="font-bold text-xs text-primary-600 dark:text-primary-400 uppercase tracking-wider">당사자 기본 정보</h5>
                        {editingBasicId !== selectedB.id && (
                          <button
                            onClick={() => handleEditBasic(selectedB)}
                            className="text-xs font-semibold text-primary-500 hover:text-primary-600 flex items-center gap-1 bg-primary-50 hover:bg-primary-100 dark:bg-primary-900/20 dark:hover:bg-primary-900/30 px-2.5 py-1 rounded-lg transition-colors border border-primary-200/50 dark:border-primary-800/30"
                          >
                            <Edit2 className="w-3 h-3" /> 기본정보 수정
                          </button>
                        )}
                      </div>

                      {editingBasicId === selectedB.id ? (
                        <form onSubmit={handleSaveBasic} className="space-y-4 bg-surface-50 dark:bg-surface-800/50 p-4 rounded-xl border border-surface-200 dark:border-surface-700 animate-fade-in text-left">
                          {/* 이모티콘 선택 */}
                          <div className="space-y-2">
                            <div className="flex items-center justify-between">
                              <span id="emoji-group-label-basic" className="text-xs font-medium text-surface-750 dark:text-surface-300">이모티콘</span>
                              {basicFormData.emoji && (
                                <button
                                  type="button"
                                  onClick={() => setBasicFormData({ ...basicFormData, emoji: undefined })}
                                  className="text-xs text-surface-400 hover:text-primary-500 transition-colors font-medium"
                                >
                                  초기화
                                </button>
                              )}
                            </div>
                            <div 
                              role="group" 
                              aria-labelledby="emoji-group-label-basic" 
                              className="grid grid-cols-6 gap-1 p-2 bg-white dark:bg-surface-900 rounded-xl border border-surface-200 dark:border-surface-700 max-h-36 overflow-y-auto shadow-inner"
                            >
                              {emojiPoolBasic.map((em) => (
                                <button
                                  key={em}
                                  type="button"
                                  aria-pressed={basicFormData.emoji === em}
                                  onClick={() => setBasicFormData({ ...basicFormData, emoji: em })}
                                  className={`text-xl p-1 rounded-lg transition-all hover:bg-primary-100 dark:hover:bg-primary-900/30 ${
                                    basicFormData.emoji === em
                                      ? 'bg-primary-100 dark:bg-primary-900/40 ring-2 ring-primary-500 scale-110'
                                      : ''
                                  }`}
                                  title={em}
                                >
                                  {em}
                                </button>
                              ))}
                            </div>
                          </div>

                          <div className="space-y-3">
                            <div className="grid grid-cols-2 gap-3">
                              <div className="space-y-1">
                                <label htmlFor="basic-name" className="text-xs font-medium text-surface-750 dark:text-surface-300">이름 *</label>
                                <input id="basic-name" required type="text" className="input w-full py-1.5 text-sm bg-white dark:bg-surface-900" value={basicFormData.name} onChange={e => setBasicFormData({...basicFormData, name: e.target.value})} />
                              </div>
                              <div className="space-y-1">
                                <label htmlFor="basic-birthdate" className="text-xs font-medium text-surface-750 dark:text-surface-300">생년월일 *</label>
                                <input id="basic-birthdate" required type="date" className="input w-full py-1.5 text-sm bg-white dark:bg-surface-900" value={basicFormData.birthDate} onChange={e => setBasicFormData({...basicFormData, birthDate: e.target.value})} min="1900-01-01" max={new Date().toISOString().split('T')[0]} />
                              </div>
                            </div>

                            <div className="grid grid-cols-2 gap-3">
                              <div className="space-y-1">
                                <label htmlFor="basic-gender" className="text-xs font-medium text-surface-750 dark:text-surface-300">성별 *</label>
                                <select id="basic-gender" className="input w-full py-1.5 text-sm bg-white dark:bg-surface-900" value={basicFormData.gender} onChange={e => setBasicFormData({...basicFormData, gender: e.target.value as '남'|'여'})}>
                                  <option value="남">남성</option>
                                  <option value="여">여성</option>
                                </select>
                              </div>
                              <div className="space-y-1">
                                <label htmlFor="basic-disability" className="text-xs font-medium text-surface-750 dark:text-surface-300">장애유형 *</label>
                                <select id="basic-disability" className="input w-full py-1.5 text-sm bg-white dark:bg-surface-900" value={basicFormData.disabilityType} onChange={e => setBasicFormData({...basicFormData, disabilityType: e.target.value})}>
                                  <option value="지적">지적장애</option>
                                  <option value="자폐성">자폐성장애</option>
                                  <option value="지체">지체장애</option>
                                  <option value="뇌병변">뇌병변장애</option>
                                  <option value="기타">기타</option>
                                </select>
                              </div>
                            </div>

                            <div className="space-y-1">
                              <label htmlFor="basic-note" className="text-xs font-medium text-surface-750 dark:text-surface-300">특이사항</label>
                              <textarea id="basic-note" className="input w-full min-h-[60px] resize-none py-1.5 text-sm bg-white dark:bg-surface-900" value={basicFormData.note} onChange={e => setBasicFormData({...basicFormData, note: e.target.value})} placeholder="복용 약물, 주의사항 등" />
                            </div>
                          </div>

                          <div className="flex gap-2 pt-2">
                            <button type="button" onClick={handleCancelBasic} className="btn btn-outline flex-1 py-1.5 text-xs">취소</button>
                            <button type="submit" className="btn btn-primary flex-1 py-1.5 text-xs">기본 정보 저장</button>
                          </div>
                        </form>
                      ) : (
                        <div className="grid grid-cols-2 gap-4 bg-surface-50/50 dark:bg-surface-900/30 p-3.5 rounded-xl border border-surface-200/60 dark:border-surface-800/50">
                          <div>
                            <p className="font-semibold text-surface-400 text-xs mb-0.5">생년월일</p>
                            <p className="text-surface-800 dark:text-surface-100 font-medium">{selectedB.birthDate}</p>
                          </div>
                          <div>
                            <p className="font-semibold text-surface-400 text-xs mb-0.5">성별</p>
                            <p className="text-surface-800 dark:text-surface-100 font-medium">{selectedB.gender}</p>
                          </div>
                          <div className="col-span-2">
                            <p className="font-semibold text-surface-400 text-xs mb-0.5">장애유형</p>
                            <p className="text-surface-800 dark:text-surface-100 font-medium">{selectedB.disabilityType}장애</p>
                          </div>
                        </div>
                      )}
                    </div>

                    {/* 섹션 2: 현재 당사자 추가 정보 */}
                    <div className="space-y-3">
                      <div className="flex justify-between items-center">
                        <h5 className="font-bold text-xs text-primary-600 dark:text-primary-400 uppercase tracking-wider">현재 당사자 추가 정보</h5>
                        {editingAdditionalId !== selectedB.id && (
                          <button
                            onClick={() => handleEditAdditional(selectedB)}
                            className="text-xs font-semibold text-primary-500 hover:text-primary-600 flex items-center gap-1 bg-primary-50 hover:bg-primary-100 dark:bg-primary-900/20 dark:hover:bg-primary-900/30 px-2.5 py-1 rounded-lg transition-colors border border-primary-200/50 dark:border-primary-800/30"
                          >
                            <Edit2 className="w-3 h-3" /> 추가정보 수정
                          </button>
                        )}
                      </div>

                      {editingAdditionalId === selectedB.id ? (
                        <form onSubmit={handleSaveAdditional} className="space-y-4 bg-surface-50 dark:bg-surface-800/50 p-4 rounded-xl border border-surface-200 dark:border-surface-700 animate-fade-in text-left">
                          <div className="space-y-3">
                            <div className="grid grid-cols-2 gap-3">
                              <div className="space-y-1">
                                <label htmlFor="additional-hours" className="text-xs font-medium text-surface-750 dark:text-surface-300">월 배정시간(국비) *</label>
                                <select id="additional-hours" className="input w-full py-1.5 text-sm bg-white dark:bg-surface-900" value={additionalFormData.allottedHours} onChange={e => setAdditionalFormData({...additionalFormData, allottedHours: Number(e.target.value) as 132|176})}>
                                  <option value={132}>132시간</option>
                                  <option value={176}>176시간</option>
                                </select>
                              </div>
                              <div className="space-y-1 flex flex-col justify-end">
                                {cityHoursDefault != null ? (
                                  <label className="flex items-center gap-2 cursor-pointer p-1.5 bg-orange-50/50 dark:bg-orange-900/10 rounded-lg border border-orange-100 dark:border-orange-900/30">
                                    <input
                                      type="checkbox"
                                      checked={additionalFormData.cityHours != null}
                                      onChange={e => setAdditionalFormData({
                                        ...additionalFormData,
                                        cityHours: e.target.checked ? cityHoursDefault : null
                                      })}
                                      className="w-4 h-4 text-orange-500 rounded border-surface-300"
                                    />
                                    <span className="text-xs font-semibold text-orange-700 dark:text-orange-400">시비 {cityHoursDefault}h 신청</span>
                                  </label>
                                ) : (
                                  <p className="text-[10px] text-surface-400">시비 기본시간 설정 필요</p>
                                )}
                              </div>
                            </div>

                            <div className="grid grid-cols-2 gap-3">
                              <div className="space-y-1">
                                <label htmlFor="additional-regdate" className="text-xs font-medium text-surface-750 dark:text-surface-300">등록일자 *</label>
                                <input id="additional-regdate" required type="date" className="input w-full py-1.5 text-sm bg-white dark:bg-surface-900" value={additionalFormData.registrationDate} onChange={e => setAdditionalFormData({...additionalFormData, registrationDate: e.target.value})} max={new Date().toISOString().split('T')[0]} />
                              </div>
                              <div className="space-y-1 flex items-center pt-5">
                                <label className="flex items-center gap-2 cursor-pointer">
                                  <input type="checkbox" checked={additionalFormData.isActive} onChange={e => setAdditionalFormData({...additionalFormData, isActive: e.target.checked})} className="w-4 h-4 text-primary-600 rounded border-surface-300" />
                                  <span className="text-sm font-medium text-surface-700 dark:text-surface-300 font-semibold">활성 상태</span>
                                </label>
                              </div>
                            </div>

                            <div className="p-3.5 bg-primary-50/40 dark:bg-primary-900/10 rounded-xl border border-primary-100 dark:border-primary-900/20 space-y-3 mt-2">
                              <span className="text-xs font-bold text-primary-600 dark:text-primary-400">변경 사항 이력 기록</span>
                              <div className="grid grid-cols-2 gap-3">
                                <div className="space-y-1">
                                  <label htmlFor="additional-ym" className="text-xs font-medium text-surface-700 dark:text-surface-300">적용 시작 월 *</label>
                                  <input id="additional-ym" required type="month" className="input w-full py-1 text-xs bg-white dark:bg-surface-900" value={additionalFormData.appliedYearMonth} onChange={e => setAdditionalFormData({ ...additionalFormData, appliedYearMonth: e.target.value })} />
                                </div>
                                <div className="space-y-1">
                                  <label htmlFor="additional-reason" className="text-xs font-medium text-surface-700 dark:text-surface-300">변경 사유 *</label>
                                  <input id="additional-reason" required placeholder="예: 등급 조정" type="text" className="input w-full py-1 text-xs bg-white dark:bg-surface-900" value={additionalFormData.changeReason} onChange={e => setAdditionalFormData({ ...additionalFormData, changeReason: e.target.value })} />
                                </div>
                              </div>
                            </div>
                          </div>

                          <div className="flex gap-2 pt-2">
                            <button type="button" onClick={handleCancelAdditional} className="btn btn-outline flex-1 py-1.5 text-xs">취소</button>
                            <button type="submit" className="btn btn-primary flex-1 py-1.5 text-xs">추가 정보 저장</button>
                          </div>
                        </form>
                      ) : (() => {
                        // 이력에서 현재 월 기준 적용 중인 시비 시간 계산
                        const now = new Date();
                        const currentYM = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
                        const sortedHistory = (selectedB.history || [])
                          .filter(h => h.appliedYearMonth <= currentYM)
                          .sort((a, b) => b.appliedYearMonth.localeCompare(a.appliedYearMonth));
                        const currentHistoryCityHours = sortedHistory[0]?.cityHours;
                        // 이력 기반 값 우선, 없으면 문서 필드 폴백
                        const effectiveCityHours = currentHistoryCityHours ?? selectedB.cityHours;

                        return (
                        <div className="grid grid-cols-2 gap-4 bg-surface-50/50 dark:bg-surface-900/30 p-3.5 rounded-xl border border-surface-200/60 dark:border-surface-800/50">
                          <div>
                            <p className="font-semibold text-surface-400 text-xs mb-0.5">월 배정시간(국비)</p>
                            <p className="text-surface-800 dark:text-surface-100 font-medium">{selectedB.allottedHours}시간</p>
                          </div>
                          <div>
                            <p className="font-semibold text-surface-400 text-xs mb-0.5">시비 시간</p>
                            <p className="text-surface-800 dark:text-surface-100 font-medium">
                              {effectiveCityHours != null && effectiveCityHours > 0
                                ? <span className="text-orange-600 dark:text-orange-400 font-semibold">{effectiveCityHours}시간/일</span>
                                : <span className="text-surface-400">미신청</span>}
                            </p>
                          </div>
                          <div>
                            <p className="font-semibold text-surface-400 text-xs mb-0.5">상태</p>
                            <div className="flex items-center gap-1.5 mt-0.5">
                              <span className={`w-2 h-2 rounded-full ${selectedB.isActive ? 'bg-green-500' : 'bg-surface-450'}`}></span>
                              <p className="text-surface-800 dark:text-surface-100 font-medium">
                                {selectedB.isActive ? '활성' : '비활성'}
                              </p>
                            </div>
                          </div>
                          <div>
                            <p className="font-semibold text-surface-400 text-xs mb-0.5">등록일자</p>
                            <p className="text-surface-800 dark:text-surface-100 font-medium">{selectedB.registrationDate || <span className="text-orange-500">미설정</span>}</p>
                          </div>
                        </div>
                        );
                      })()}
                    </div>

                    {/* 특이사항 */}
                    {editingBasicId !== selectedB.id && selectedB.note && (
                      <div className="space-y-1.5">
                        <p className="font-semibold text-surface-400 text-xs">특이사항</p>
                        <p className="text-surface-800 dark:text-surface-100 font-medium bg-surface-50/50 dark:bg-surface-900/30 p-3 rounded-xl whitespace-pre-wrap border border-surface-200/60 dark:border-surface-800/50">{selectedB.note}</p>
                      </div>
                    )}

                    {/* 섹션 3: 적용 히스토리 타임라인 */}
                    {selectedB.history && selectedB.history.length > 0 && (
                      <div className="border-t border-surface-200 dark:border-surface-700 pt-6">
                        <h5 className="font-bold text-xs text-primary-600 dark:text-primary-400 uppercase tracking-wider mb-4">변경 이력 (적용 히스토리)</h5>
                        <div className="relative border-l-2 border-primary-200 dark:border-primary-800 ml-2 space-y-5">
                          {selectedB.history
                            .slice()
                            .sort((a, b) => b.appliedYearMonth.localeCompare(a.appliedYearMonth))
                            .map((h, i) => {
                              const isCurrentActive = h.isActive;
                              return (
                                <div key={i} className="relative pl-6 group">
                                  {/* 타임라인 점 */}
                                  <span className="absolute -left-[7px] top-1.5 flex h-3 w-3 items-center justify-center rounded-full bg-primary-500 ring-4 ring-white dark:ring-surface-900 group-hover:scale-110 transition-transform"></span>
                                  <div className="flex flex-col gap-1.5 p-3.5 bg-surface-50 dark:bg-surface-800/30 rounded-xl border border-surface-200 dark:border-surface-750 hover:border-primary-400/50 dark:hover:border-primary-500/30 transition-all shadow-sm">
                                    <div className="flex items-center justify-between flex-wrap gap-2">
                                      <span className="text-xs font-extrabold text-primary-600 dark:text-primary-400">{h.appliedYearMonth} 적용분부터</span>
                                      {h.updatedAt && (
                                        <span className="text-[10px] text-surface-400 font-medium">
                                          {new Date(h.updatedAt).toLocaleDateString('ko-KR')} 기록
                                        </span>
                                      )}
                                    </div>
                                    <div className="flex items-center gap-1.5 flex-wrap mt-1">
                                      <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold bg-primary-50 text-primary-600 dark:bg-primary-900/30 dark:text-primary-400 border border-primary-200/50 dark:border-primary-800/50">
                                        국비 {h.allottedHours}시간
                                      </span>
                                      {h.cityHours ? (
                                        <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold bg-orange-50 text-orange-600 dark:bg-orange-900/30 dark:text-orange-400 border border-orange-200/50 dark:border-orange-800/50">
                                          시비 {h.cityHours}시간
                                        </span>
                                      ) : (
                                        <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-medium bg-slate-50 text-slate-500 dark:bg-surface-800 dark:text-surface-400 border border-slate-200/50 dark:border-surface-700">
                                          시비 미신청
                                        </span>
                                      )}
                                      <span className={`inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold border ${
                                        isCurrentActive 
                                          ? 'bg-emerald-50 text-emerald-600 border-emerald-200/50 dark:bg-emerald-900/20 dark:text-emerald-450 dark:border-emerald-800/30' 
                                          : 'bg-rose-50 text-rose-600 border-rose-200/50 dark:bg-rose-900/20 dark:text-rose-450 dark:border-rose-800/30'
                                      }`}>
                                        {isCurrentActive ? '활성' : '비활성'}
                                      </span>
                                    </div>
                                    {h.reason && (
                                      <div className="mt-2 text-[11px] text-surface-500 dark:text-surface-400 bg-white dark:bg-surface-800/40 p-2 rounded-lg border border-surface-150 dark:border-surface-700/50 italic">
                                        사유: {h.reason}
                                      </div>
                                    )}
                                  </div>
                                </div>
                              );
                            })}
                        </div>
                      </div>
                    )}
                  </div>

                </div>
              );
            })() : (
            <div className="glass-card p-12 flex flex-col items-center justify-center text-center h-full min-h-[300px] border-dashed border-2 border-surface-200 dark:border-surface-700 bg-surface-50/50 dark:bg-surface-900/20">
              <div className="w-16 h-16 rounded-full bg-surface-100 dark:bg-surface-800 flex items-center justify-center mb-4">
                <UserIcon className="w-8 h-8 text-surface-400" />
              </div>
              <h3 className="text-lg font-bold text-surface-900 dark:text-surface-100 mb-1">당사자 정보</h3>
              <p className="text-surface-500 dark:text-surface-400 text-sm max-w-[200px]">
                왼쪽 목록에서 이용자를 선택하면 상세 정보가 표시됩니다
              </p>
            </div>
          )}
        </div>
      </div>

      {/* Bulk Input Modal */}
      {isBulkInputModalOpen && (
        <Suspense fallback={null}>
          <BeneficiaryBulkInputModal
            isOpen={isBulkInputModalOpen}
            onClose={() => setIsBulkInputModalOpen(false)}
            existingBeneficiaries={beneficiaries}
            organizationId={userData?.organizationId || ''}
            onSuccess={fetchData}
          />
        </Suspense>
      )}
    </div>
  );
}

export default function BeneficiaryManagerWrapped() {
  return (
    <ErrorBoundary>
      <BeneficiaryManager />
    </ErrorBoundary>
  );
}
