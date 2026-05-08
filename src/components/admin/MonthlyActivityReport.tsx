import React, { useRef } from 'react';
import { useAuth } from '../../hooks/useAuth';
import { useMonthlyActivityReport } from '../../hooks/useMonthlyActivityReport';

import MonthlyActivityReportHeader from './MonthlyActivity/MonthlyActivityReportHeader';
import MonthlyActivityClientList from './MonthlyActivity/MonthlyActivityClientList';
import MonthlyActivityPrintView from './MonthlyActivity/MonthlyActivityPrintView';
import ActivityRecordModal from './ActivityRecordModal';
import ErrorBoundary from '../common/ErrorBoundary';

export default function MonthlyActivityReport() {
  const { userData } = useAuth();
  const printRef = useRef<HTMLDivElement>(null);

  const {
    loading,
    currentMonth,
    handlePrevMonth,
    handleNextMonth,
    setCurrentMonth,
    selectedClient,
    setSelectedClient,
    editingRecordClient,
    setEditingRecordClient,
    editingRecordDate,
    setEditingRecordDate,
    activeClients,
    client,
    assignedStaff,
    discrepancies,
    reportData,
    handlePdfDownload,
    handleExcelDownload,
    // dependencies for modal
    classMatchings,
    plans,
    records,
    setRecords,
    beneficiaries,
    employees,
    organization,
    vouchers
  } = useMonthlyActivityReport(userData?.organizationId ?? undefined, userData?.id ?? undefined);

  return (
    <div className="space-y-6 print:space-y-0 print:m-0 print:p-0">
      <MonthlyActivityReportHeader 
        currentMonth={currentMonth}
        onPrevMonth={handlePrevMonth}
        onNextMonth={handleNextMonth}
        setCurrentMonth={setCurrentMonth}
        activeClients={activeClients}
        selectedClient={selectedClient}
        setSelectedClient={setSelectedClient}
      />

      {loading ? (
        <div className="print:hidden flex items-center justify-center py-20"><div className="w-8 h-8 spinner" /></div>
      ) : (
        <ErrorBoundary fallback={<div className="bg-white dark:bg-surface-900 border border-surface-200 dark:border-surface-800 rounded-xl p-8 text-center text-red-500 dark:text-red-400 print:hidden">클라이언트 리스트를 불러오는 중 문제가 발생했습니다.</div>}>
          <div className="print:hidden bg-white dark:bg-surface-900 border border-surface-200 dark:border-surface-800 rounded-xl p-8">
            <div className="flex flex-col xl:flex-row gap-6 items-start">
              
              <MonthlyActivityClientList 
                activeClients={activeClients}
                discrepancies={discrepancies}
                onSelectClient={(id) => setSelectedClient(id)}
                onEditRecord={(clientId, date) => {
                  setEditingRecordClient(clientId);
                  setEditingRecordDate(date);
                }}
              />

              <div className="w-full xl:w-[380px] shrink-0 sticky top-6">
                <ActivityRecordModal
                  isOpen={!!(editingRecordClient && editingRecordDate)}
                  onClose={() => {
                    setEditingRecordClient(null);
                    setEditingRecordDate(null);
                  }}
                  selectedDate={editingRecordDate || ''}
                  selectedClient={editingRecordClient || ''}
                  clientGroup={editingRecordClient ? (classMatchings.find(m => m.beneficiaryId === editingRecordClient)?.group || '') : ''}
                  issueDates={discrepancies[editingRecordClient || '']?.issueDates || []}
                  onNavigateDate={(date) => setEditingRecordDate(date)}
                  plans={plans}
                  records={records}
                  setRecords={setRecords}
                  beneficiaries={beneficiaries}
                  employees={employees}
                  organizationId={userData?.organizationId || ''}
                  userId={userData?.id || ''}
                  dailyPlanTemplate={organization?.dailyPlanTemplate}
                  voucherPayments={vouchers}
                />
              </div>
            </div>
            
            {activeClients.length === 0 && (
              <div className="text-center py-10 text-surface-500">
                선택한 월에 매칭된 이용자가 없습니다.
              </div>
            )}
          </div>
        </ErrorBoundary>
      )}

      {/* Modal Preview */}
      {selectedClient && client && (
        <ErrorBoundary fallback={<div className="p-8 text-center text-red-500 dark:text-red-400">활동 기록지 뷰어 로드 중 문제가 발생했습니다. (PDF/Excel 파싱 오류일 수 있습니다)</div>}>
          <MonthlyActivityPrintView 
            selectedClient={selectedClient}
            client={client}
            assignedStaff={assignedStaff}
            currentMonth={currentMonth}
            reportData={reportData}
            handlePdfDownload={() => handlePdfDownload(printRef)}
            handleExcelDownload={handleExcelDownload}
            onClose={() => setSelectedClient('')}
            userName={userData?.name}
            printRef={printRef}
          />
        </ErrorBoundary>
      )}
    </div>
  );
}
