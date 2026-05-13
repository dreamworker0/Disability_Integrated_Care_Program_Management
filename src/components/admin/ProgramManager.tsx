import type { Program } from '../../types/program';
import { PROGRAM_MAIN_CATEGORIES } from '../../types/program';
import { Plus, Edit2, Trash2, Loader2, Download, Upload, FileSpreadsheet, X, TableProperties, Search } from 'lucide-react';
import ProgramBulkInputModal from './ProgramBulkInputModal';
import { useProgramFacade } from '../../hooks/programManager/useProgramFacade';
import ErrorBoundary from '../common/ErrorBoundary';

function ProgramManager() {
  const {
    programs,
    loading,
    saving,
    uploading,
    fetchData,
    handleToggleActive,
    handleExcelDownload,
    userData,
    
    searchTerm, setSearchTerm,
    selectedProgramId, setSelectedProgramId,
    editingId, setEditingId,
    showAddForm, setShowAddForm,
    formData, setFormData,
    bulkModalOpen, setBulkModalOpen,
    bulkGridModalOpen, setBulkGridModalOpen,
    selectedFile, setSelectedFile,
    fileInputRef,

    filteredPrograms,
    grouped,

    openAdd,
    openEdit,
    handleCancelEdit,
    onSaveSubmit,
    onDeleteClick,
    onDeleteAllClick,
    handleFileSelect,
    onExcelUploadClick,
    uploadResult,
    closeBulkModal
  } = useProgramFacade();

  const renderFormFields = () => (
    <div className="space-y-4">
      <div className="space-y-1">
        <label className="text-xs font-medium text-surface-700 dark:text-surface-300">대분류 *</label>
        <select
          className="input w-full py-1.5 text-sm"
          value={formData.mainCategory}
          onChange={e => setFormData({ ...formData, mainCategory: e.target.value })}
        >
          {PROGRAM_MAIN_CATEGORIES.map(c => (
            <option key={c} value={c}>{c}</option>
          ))}
        </select>
      </div>
      <div className="space-y-1">
        <label className="text-xs font-medium text-surface-700 dark:text-surface-300">중분류</label>
        <input
          type="text"
          className="input w-full py-1.5 text-sm"
          placeholder="예: 일상, 체육, 미술"
          value={formData.midCategory}
          onChange={e => setFormData({ ...formData, midCategory: e.target.value })}
        />
      </div>
      <div className="space-y-1">
        <label className="text-xs font-medium text-surface-700 dark:text-surface-300">소분류 (프로그램명) *</label>
        <input
          required
          type="text"
          className="input w-full py-1.5 text-sm"
          placeholder="예: 요리(간식 및 쿠킹)"
          value={formData.subCategory}
          onChange={e => setFormData({ ...formData, subCategory: e.target.value })}
        />
      </div>
      <div className="flex items-center pt-2">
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
      <div className="flex gap-2 pt-6 mt-6 border-t border-surface-200 dark:border-surface-700">
        <button type="button" onClick={handleCancelEdit} className="btn btn-outline flex-1">
          취소
        </button>
        <button type="submit" disabled={saving} className="btn btn-primary flex-1">
          {saving ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : null}
          저장
        </button>
      </div>
    </div>
  );

  return (
    <div className="space-y-6 animate-fade-in">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h1 className="text-2xl font-bold text-surface-900 dark:text-surface-50 flex items-center gap-2">
            <svg className="w-6 h-6 text-primary-500" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" d="M8.25 6.75h12M8.25 12h12m-12 5.25h12M3.75 6.75h.007v.008H3.75V6.75Zm.375 0a.375.375 0 1 1-.75 0 .375.375 0 0 1 .75 0ZM3.75 12h.007v.008H3.75V12Zm.375 0a.375.375 0 1 1-.75 0 .375.375 0 0 1 .75 0Zm-.375 5.25h.007v.008H3.75v-.008Zm.375 0a.375.375 0 1 1-.75 0 .375.375 0 0 1 .75 0Z" />
            </svg>
            프로그램 분류표
            <span className="text-sm font-normal text-surface-500 bg-surface-100 dark:bg-surface-800 px-2 py-0.5 rounded-full ml-2">
              전체: {filteredPrograms.length}개
            </span>
          </h1>
          <p className="text-surface-500 dark:text-surface-400 mt-1">활동 프로그램의 대분류·중분류·소분류를 관리합니다.</p>
        </div>
        <div className="flex gap-2 w-full sm:w-auto">
          <button onClick={onDeleteAllClick} className="btn btn-outline text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20 hover:text-red-600 hover:border-red-500 w-full sm:w-auto shadow-sm">
            <Trash2 className="w-4 h-4 mr-2" />
            일괄 삭제
          </button>
          <button onClick={() => { setSelectedFile(null); setBulkModalOpen(true); }} className="btn btn-outline w-full sm:w-auto shadow-sm">
            <FileSpreadsheet className="w-4 h-4 mr-2" />
            일괄 업로드
          </button>
          <button onClick={() => setBulkGridModalOpen(true)} className="btn btn-outline w-full sm:w-auto shadow-sm">
            <TableProperties className="w-4 h-4 mr-2" />
            프로그램 일괄 등록
          </button>
          <button onClick={openAdd} className="btn btn-primary w-full sm:w-auto shadow-sm">
            <Plus className="w-4 h-4 mr-2" />
            프로그램 추가
          </button>
        </div>
      </div>

      <div className="flex flex-col xl:flex-row gap-6 items-start">
        {/* 좌측 리스트 영역 */}
        <div className="flex-1 w-full min-w-0 flex flex-col gap-4">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-surface-400" />
            <input
              type="text"
              placeholder="프로그램명(소분류), 대분류, 중분류 검색..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="input w-full pl-10"
            />
          </div>

          {loading ? (
            <div className="flex justify-center p-12">
              <Loader2 className="w-8 h-8 animate-spin text-primary-500" />
            </div>
          ) : filteredPrograms.length === 0 ? (
            <div className="card p-12 text-center text-surface-500">
              검색 결과가 없습니다.
            </div>
          ) : (
            <div className="space-y-6">
              {grouped.map(({ category, items }) => (
                <div key={category} className="space-y-3">
                  <div className="sticky top-0 z-30 -mx-4 lg:-mx-6 px-4 lg:px-6 py-2 bg-surface-50/95 dark:bg-surface-950/95 backdrop-blur-md flex items-center gap-2 border-b border-surface-200 dark:border-surface-800">
                    <span className="font-bold text-surface-800 dark:text-surface-200">{category}</span>
                    <span className="text-xs px-2.5 py-0.5 bg-white dark:bg-surface-800 text-surface-600 dark:text-surface-300 rounded-full border border-surface-200 dark:border-surface-700 font-medium shadow-sm">
                      {items.length}
                    </span>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
                    {items.map(p => (
                      <div
                        key={p.id}
                        className={`glass-card p-4 hover:shadow-glass-lg transition-all cursor-pointer ${!p.isActive ? 'opacity-80 border-l-4 border-surface-400' : ''} ${selectedProgramId === p.id ? 'ring-2 ring-primary-500 bg-primary-50/50 dark:bg-primary-900/20' : ''}`}
                        onClick={() => { setSelectedProgramId(p.id); setShowAddForm(false); setEditingId(null); }}
                      >
                        <div className="flex justify-between items-start gap-4">
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-2 flex-wrap mb-1">
                              <p className="font-bold text-surface-900 dark:text-surface-100 truncate">{p.subCategory}</p>
                              {!p.isActive && <span className="badge badge-neutral text-xs">비활성</span>}
                            </div>
                            <p className="text-sm text-surface-500 truncate">
                              {p.midCategory ? `${p.midCategory}` : '중분류 없음'}
                            </p>
                          </div>
                          <div className="flex flex-col items-end gap-2 flex-shrink-0">
                            <button
                              onClick={(e) => { e.stopPropagation(); handleToggleActive(p); }}
                              className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors focus:outline-none ${p.isActive ? 'bg-primary-500' : 'bg-surface-200 dark:bg-surface-700'}`}
                            >
                              <span className={`inline-block h-3 w-3 transform rounded-full bg-white shadow transition-transform ${p.isActive ? 'translate-x-5' : 'translate-x-1'}`} />
                            </button>
                            <button onClick={(e) => { e.stopPropagation(); onDeleteClick(p); }} className="btn-icon btn-sm text-surface-400 hover:text-red-500 p-0">
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* 우측 상세 패널 */}
        <div className="w-full xl:w-[400px] lg:w-[380px] shrink-0 sticky top-24">
          {showAddForm ? (
            <div className="glass-card p-6 border-t-4 border-t-primary-500 animate-fade-in shadow-glass-lg">
              <div className="flex justify-between items-start mb-6">
                <h3 className="text-lg font-bold text-surface-900 dark:text-surface-100">새 프로그램 추가</h3>
                <button onClick={handleCancelEdit} className="text-surface-400 hover:text-surface-600 bg-surface-50 hover:bg-surface-100 dark:bg-surface-800 dark:hover:bg-surface-700 p-1.5 rounded-lg">
                  <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M6 18 18 6M6 6l12 12" />
                  </svg>
                </button>
              </div>
              <form id="program-add-form" onSubmit={onSaveSubmit}>
                {renderFormFields()}
              </form>
            </div>
          ) : selectedProgramId ? (
            (() => {
              const selectedP = programs.find(p => p.id === selectedProgramId);
              if (!selectedP) return null;

              return (
                <div className="glass-card p-6 border-t-4 border-t-primary-500 animate-fade-in shadow-glass-lg">
                  <div className="flex justify-between items-start mb-6">
                    <h3 className="text-lg font-bold text-surface-900 dark:text-surface-100">프로그램 상세 정보</h3>
                    <div className="flex items-center gap-2">
                      {editingId !== selectedP.id && (
                        <button onClick={() => openEdit(selectedP)} className="text-surface-400 hover:text-primary-600 bg-surface-50 hover:bg-surface-100 dark:bg-surface-800 dark:hover:bg-surface-700 p-1.5 rounded-lg" title="정보 수정">
                          <Edit2 className="w-4 h-4" />
                        </button>
                      )}
                      <button onClick={() => setSelectedProgramId(null)} className="text-surface-400 hover:text-surface-600 bg-surface-50 hover:bg-surface-100 dark:bg-surface-800 dark:hover:bg-surface-700 p-1.5 rounded-lg" title="닫기">
                        <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
                          <path strokeLinecap="round" strokeLinejoin="round" d="M6 18 18 6M6 6l12 12" />
                        </svg>
                      </button>
                    </div>
                  </div>

                  <div className="flex flex-col items-center text-center mb-8">
                    <div className="w-16 h-16 rounded-full bg-primary-100 dark:bg-primary-900/30 text-primary-600 dark:text-primary-400 flex items-center justify-center mb-4">
                      <TableProperties className="w-8 h-8" />
                    </div>
                    {editingId === selectedP.id ? (
                      <form id="program-edit-form" onSubmit={onSaveSubmit} className="w-full mt-2 text-left bg-surface-50 dark:bg-surface-800/50 p-4 rounded-xl border border-surface-200 dark:border-surface-700">
                        {renderFormFields()}
                      </form>
                    ) : (
                      <>
                        <h4 className="text-xl font-bold text-surface-900 dark:text-surface-100">{selectedP.subCategory}</h4>
                        <div className="flex gap-2 mt-3">
                          {!selectedP.isActive && <span className="badge badge-neutral">비활성</span>}
                        </div>
                      </>
                    )}
                  </div>

                  {/* 상세 정보 (편집 모드가 아닐 때만 표시) */}
                  {editingId !== selectedP.id && (
                    <div className="space-y-4 border-t border-surface-200 dark:border-surface-700 pt-6 text-sm">
                      <div className="grid grid-cols-2 gap-4">
                        <div>
                          <p className="font-semibold text-surface-500 dark:text-surface-400 mb-1">대분류</p>
                          <p className="text-surface-900 dark:text-surface-100 font-medium">{selectedP.mainCategory}</p>
                        </div>
                        <div>
                          <p className="font-semibold text-surface-500 dark:text-surface-400 mb-1">중분류</p>
                          <p className="text-surface-900 dark:text-surface-100 font-medium">{selectedP.midCategory || '-'}</p>
                        </div>
                        <div className="col-span-2">
                          <p className="font-semibold text-surface-500 dark:text-surface-400 mb-1">소분류 (프로그램명)</p>
                          <p className="text-surface-900 dark:text-surface-100 font-medium">{selectedP.subCategory}</p>
                        </div>
                        <div className="col-span-2 flex items-center justify-between bg-surface-50 dark:bg-surface-800/50 p-3 rounded-lg mt-2">
                          <span className="font-semibold text-surface-700 dark:text-surface-300">현재 상태</span>
                          <div className="flex items-center gap-2">
                            <span className={selectedP.isActive ? "text-primary-600 font-bold" : "text-surface-500 font-bold"}>
                              {selectedP.isActive ? "활성" : "비활성"}
                            </span>
                            <button
                              onClick={() => handleToggleActive(selectedP)}
                              className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors focus:outline-none ${selectedP.isActive ? 'bg-primary-500' : 'bg-surface-300 dark:bg-surface-600'}`}
                            >
                              <span className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${selectedP.isActive ? 'translate-x-6' : 'translate-x-1'}`} />
                            </button>
                          </div>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              );
            })()
          ) : (
            <div className="glass-card p-12 flex flex-col items-center justify-center text-center h-full min-h-[300px] border-dashed border-2 border-surface-200 dark:border-surface-700 bg-surface-50/50 dark:bg-surface-900/20">
              <div className="w-16 h-16 rounded-full bg-surface-100 dark:bg-surface-800 flex items-center justify-center mb-4">
                <TableProperties className="w-8 h-8 text-surface-400" />
              </div>
              <h3 className="text-lg font-bold text-surface-900 dark:text-surface-100 mb-1">프로그램 상세 정보</h3>
              <p className="text-surface-500 dark:text-surface-400 text-sm max-w-[200px]">
                왼쪽 목록에서 프로그램을 선택하면 상세 정보가 표시됩니다
              </p>
            </div>
          )}
        </div>
      </div>

      {/* 일괄 업로드 모달 */}
      {bulkModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm animate-fade-in">
          <div className="bg-white dark:bg-surface-900 rounded-2xl shadow-xl w-full max-w-lg max-h-[90vh] overflow-hidden flex flex-col">
            <div className="px-6 py-4 bg-primary-600 flex items-center justify-between">
              <h2 className="text-lg font-bold text-white flex items-center gap-2">
                <FileSpreadsheet className="w-5 h-5" />
                프로그램 일괄 업로드
              </h2>
              <button
                onClick={closeBulkModal}
                className="text-white/80 hover:text-white transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 space-y-6 overflow-y-auto">
              <div className="flex gap-4">
                <div className="flex-shrink-0 w-7 h-7 rounded-full bg-primary-100 dark:bg-primary-900/40 text-primary-600 dark:text-primary-400 flex items-center justify-center text-sm font-bold">1</div>
                <div className="flex-1 space-y-3">
                  <p className="font-semibold text-surface-900 dark:text-surface-50">엑셀 파일 다운로드</p>
                  <p className="text-sm text-surface-500 dark:text-surface-400">이미 등록된 프로그램이 포함된 파일을 다운받아 새 행을 추가하세요.</p>
                  <button
                    onClick={handleExcelDownload}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-primary-600 hover:bg-primary-700 text-white text-sm font-medium transition-colors shadow-sm"
                  >
                    <Download className="w-4 h-4" />
                    현재 데이터 엑셀로 내보내기
                  </button>
                </div>
              </div>

              <div className="border-t border-surface-100 dark:border-surface-800" />

              <div className="flex gap-4">
                <div className="flex-shrink-0 w-7 h-7 rounded-full bg-primary-100 dark:bg-primary-900/40 text-primary-600 dark:text-primary-400 flex items-center justify-center text-sm font-bold">2</div>
                <div className="flex-1 space-y-3">
                  <p className="font-semibold text-surface-900 dark:text-surface-50">엑셀에 프로그램 정보 추가</p>
                  <p className="text-sm text-surface-500 dark:text-surface-400">각 열을 아래 형식에 맞게 작성하세요. <span className="font-medium text-surface-700 dark:text-surface-300">대분류와 소분류는 필수입니다.</span></p>
                  <div className="overflow-x-auto rounded-lg border border-surface-200 dark:border-surface-700">
                    <table className="w-full text-xs">
                      <thead>
                        <tr className="bg-surface-50 dark:bg-surface-800">
                          {['대분류', '중분류', '소분류', '활성여부(Y/N)'].map(h => (
                            <th key={h} className="px-3 py-2 text-left font-semibold text-surface-600 dark:text-surface-300 border-b border-surface-200 dark:border-surface-700">{h}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        <tr className="text-surface-500 dark:text-surface-400">
                          <td className="px-3 py-2">내부</td>
                          <td className="px-3 py-2"></td>
                          <td className="px-3 py-2">요리활동(샘플)</td>
                          <td className="px-3 py-2">Y</td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                  <p className="text-xs text-surface-400">대분류 가능 값: <code className="bg-surface-100 dark:bg-surface-800 px-1 rounded">내부</code> / <code className="bg-surface-100 dark:bg-surface-800 px-1 rounded">외부</code> / <code className="bg-surface-100 dark:bg-surface-800 px-1 rounded">협력</code> / <code className="bg-surface-100 dark:bg-surface-800 px-1 rounded">송영</code> / <code className="bg-surface-100 dark:bg-surface-800 px-1 rounded">기타</code></p>
                </div>
              </div>

              <div className="border-t border-surface-100 dark:border-surface-800" />

              <div className="flex gap-4">
                <div className="flex-shrink-0 w-7 h-7 rounded-full bg-primary-100 dark:bg-primary-900/40 text-primary-600 dark:text-primary-400 flex items-center justify-center text-sm font-bold">3</div>
                <div className="flex-1 space-y-3">
                  <p className="font-semibold text-surface-900 dark:text-surface-50">엑셀 파일 업로드</p>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className={`w-full rounded-xl border-2 border-dashed p-6 flex flex-col items-center gap-3 cursor-pointer transition-all ${selectedFile
                        ? 'border-primary-400 bg-primary-50 dark:bg-primary-900/20'
                        : 'border-surface-300 dark:border-surface-600 bg-surface-50 dark:bg-surface-800/50 hover:border-primary-400 hover:bg-primary-50 dark:hover:bg-primary-900/20'
                      }`}
                  >
                    {selectedFile ? (
                      <>
                        <FileSpreadsheet className="w-8 h-8 text-primary-500" />
                        <div className="text-center">
                          <p className="text-sm font-semibold text-primary-600 dark:text-primary-400">{selectedFile.name}</p>
                          <p className="text-xs text-primary-500 dark:text-primary-500 mt-0.5">클릭하여 다른 파일로 변경</p>
                        </div>
                      </>
                    ) : (
                      <>
                        <Upload className="w-8 h-8 text-surface-400" />
                        <div className="text-center">
                          <p className="text-sm font-semibold text-surface-700 dark:text-surface-300">파일 첨부하기</p>
                          <p className="text-xs text-surface-400 mt-0.5">.xlsx 또는 .xls 파일을 클릭하여 선택하세요</p>
                        </div>
                      </>
                    )}
                  </button>
                  <input ref={fileInputRef} type="file" accept=".xlsx,.xls" onChange={handleFileSelect} className="hidden" />
                </div>
              </div>

              {uploadResult && (
                <>
                  <div className="border-t border-surface-100 dark:border-surface-800" />
                  <div className="flex gap-4">
                    <div className="flex-shrink-0 w-7 h-7 rounded-full bg-primary-100 dark:bg-primary-900/40 text-primary-600 dark:text-primary-400 flex items-center justify-center text-sm font-bold">
                      <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" d="M11.25 11.25l.041-.02a.75.75 0 011.063.852l-.708 2.836a.75.75 0 001.063.853l.041-.021M21 12a9 9 0 11-18 0 9 9 0 0118 0zm-9-3.75h.008v.008H12V8.25z" />
                      </svg>
                    </div>
                    <div className="flex-1 space-y-3">
                      <p className="font-semibold text-surface-900 dark:text-surface-50">업로드 처리 결과</p>
                      <p className="text-sm text-surface-500 dark:text-surface-400">
                        총 {uploadResult.addedCount + uploadResult.skippedCount + uploadResult.errors.length}개 행 중 <span className="text-green-600 font-bold">{uploadResult.addedCount + uploadResult.skippedCount}개</span> 성공
                        {uploadResult.errors.length > 0 && (
                          <span className="text-red-500 font-bold ml-1">오류 {uploadResult.errors.length}건 발생</span>
                        )}
                      </p>
                      {uploadResult.errors.length > 0 && (
                        <div className="mt-2 p-3 bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-lg max-h-40 overflow-y-auto">
                          <ul className="text-sm text-red-600 dark:text-red-400 space-y-1 list-disc pl-4">
                            {uploadResult.errors.map((err, i) => (
                              <li key={i}>
                                <strong>{err.row}행</strong>: {err.reason}
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}
                    </div>
                  </div>
                </>
              )}
            </div>

            <div className="px-6 py-4 border-t border-surface-100 dark:border-surface-800 bg-surface-50 dark:bg-surface-800/30 flex justify-end gap-3">
              <button type="button" onClick={closeBulkModal} className="btn btn-outline" disabled={uploading}>닫기</button>
              <button type="button" onClick={onExcelUploadClick} disabled={!selectedFile || uploading} className="btn btn-primary">
                {uploading ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : <Upload className="w-4 h-4 mr-2" />}
                {uploading ? '업로드 중...' : '업로드'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 프로그램 일괄 등록 모달 */}
      <ProgramBulkInputModal
        isOpen={bulkGridModalOpen}
        onClose={() => setBulkGridModalOpen(false)}
        existingPrograms={programs}
        organizationId={userData?.organizationId || ''}
        onSuccess={fetchData}
      />
    </div>
  );
}


export default function ProgramManagerWrapped() {
  return (
    <ErrorBoundary>
      <ProgramManager />
    </ErrorBoundary>
  );
}
