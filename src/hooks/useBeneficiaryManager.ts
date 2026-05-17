import { useState, useEffect } from 'react';
import { useAuth } from './useAuth';
import { getBeneficiaries, addBeneficiary, updateBeneficiary, deleteBeneficiary } from '../lib/firestore/beneficiaries';
import { getDailyPlanTemplates } from '../lib/firestore/dailyPlanTemplates';
import { getOrganization } from '../lib/firestore';
import { getCityHoursSettings } from '../lib/firestore/cityHoursSettings';
import type { Beneficiary, BeneficiaryFormData } from '../types/beneficiary';
import type { DailyPlanTemplate } from '../types/dailyPlanTemplate';
import type { Organization } from '../types/organization';
import { useConfirmStore } from '../store/useConfirmStore';
import toast from 'react-hot-toast';
import { logger } from '../lib/logger';

export function useBeneficiaryManager() {
  const { userData } = useAuth();
  const [beneficiaries, setBeneficiaries] = useState<Beneficiary[]>([]);
  const [templates, setTemplates] = useState<DailyPlanTemplate[]>([]);
  const [organization, setOrganization] = useState<Organization | null>(null);
  const [currentCityHoursDefault, setCurrentCityHoursDefault] = useState<number | null>(null);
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
      const [benData, tmplData, orgData, cityHoursData] = await Promise.all([
        getBeneficiaries(userData.organizationId),
        getDailyPlanTemplates(userData.organizationId),
        getOrganization(userData.organizationId),
        getCityHoursSettings(userData.organizationId),
      ]);
      setBeneficiaries(benData);
      setTemplates(tmplData);
      setOrganization(orgData as Organization | null);
      // 현재 월 기준 적용 중인 시비 시간 계산
      const now = new Date();
      const currentYM = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
      const applicable = cityHoursData
        .filter(s => s.effectiveFrom <= currentYM)
        .sort((a, b) => b.effectiveFrom.localeCompare(a.effectiveFrom));
      setCurrentCityHoursDefault(applicable[0]?.cityHours ?? null);
    } catch (error) {
      logger.error('Error fetching data:', error);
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
      cityHours: b.cityHours,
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
      logger.error('Error saving beneficiary:', error);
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
        logger.error('Error deleting:', error);
        toast.error('삭제에 실패했습니다.');
      }
    }
  };

  const handleToggleActive = async (b: Beneficiary, e: React.MouseEvent) => {
    e.stopPropagation();
    if (!userData?.organizationId) return;
    
    try {
      await updateBeneficiary(b.id, { isActive: !b.isActive });
      toast.success(b.isActive ? '비활성화 되었습니다.' : '활성화 되었습니다.');
      fetchData();
    } catch (error) {
      logger.error('Error toggling active status:', error);
      toast.error('상태 변경에 실패했습니다.');
    }
  };

  const filtered = beneficiaries
    .filter(b => b.name.includes(searchTerm) || b.disabilityType.includes(searchTerm))
    .sort((a, b) => a.name.localeCompare(b.name));

  return {
    userData,
    beneficiaries,
    templates,
    organization,
    currentCityHoursDefault,
    loading,
    searchTerm,
    setSearchTerm,
    isBulkInputModalOpen,
    setIsBulkInputModalOpen,
    selectedBeneficiaryId,
    setSelectedBeneficiaryId,
    editingId,
    setEditingId,
    showAddForm,
    setShowAddForm,
    formData,
    setFormData,
    handleEditBeneficiary,
    handleAddNew,
    handleCancelEdit,
    handleSave,
    handleDelete,
    handleToggleActive,
    filtered,
    fetchData,
  };
}
