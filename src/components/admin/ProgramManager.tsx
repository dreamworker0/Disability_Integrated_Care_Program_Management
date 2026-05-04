import { useState, useEffect, useRef } from 'react';
import { useAuth } from '../../hooks/useAuth';
import { getPrograms, addProgram, updateProgram, deleteProgram, bulkAddPrograms } from '../../lib/firestore/programs';
import type { Program, ProgramFormData } from '../../types/program';
import { PROGRAM_MAIN_CATEGORIES } from '../../types/program';
import { Plus, Edit2, Trash2, Loader2, Download, Upload, FileSpreadsheet, X, TableProperties, Search } from 'lucide-react';
import { useConfirmStore } from '../../store/useConfirmStore';
import { useToastStore } from '../../store/useToastStore';
import { downloadProgramsExcel } from '../../lib/excelExport';
import ProgramBulkInputModal from './ProgramBulkInputModal';

const EMPTY_FORM: ProgramFormData = {
  mainCategory: '직접제공_내부',
  midCategory: '',
  subCategory: '',
  isActive: true,
};

export default function ProgramManager() {
  const { userData } = useAuth();
  const [programs, setPrograms] = useState<Program[]>([]);
  const [loading, setLoading] = useState(true);

  // 패널 및 폼 상태
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedProgramId, setSelectedProgramId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [showAddForm, setShowAddForm] = useState(false);

  const [formData, setFormData] = useState<ProgramFormData>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [bulkModalOpen, setBulkModalOpen] = useState(false);
  const [bulkGridModalOpen, setBulkGridModalOpen] = useState(false);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const confirm = useConfirmStore(state => state.confirm);
  const showToast = useToastStore(state => state.showToast);

  const fetchData = async () => {
    if (!userData?.organizationId) return;
    try {
      setLoading(true);
      setPrograms(await getPrograms(userData.organizationId));
    } catch (err) {
      console.error('fetchData error:', err);
      showToast('데이터를 불러오는데 실패했습니다.', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userData?.organizationId]);

  const openAdd = () => {
    setSelectedProgramId(null);
    setEditingId(null);
    setFormData(EMPTY_FORM);
    setShowAddForm(true);
  };

  const openEdit = (p: Program) => {
    setEditingId(p.id);
    setFormData({ mainCategory: p.mainCategory, midCategory: p.midCategory, subCategory: p.subCategory, isActive: p.isActive });
    setShowAddForm(false);
  };

  const handleCancelEdit = () => {
    setEditingId(null);
    setShowAddForm(false);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!userData?.organizationId) {
      showToast('기관 정보를 불러올 수 없습니다. 다시 로그인해 주세요.', 'error');
      return;
    }
    setSaving(true);
    try {
      if (editingId) {
        await updateProgram(editingId, formData);
        showToast('수정되었습니다.', 'success');
      } else {
        await addProgram(userData.organizationId, formData);
        showToast('등록되었습니다.', 'success');
      }
      handleCancelEdit();
      fetchData();
    } catch (err) {
      console.error('handleSave error:', err);
      showToast('저장에 실패했습니다.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (p: Program) => {
    const ok = await confirm({
      title: '삭제 확인',
      message: `'${p.subCategory}' 프로그램을 삭제하시겠습니까?\n이 작업은 되돌릴 수 없습니다.`,
      confirmText: '삭제',
      confirmColor: 'danger',
    });
    if (!ok) return;
    try {
      await deleteProgram(p.id);
      showToast('삭제되었습니다.', 'success');
      if (selectedProgramId === p.id) {
        setSelectedProgramId(null);
        setShowAddForm(false);
      }
      fetchData();
    } catch (err) {
      console.error('handleDelete error:', err);
      showToast('삭제에 실패했습니다.', 'error');
    }
  };

  const handleDeleteAll = async () => {
    if (programs.length === 0) {
      showToast('삭제할 프로그램이 없습니다.', 'info');
      return;
    }
    const ok = await confirm({
      title: '전체 삭제 확인',
      message: `모든 프로그램 분류(${programs.length}개)를 삭제하시겠습니까?\n이 작업은 되돌릴 수 없습니다.`,
      confirmText: '전체 삭제',
      confirmColor: 'danger',
    });
    if (!ok) return;

    setLoading(true);
    try {
      await Promise.all(programs.map(p => deleteProgram(p.id)));
      showToast('모든 프로그램이 삭제되었습니다.', 'success');
      setSelectedProgramId(null);
      setShowAddForm(false);
      fetchData();
    } catch (err) {
      console.error('handleDeleteAll error:', err);
      showToast('전체 삭제에 실패했습니다.', 'error');
      setLoading(false);
    }
  };

  const handleToggleActive = async (p: Program) => {
    try {
      await updateProgram(p.id, { isActive: !p.isActive });
      setPrograms(prev => prev.map(x => x.id === p.id ? { ...x, isActive: !p.isActive } : x));
    } catch (err) {
      console.error('handleToggleActive error:', err);
      showToast('상태 변경에 실패했습니다.', 'error');
    }
  };

  const handleExcelDownload = async () => {
    try {
      await downloadProgramsExcel(programs, '프로그램_분류표');
    } catch (err) {
      console.error('handleExcelDownload error:', err);
      showToast('엑셀 다운로드에 실패했습니다.', 'error');
    }
  };

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    setSelectedFile(e.target.files?.[0] || null);
    e.target.value = '';
  };

  const handleExcelUpload = async () => {
    if (!selectedFile || !userData?.organizationId) return;

    setUploading(true);
    try {
      const XLSX = await import('xlsx');
      const buffer = await selectedFile.arrayBuffer();
      const wb = XLSX.read(buffer, { type: 'array' });
      const ws = wb.Sheets[wb.SheetNames[0]];
      const rawRows = XLSX.utils.sheet_to_json<Record<string, string>>(ws);

      const validMainCategories = new Set(PROGRAM_MAIN_CATEGORIES as unknown as string[]);
      const parsed: ProgramFormData[] = [];
      const invalidRows: number[] = [];

      rawRows.forEach((row, idx) => {
        const mainCategory = (row['대분류'] || '').trim();
        const midCategory = (row['중분류'] || '').trim();
        const subCategory = (row['소분류'] || '').trim();
        const isActiveStr = (row['활성여부(Y/N)'] || 'Y').trim().toUpperCase();

        if (!validMainCategories.has(mainCategory) || !subCategory) {
          invalidRows.push(idx + 2);
          return;
        }
        parsed.push({ mainCategory, midCategory, subCategory, isActive: isActiveStr !== 'N' });
      });

      if (parsed.length === 0) {
        showToast(`유효한 데이터가 없습니다. ${invalidRows.length > 0 ? `(오류 행: ${invalidRows.join(', ')})` : ''}`, 'error');
        return;
      }

      const { addedCount, skippedCount } = await bulkAddPrograms(userData.organizationId, parsed);
      const msg = `${addedCount}건 추가됨 / ${skippedCount}건 건너뜀${invalidRows.length > 0 ? ` / ${invalidRows.length}건 형식오류(행: ${invalidRows.slice(0, 5).join(',')})` : ''}`;
      showToast(msg, 'success');
      setBulkModalOpen(false);
      setSelectedFile(null);
      fetchData();
    } catch (err) {
      console.error('handleExcelUpload error:', err);
      showToast('엑셀 파일 처리 중 오류가 발생했습니다.', 'error');
    } finally {
      setUploading(false);
    }
  };

  const filteredPrograms = programs.filter(p =>
    p.subCategory.includes(searchTerm) ||
    (p.midCategory || '').includes(searchTerm) ||
    p.mainCategory.includes(searchTerm)
  );

  const grouped = PROGRAM_MAIN_CATEGORIES.map(cat => ({
    category: cat,
    items: filteredPrograms.filter(p => p.mainCategory === cat),
  })).filter(g => g.items.length > 0);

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
      <div className="flex gap-2 pt-2">
        <button type="button" onClick={handleCancelEdit} className="btn-secondary flex-1 py-1.5 text-sm">
          취소
        </button>
        <button type="submit" disabled={saving} className="btn-primary flex-1 py-1.5 text-sm">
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
          <button onClick={handleDeleteAll} className="btn btn-outline text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20 hover:text-red-600 hover:border-red-500 w-full sm:w-auto shadow-sm">
            <Trash2 className="w-4 h-4 mr-2" />
            일괄 삭제
          </button>
          <button onClick={() => { setSelectedFile(null); setBulkModalOpen(true); }} className="btn btn-outline w-full sm:w-auto shadow-sm">
            <FileSpreadsheet className="w-4 h-4 mr-2" />
            일괄 업로드
          </button>
          <button onClick={() => setBulkGridModalOpen(true)} className="btn btn-secondary w-full sm:w-auto shadow-sm text-primary-700 dark:text-primary-400">
            <TableProperties className="w-4 h-4 mr-2" />
            프로그램 일괄 등록
          </button>
          <button onClick={openAdd} className="btn btn-primary w-full sm:w-auto shadow-sm">
            <Plus className="w-5 h-5 mr-2" />
            프로그램 추가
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
                            <button onClick={(e) => { e.stopPropagation(); handleDelete(p); }} className="btn-icon btn-sm text-surface-400 hover:text-red-500 p-0">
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
        <div className="w-full lg:w-[380px] xl:w-[440px] flex-shrink-0 sticky top-24">
          {showAddForm ? (
            <div className="glass-card p-6 border-t-4 border-t-primary-500 animate-fade-in shadow-glass-lg">
              <div className="flex justify-between items-start mb-6">
                <h3 className="text-lg font-bold text-surface-900 dark:text-surface-100">새 프로그램 추가</h3>
                <button onClick={handleCancelEdit} className="text-surface-400 hover:text-surface-600 bg-surface-50 hover:bg-surface-100 dark:bg-surface-800 dark:hover:bg-surface-700 p-1.5 rounded-lg">
                  <X className="w-5 h-5" />
                </button>
              </div>
              <form id="program-add-form" onSubmit={handleSave}>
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
                        <X className="w-5 h-5" />
                      </button>
                    </div>
                  </div>

                  {editingId === selectedP.id ? (
                    <form id="program-edit-form" onSubmit={handleSave} className="w-full mt-2 text-left bg-surface-50 dark:bg-surface-800/50 p-4 rounded-xl border border-surface-200 dark:border-surface-700">
                      {renderFormFields()}
                    </form>
                  ) : (
                    <>
                      <div className="flex flex-col items-center text-center mb-6">
                        <div className="w-16 h-16 rounded-full bg-primary-100 dark:bg-primary-900/30 text-primary-600 dark:text-primary-400 flex items-center justify-center mb-4">
                          <svg className="w-8 h-8" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
                            <path strokeLinecap="round" strokeLinejoin="round" d="M8.25 6.75h12M8.25 12h12m-12 5.25h12M3.75 6.75h.007v.008H3.75V6.75Zm.375 0a.375.375 0 1 1-.75 0 .375.375 0 0 1 .75 0ZM3.75 12h.007v.008H3.75V12Zm.375 0a.375.375 0 1 1-.75 0 .375.375 0 0 1 .75 0Zm-.375 5.25h.007v.008H3.75v-.008Zm.375 0a.375.375 0 1 1-.75 0 .375.375 0 0 1 .75 0Z" />
                          </svg>
                        </div>
                        <h4 className="text-xl font-bold text-surface-900 dark:text-surface-100">{selectedP.subCategory}</h4>
                        <div className="flex gap-2 mt-2">
                          {!selectedP.isActive && <span className="badge badge-neutral">비활성</span>}
                        </div>
                      </div>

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
                    </>
                  )}
                </div>
              );
            })()
          ) : (
            <div className="glass-card p-12 flex flex-col items-center justify-center text-center h-full min-h-[300px] border-dashed border-2 border-surface-200 dark:border-surface-700 bg-surface-50/50 dark:bg-surface-900/20">
              <div className="w-16 h-16 rounded-full bg-surface-100 dark:bg-surface-800 flex items-center justify-center mb-4">
                <svg className="w-8 h-8 text-surface-400" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M8.25 6.75h12M8.25 12h12m-12 5.25h12M3.75 6.75h.007v.008H3.75V6.75Zm.375 0a.375.375 0 1 1-.75 0 .375.375 0 0 1 .75 0ZM3.75 12h.007v.008H3.75V12Zm.375 0a.375.375 0 1 1-.75 0 .375.375 0 0 1 .75 0Zm-.375 5.25h.007v.008H3.75v-.008Zm.375 0a.375.375 0 1 1-.75 0 .375.375 0 0 1 .75 0Z" />
                </svg>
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
          <div className="bg-white dark:bg-surface-900 rounded-2xl shadow-xl w-full max-w-lg overflow-hidden flex flex-col">
            <div className="px-6 py-4 bg-primary-600 flex items-center justify-between">
              <h2 className="text-lg font-bold text-white flex items-center gap-2">
                <FileSpreadsheet className="w-5 h-5" />
                프로그램 일괄 업로드
              </h2>
              <button
                onClick={() => setBulkModalOpen(false)}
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
                          <td className="px-3 py-2">직접제공_내부</td>
                          <td className="px-3 py-2">일상</td>
                          <td className="px-3 py-2">요리(간식 및 쿠킹)</td>
                          <td className="px-3 py-2">Y</td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                  <p className="text-xs text-surface-400">대분류 가능 값: <code className="bg-surface-100 dark:bg-surface-800 px-1 rounded">직접제공_내부</code> / <code className="bg-surface-100 dark:bg-surface-800 px-1 rounded">직접제공_외부</code> / <code className="bg-surface-100 dark:bg-surface-800 px-1 rounded">기타</code></p>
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
            </div>

            <div className="px-6 py-4 border-t border-surface-100 dark:border-surface-800 bg-surface-50 dark:bg-surface-800/30 flex justify-end gap-3">
              <button type="button" onClick={() => setBulkModalOpen(false)} className="btn btn-outline" disabled={uploading}>취소</button>
              <button type="button" onClick={handleExcelUpload} disabled={!selectedFile || uploading} className="btn btn-primary">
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

