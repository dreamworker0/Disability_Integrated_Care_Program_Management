import { useState, useRef } from 'react';
import { useAuth } from '../../../hooks/useAuth';
import { format, startOfMonth, endOfMonth } from 'date-fns';
import { X, FileSpreadsheet, Upload, Download, Loader2 } from 'lucide-react';
import { uploadExcelActivityPlansBatch } from '../../../lib/firestore/activityPlans';
import type { ActivityPlanFormData, ActivityPlan, TimeSlot } from '../../../types/activityPlan';
import toast from 'react-hot-toast';
import { logger } from '../../../lib/logger';

interface ActivityPlanBulkUploadModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
  allGroups: string[];
  programs: string[];
  orgSettings: {
    excludeWeekends: boolean;
    excludeHolidays: boolean;
  };
  holidays: Record<string, string>;
  REQUIRED_SLOTS: string[];
  plans: ActivityPlan[];
}

export default function ActivityPlanBulkUploadModal({
  isOpen,
  onClose,
  onSuccess,
  allGroups,
  programs,
  orgSettings,
  holidays,
  REQUIRED_SLOTS,
  plans,
}: ActivityPlanBulkUploadModalProps) {
  const { userData } = useAuth();
  
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [loading, setLoading] = useState(false);
  const [excelStartDate, setExcelStartDate] = useState(format(startOfMonth(new Date()), 'yyyy-MM-dd'));
  const [excelEndDate, setExcelEndDate] = useState(format(endOfMonth(new Date()), 'yyyy-MM-dd'));
  
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      setSelectedFile(file);
    }
  };

  const handleExcelUpload = async () => {
    if (!selectedFile || !userData?.organizationId || !userData?.id) return;
    try {
      setLoading(true);
      const XLSX = await import('xlsx');
      const buffer = await selectedFile.arrayBuffer();
      const wb = XLSX.read(buffer, { type: 'array' });
      const ws = wb.Sheets[wb.SheetNames[0]];
      const rawData = XLSX.utils.sheet_to_json(ws);
      const newPlans: ActivityPlanFormData[] = [];
      for (const row of rawData as Record<string, string | number>[]) {
        const dateStr = row['날짜'] ? String(row['날짜']).substring(0, 10) : undefined;
        const group = row['배정반'] ? String(row['배정반']) : undefined;
        const timeSlot = row['오전/오후'] ? String(row['오전/오후']) : undefined;
        const program = row['프로그램'] ? String(row['프로그램']) : undefined;
        
        if (!dateStr || !group || !timeSlot || !program) continue;
        newPlans.push({
          date: dateStr,
          group,
          timeSlot: timeSlot as TimeSlot,
          program,
        });
      }
      
      if (newPlans.length === 0) {
        toast.error('유효한 데이터가 없습니다. 엑셀 양식을 확인해주세요.');
        return;
      }
      
      await uploadExcelActivityPlansBatch(userData.organizationId, userData.id, newPlans);
      toast.success(`${newPlans.length}건의 일정이 업로드되었습니다.`);
      onClose();
      setSelectedFile(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
      onSuccess();
    } catch (err) {
      { logger.error(err); toast.error('오류가 발생했습니다.'); };
      toast.error('엑셀 업로드에 실패했습니다. 양식을 확인해주세요.');
    } finally {
      setLoading(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm animate-fade-in">
      <div className="bg-white dark:bg-surface-900 rounded-2xl shadow-xl w-full max-w-lg overflow-hidden flex flex-col">
        {/* 헤더 */}
        <div className="px-6 py-4 bg-primary-600 flex items-center justify-between">
          <h2 className="text-lg font-bold text-white flex items-center gap-2">
            <FileSpreadsheet className="w-5 h-5" />
            활동계획 엑셀 일괄 업로드
          </h2>
          <button
            onClick={() => { onClose(); setSelectedFile(null); }}
            className="text-white/80 hover:text-white transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
        
        <div className="p-6 space-y-6 overflow-y-auto max-h-[70vh]">
          {/* Step 1 */}
          <div className="flex gap-4">
            <div className="flex-shrink-0 w-7 h-7 rounded-full bg-primary-100 dark:bg-primary-900/40 text-primary-600 dark:text-primary-400 flex items-center justify-center text-sm font-bold">
              1
            </div>
            <div className="flex-1 space-y-3">
              <p className="font-semibold text-surface-900 dark:text-surface-50">엑셀 양식 다운로드 (자동 생성)</p>
              <p className="text-sm text-surface-500 dark:text-surface-400">기간을 지정하면 해당 날짜별, 반별, 시간대별 행이 미리 생성된 양식을 받을 수 있습니다.</p>
              
              <div className="bg-surface-50 dark:bg-surface-800/50 p-3 rounded-lg border border-surface-200 dark:border-surface-700 space-y-3 mt-2">
                <div className="flex flex-col gap-3">
                  <div className="flex items-center gap-2">
                    <input
                      type="date"
                      value={excelStartDate}
                      onChange={(e) => setExcelStartDate(e.target.value)}
                      className="input flex-1 text-sm py-1.5 px-2 bg-white dark:bg-surface-900"
                    />
                    <span className="text-surface-500 font-medium">~</span>
                    <input
                      type="date"
                      value={excelEndDate}
                      onChange={(e) => setExcelEndDate(e.target.value)}
                      className="input flex-1 text-sm py-1.5 px-2 bg-white dark:bg-surface-900"
                    />
                  </div>
                </div>
              </div>

              <button
                onClick={async () => {
                  const { downloadActivityPlanTemplateExcel } = await import('../../../lib/excel/activityPlan');
                  downloadActivityPlanTemplateExcel('활동계획_업로드양식', {
                    groups: allGroups,
                    programs: programs,
                    startDate: new Date(excelStartDate),
                    endDate: new Date(excelEndDate),
                    excludeWeekends: orgSettings.excludeWeekends,
                    excludeHolidays: orgSettings.excludeHolidays,
                    holidays: holidays,
                    timeSlots: REQUIRED_SLOTS.length > 0 ? REQUIRED_SLOTS : undefined,
                    existingPlans: plans as unknown as { date: string; group: string; timeSlot: string; program?: string; [key: string]: unknown }[]
                  });
                }}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-primary-600 hover:bg-primary-700 text-white text-sm font-medium transition-colors shadow-sm mt-2"
              >
                <Download className="w-4 h-4" />
                기간 지정 양식 받기
              </button>
            </div>
          </div>

          <div className="border-t border-surface-100 dark:border-surface-800" />

          {/* Step 2 */}
          <div className="flex gap-4">
            <div className="flex-shrink-0 w-7 h-7 rounded-full bg-primary-100 dark:bg-primary-900/40 text-primary-600 dark:text-primary-400 flex items-center justify-center text-sm font-bold">
              2
            </div>
            <div className="flex-1 space-y-3">
              <p className="font-semibold text-surface-900 dark:text-surface-50">안내 사항</p>
              <p className="text-sm text-surface-500 dark:text-surface-400">각 열을 아래 형식에 맞게 작성하세요. <span className="font-medium text-surface-700 dark:text-surface-300">모든 항목은 필수입니다.</span></p>
              <div className="overflow-x-auto rounded-lg border border-surface-200 dark:border-surface-700">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="bg-surface-50 dark:bg-surface-800">
                      {['날짜', '배정반', '오전/오후', '프로그램'].map(h => (
                        <th key={h} className="px-3 py-2 text-left font-semibold text-surface-600 dark:text-surface-300 border-b border-surface-200 dark:border-surface-700">{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    <tr className="text-surface-500 dark:text-surface-400">
                      <td className="px-3 py-2">2024-05-01</td>
                      <td className="px-3 py-2">A</td>
                      <td className="px-3 py-2">오전</td>
                      <td className="px-3 py-2">미술교실</td>
                    </tr>
                    <tr className="text-surface-400 dark:text-surface-500 bg-surface-50/50 dark:bg-surface-800/30">
                      <td className="px-3 py-2">2024-05-01</td>
                      <td className="px-3 py-2">B</td>
                      <td className="px-3 py-2">점심</td>
                      <td className="px-3 py-2">점심식사</td>
                    </tr>
                  </tbody>
                </table>
              </div>
              <p className="text-xs text-surface-400">오전/오후 가능 값: {(REQUIRED_SLOTS.length > 0 ? REQUIRED_SLOTS : ['오전송영', '오전', '점심', '오후1', '오후2', '오후송영']).map((slot, i, arr) => (
                <span key={slot}>
                  <code className="bg-surface-100 dark:bg-surface-800 px-1 rounded">{slot}</code>
                  {i < arr.length - 1 && ', '}
                </span>
              ))}</p>
              <p className="text-xs text-amber-600 dark:text-amber-400">※ 필수 항목 누락 시 해당 줄은 무시됩니다.</p>
            </div>
          </div>

          <div className="border-t border-surface-100 dark:border-surface-800" />

          {/* Step 3 */}
          <div className="flex gap-4">
            <div className="flex-shrink-0 w-7 h-7 rounded-full bg-primary-100 dark:bg-primary-900/40 text-primary-600 dark:text-primary-400 flex items-center justify-center text-sm font-bold">
              3
            </div>
            <div className="flex-1 space-y-3">
              <p className="font-semibold text-surface-900 dark:text-surface-50">작성된 엑셀 업로드</p>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className={`w-full rounded-xl border-2 border-dashed p-6 flex flex-col items-center gap-3 cursor-pointer transition-all ${
                  selectedFile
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
              <input
                ref={fileInputRef}
                type="file"
                accept=".xlsx,.xls"
                onChange={handleFileSelect}
                className="hidden"
              />
            </div>
          </div>
        </div>

        {/* 푸터 */}
        <div className="px-6 py-4 border-t border-surface-100 dark:border-surface-800 bg-surface-50 dark:bg-surface-800/30 flex justify-end gap-3">
          <button
            type="button"
            onClick={() => { onClose(); setSelectedFile(null); }}
            className="btn btn-outline"
            disabled={loading}
          >
            취소
          </button>
          <button
            type="button"
            onClick={handleExcelUpload}
            disabled={!selectedFile || loading}
            className="btn btn-primary"
          >
            {loading ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : <Upload className="w-4 h-4 mr-2" />}
            {loading ? '업로드 중...' : '업로드'}
          </button>
        </div>
      </div>
    </div>
  );
}
