import React, { useState, useEffect } from 'react';
import { X, Save, Trash2, Plus, Loader2, Info } from 'lucide-react';
import type { Program, ProgramFormData } from '../../types/program';
import { PROGRAM_MAIN_CATEGORIES } from '../../types/program';
import { addProgram, updateProgram } from '../../lib/firestore/programs';
import toast from 'react-hot-toast';
import { logger } from '../../lib/logger';
import ErrorBoundary from '../common/ErrorBoundary';

interface ProgramInputRow {
  id: string;           // 로컬 식별용
  originalId?: string;  // 기존 데이터인 경우 Firestore ID
  mainCategory: string;
  midCategory: string;
  subCategory: string;
  isActive: boolean;
}

interface ProgramBulkInputModalProps {
  isOpen: boolean;
  onClose: () => void;
  existingPrograms: Program[];
  organizationId: string;
  onSuccess: () => void;
}

function ProgramBulkInputModal({
  isOpen,
  onClose,
  existingPrograms,
  organizationId,
  onSuccess,
}: ProgramBulkInputModalProps) {
  const [rows, setRows] = useState<ProgramInputRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [activeRowIndex, setActiveRowIndex] = useState<number>(0);
  const [activeColIndex, setActiveColIndex] = useState<number>(0);
  const [, setPastRows] = useState<ProgramInputRow[][]>([]);

  const pushHistory = (currentRows: ProgramInputRow[]) => {
    setPastRows(prev => [...prev, currentRows]);
  };

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        setPastRows(prev => {
          if (prev.length === 0) return prev;
          const lastState = prev[prev.length - 1];
          setRows(lastState);
          return prev.slice(0, -1);
        });
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen]);

  const createNewRow = (): ProgramInputRow => ({
    id: Math.random().toString(36).substring(2, 9),
    mainCategory: '내부',
    midCategory: '',
    subCategory: '',
    isActive: true,
  });

  useEffect(() => {
    if (isOpen) {
      const initialRows: ProgramInputRow[] = existingPrograms.map(p => ({
        id: Math.random().toString(36).substring(2, 9),
        originalId: p.id,
        mainCategory: p.mainCategory,
        midCategory: p.midCategory,
        subCategory: p.subCategory,
        isActive: p.isActive,
      }));
      // 빈 행 10개 추가
      for (let i = 0; i < 10; i++) {
        initialRows.push(createNewRow());
      }
      setRows(initialRows);
    }
  }, [isOpen, existingPrograms]);

  const handleAddRow = () => {
    pushHistory(rows);
    setRows(prev => [...prev, createNewRow()]);
  };

  const handleRemoveRow = (id: string) => {
    pushHistory(rows);
    setRows(prev => prev.filter(r => r.id !== id));
  };

  const handleChange = (id: string, field: keyof ProgramInputRow, value: string | boolean) => {
    setRows(prev => prev.map(r => r.id === id ? { ...r, [field]: value } : r));
  };

  const handlePaste = (e: React.ClipboardEvent) => {
    const text = e.clipboardData.getData('text');
    if (!text) return;

    const clipRows = text.split(/\r?\n/).map(r => r.split('\t'));
    
    // 엑셀에서 복사 시 마지막에 생성되는 빈 줄 제거
    if (clipRows.length > 0 && clipRows[clipRows.length - 1].length === 1 && clipRows[clipRows.length - 1][0] === '') {
      clipRows.pop();
    }

    if (clipRows.length === 0) return;
    // 단일 셀 붙여넣기는 브라우저 기본 동작에 위임
    if (clipRows.length === 1 && clipRows[0].length === 1) return;

    e.preventDefault();
    pushHistory(rows);
    // React 불변성 유지를 위해 각 행 객체를 새로 복사
    const newRows = rows.map(r => ({ ...r }));
    let addedCount = 0;
    const validMainCats = new Set(PROGRAM_MAIN_CATEGORIES as unknown as string[]);

    clipRows.forEach((clipRow, i) => {
      const targetIndex = activeRowIndex + i;
      while (targetIndex >= newRows.length) {
        newRows.push(createNewRow());
      }

      // 순서: 0:대분류 | 1:중분류 | 2:소분류 | 3:활성여부
      clipRow.forEach((cellValue, j) => {
        if (cellValue === undefined) return;
        const val = cellValue.trim();
        const targetCol = activeColIndex + j;

        if (targetCol === 0 && val) {
          if (validMainCats.has(val)) newRows[targetIndex].mainCategory = val;
        } else if (targetCol === 1) {
          newRows[targetIndex].midCategory = val;
        } else if (targetCol === 2 && val) {
          newRows[targetIndex].subCategory = val;
        } else if (targetCol === 3 && val) {
          newRows[targetIndex].isActive = val.toUpperCase() !== 'N';
        }
      });

      addedCount++;
    });

    setRows(newRows);
    if (addedCount > 0) {
      toast.success(`${addedCount}개 행을 붙여넣었습니다.`);
    }
  };

  const handleSave = async () => {
    // 소분류가 있는 행만 유효
    const validRows = rows.filter(r => r.subCategory.trim() !== '');

    if (validRows.length === 0) {
      toast.error('저장할 데이터가 없습니다. 소분류는 필수입니다.');
      return;
    }

    // 자체 중복(폼 내 중복) 검사
    const subCategories = validRows.map(r => r.subCategory);
    const uniqueSubCategories = new Set(subCategories);
    if (subCategories.length !== uniqueSubCategories.size) {
      toast.error('입력된 데이터 중 소분류가 중복되는 항목이 있습니다.');
      return;
    }

    // 기존 데이터와 중복 검사
    const isDuplicateWithExisting = validRows.some(row => 
      existingPrograms.some(ep => ep.subCategory === row.subCategory && ep.id !== row.originalId)
    );
    if (isDuplicateWithExisting) {
      toast.error('기존에 이미 등록된 소분류와 중복되는 항목이 있습니다.');
      return;
    }

    try {
      setLoading(true);

      const promises = validRows.map(row => {
        const data: ProgramFormData = {
          mainCategory: row.mainCategory,
          midCategory: row.midCategory.trim(),
          subCategory: row.subCategory.trim(),
          isActive: row.isActive,
        };

        if (row.originalId) {
          return updateProgram(row.originalId, data);
        } else {
          return addProgram(organizationId, data);
        }
      });

      await Promise.all(promises);
      toast.success(`${validRows.length}개 프로그램이 저장되었습니다.`);
      onSuccess();
      onClose();
    } catch (err) {
      { logger.error(err); toast.error('오류가 발생했습니다.'); };
      toast.error('저장 중 오류가 발생했습니다.');
    } finally {
      setLoading(false);
    }
  };

  if (!isOpen) return null;

  const validCount = rows.filter(r => r.subCategory.trim() !== '').length;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm animate-fade-in">
      <div className="bg-white dark:bg-surface-900 rounded-2xl shadow-xl w-full max-w-5xl overflow-hidden flex flex-col h-[90vh]">
        {/* Header */}
        <div className="px-6 py-4 bg-primary-600 flex items-center justify-between shrink-0">
          <h2 className="text-lg font-bold text-white flex items-center gap-2">
            프로그램 분류표 일괄 관리 및 등록 (엑셀 붙여넣기 지원)
          </h2>
          <button onClick={onClose} className="text-white/80 hover:text-white transition-colors">
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 flex flex-col p-6 overflow-hidden gap-4">
          {/* Guide */}
          <div className="bg-blue-50 dark:bg-blue-900/20 p-4 rounded-xl border border-blue-200 dark:border-blue-800 shrink-0 text-sm text-blue-800 dark:text-blue-300">
            <div className="flex items-start gap-2">
              <Info className="w-5 h-5 shrink-0 mt-0.5" />
              <div>
                <p className="font-bold mb-1">엑셀(스프레드시트) 복사/붙여넣기 가이드</p>
                <p>1. 엑셀에서 아래 열 순서에 맞춰 데이터를 작성하고 복사하세요.</p>
                <p className="font-mono bg-white dark:bg-surface-800 px-2 py-1 rounded my-1 font-semibold text-xs border border-blue-100 dark:border-blue-700 inline-block">
                  대분류 | 중분류 | 소분류 | 활성여부(Y/N)
                </p>
                <p>2. 아래 표의 입력칸(대분류 부분 등)을 클릭한 후 <strong>Ctrl + V (붙여넣기)</strong> 하시면 일괄 입력됩니다.</p>
                <p>3. 소분류가 입력된 행만 저장됩니다. (<strong>Ctrl + Z</strong>를 눌러 실행 취소가 가능합니다.)</p>
                <p className="mt-1 text-xs">
                  대분류 가능 값:{' '}
                  {PROGRAM_MAIN_CATEGORIES.map(c => (
                    <code key={c} className="bg-white dark:bg-surface-800 px-1 rounded mx-0.5">{c}</code>
                  ))}
                </p>
              </div>
            </div>
          </div>

          {/* Data Grid */}
          <div className="flex-1 overflow-auto rounded-xl border border-surface-200 dark:border-surface-700 bg-white dark:bg-surface-900 relative">
            <table className="w-full text-sm text-left relative" onPaste={handlePaste}>
              <thead className="sticky top-0 z-10 bg-surface-50 dark:bg-surface-800 text-surface-600 dark:text-surface-300 font-semibold border-b border-surface-200 dark:border-surface-700 shadow-sm">
                <tr>
                  <th className="px-3 py-3 w-10 text-center">No</th>
                  <th className="px-3 py-3 w-40">대분류</th>
                  <th className="px-3 py-3 w-32">중분류</th>
                  <th className="px-3 py-3">소분류*</th>
                  <th className="px-3 py-3 w-16 text-center">활성</th>
                  <th className="px-3 py-3 w-16 text-center">삭제</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row, index) => {
                  const isExisting = !!row.originalId;
                  return (
                    <tr
                      key={row.id}
                      className={`border-b border-surface-200 dark:border-surface-700 hover:bg-primary-50/50 dark:hover:bg-primary-900/20 transition-colors ${
                        isExisting
                          ? 'bg-surface-50/50 dark:bg-surface-800/30'
                          : 'bg-white dark:bg-surface-900'
                      }`}
                      onFocus={() => setActiveRowIndex(index)}
                    >
                      <td className="px-3 py-2 text-center text-surface-400 font-medium">
                        {index + 1}
                      </td>
                      <td className="px-2 py-1">
                        <select
                          value={row.mainCategory}
                          onChange={e => handleChange(row.id, 'mainCategory', e.target.value)}
                          onFocus={() => setActiveColIndex(0)}
                          className="w-full bg-transparent border-0 focus:ring-1 focus:ring-primary-500 p-1 text-sm rounded hover:bg-surface-100 dark:hover:bg-surface-800"
                        >
                          {PROGRAM_MAIN_CATEGORIES.map(c => (
                            <option key={c} value={c} className="bg-white text-surface-900 dark:bg-surface-800 dark:text-surface-100">{c}</option>
                          ))}
                        </select>
                      </td>
                      <td className="px-2 py-1">
                        <input
                          type="text"
                          value={row.midCategory}
                          onChange={e => handleChange(row.id, 'midCategory', e.target.value)}
                          onFocus={() => setActiveColIndex(1)}
                          placeholder="중분류"
                          className="w-full bg-transparent border-0 focus:ring-1 focus:ring-primary-500 p-1 text-sm rounded hover:bg-surface-100 dark:hover:bg-surface-800"
                        />
                      </td>
                      <td className="px-2 py-1">
                        <input
                          type="text"
                          value={row.subCategory}
                          onChange={e => handleChange(row.id, 'subCategory', e.target.value)}
                          onFocus={() => setActiveColIndex(2)}
                          placeholder="소분류 (필수)"
                          className="w-full bg-transparent border-0 focus:ring-1 focus:ring-primary-500 p-1 text-sm rounded hover:bg-surface-100 dark:hover:bg-surface-800"
                        />
                      </td>
                      <td className="px-2 py-1 text-center">
                        <label className="flex items-center justify-center cursor-pointer p-1">
                          <input
                            type="checkbox"
                            checked={row.isActive}
                            onChange={e => handleChange(row.id, 'isActive', e.target.checked)}
                            onFocus={() => setActiveColIndex(3)}
                            className="w-4 h-4 text-primary-600 rounded border-surface-300"
                          />
                        </label>
                      </td>
                      <td className="px-2 py-1 text-center">
                        <button
                          onClick={() => handleRemoveRow(row.id)}
                          className="p-1.5 text-red-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-900/30 rounded transition-colors"
                          title="행 삭제"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="flex justify-start">
            <button
              onClick={handleAddRow}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-sm font-medium text-surface-600 dark:text-surface-300 hover:bg-surface-100 dark:hover:bg-surface-800 rounded-lg transition-colors"
            >
              <Plus className="w-4 h-4" />
              입력 칸 추가
            </button>
          </div>
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-surface-100 dark:border-surface-800 bg-surface-50 dark:bg-surface-800/30 flex justify-end gap-3 shrink-0">
          <div className="mr-auto text-sm text-surface-500 dark:text-surface-400 font-medium flex items-center">
            {validCount}건 저장 가능 (소분류 필수)
          </div>
          <button onClick={onClose} className="btn btn-outline" disabled={loading}>
            취소
          </button>
          <button onClick={handleSave} className="btn btn-primary" disabled={loading}>
            {loading ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : <Save className="w-4 h-4 mr-2" />}
            {loading ? '저장 중...' : '일괄 저장'}
          </button>
        </div>
      </div>
    </div>
  );
}


export default function ProgramBulkInputModalWrapped(props: Parameters<typeof ProgramBulkInputModal>[0]) {
  return (
    <ErrorBoundary>
      <ProgramBulkInputModal {...props} />
    </ErrorBoundary>
  );
}
