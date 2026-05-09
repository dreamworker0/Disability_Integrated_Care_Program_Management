import { useState, useRef } from 'react';
import type { Program, ProgramFormData } from '../../types/program';
import { useProgramManager } from '../useProgramManager';
import { useProgramCalculations } from './useProgramCalculations';

export const EMPTY_FORM: ProgramFormData = {
  mainCategory: '내부',
  midCategory: '',
  subCategory: '',
  isActive: true,
};

export function useProgramFacade() {
  const manager = useProgramManager();
  
  // 패널 및 폼 상태
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedProgramId, setSelectedProgramId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [showAddForm, setShowAddForm] = useState(false);
  const [formData, setFormData] = useState<ProgramFormData>(EMPTY_FORM);
  
  // 모달 및 파일 상태
  const [bulkModalOpen, setBulkModalOpen] = useState(false);
  const [bulkGridModalOpen, setBulkGridModalOpen] = useState(false);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  
  const fileInputRef = useRef<HTMLInputElement>(null);

  // 파생 데이터 (계산 로직)
  const { filteredPrograms, grouped } = useProgramCalculations(manager.programs, searchTerm);

  // 이벤트 핸들러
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

  const onSaveSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    manager.handleSave(editingId, formData, () => handleCancelEdit());
  };

  const onDeleteClick = (p: Program) => {
    manager.handleDelete(p, () => {
      if (selectedProgramId === p.id) {
        setSelectedProgramId(null);
        setShowAddForm(false);
      }
    });
  };

  const onDeleteAllClick = () => {
    manager.handleDeleteAll(() => {
      setSelectedProgramId(null);
      setShowAddForm(false);
    });
  };

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    setSelectedFile(e.target.files?.[0] || null);
    e.target.value = '';
  };

  const onExcelUploadClick = () => {
    manager.handleExcelUpload(selectedFile, () => {
      setBulkModalOpen(false);
      setSelectedFile(null);
    });
  };

  return {
    ...manager,
    
    // UI 상태
    searchTerm, setSearchTerm,
    selectedProgramId, setSelectedProgramId,
    editingId, setEditingId,
    showAddForm, setShowAddForm,
    formData, setFormData,
    bulkModalOpen, setBulkModalOpen,
    bulkGridModalOpen, setBulkGridModalOpen,
    selectedFile, setSelectedFile,
    fileInputRef,

    // 파생 데이터
    filteredPrograms,
    grouped,

    // 핸들러
    openAdd,
    openEdit,
    handleCancelEdit,
    onSaveSubmit,
    onDeleteClick,
    onDeleteAllClick,
    handleFileSelect,
    onExcelUploadClick
  };
}
