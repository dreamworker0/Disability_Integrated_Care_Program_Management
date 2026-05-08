import React from 'react';
import { CheckCircle2, AlertCircle, ChevronRight } from 'lucide-react';
import type { Beneficiary } from '../../../types/beneficiary';

interface DiscrepancyStats {
  match: number;
  mismatch: number;
  missingRecord: number;
  missingVoucher: number;
  firstMismatchDate?: string;
  firstMissingRecordDate?: string;
  firstMissingVoucherDate?: string;
  issueDates: string[];
  mismatchDates: string[];
  missingRecordDates: string[];
  missingVoucherDates: string[];
}

interface Props {
  activeClients: Beneficiary[];
  discrepancies: Record<string, DiscrepancyStats>;
  onSelectClient: (id: string) => void;
  onEditRecord: (clientId: string, date: string) => void;
}

export default function MonthlyActivityClientList({
  activeClients,
  discrepancies,
  onSelectClient,
  onEditRecord
}: Props) {

  const getDaysString = (dates: string[]) => {
    if (dates.length === 0) return '';
    return `(${dates.map(d => parseInt(d.split('-')[2], 10)).join(', ')}일)`;
  };

  return (
    <div className="overflow-hidden bg-white dark:bg-surface-900 border border-surface-200 dark:border-surface-800 rounded-xl transition-all flex-1 min-w-0">
      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse min-w-[800px]">
        <thead>
          <tr className="bg-surface-50 dark:bg-surface-800/50 border-b border-surface-200 dark:border-surface-700">
            <th className="py-4 px-6 font-semibold text-sm text-surface-600 dark:text-surface-300 w-[20%]">이용자명</th>
            <th className="py-4 px-6 font-semibold text-sm text-surface-600 dark:text-surface-300 w-[20%]">검수 상태</th>
            <th className="py-4 px-6 font-semibold text-sm text-surface-600 dark:text-surface-300 w-[45%]">검수 상세 (시간다름/일지누락/결제누락)</th>
            <th className="py-4 px-6 font-semibold text-sm text-surface-600 dark:text-surface-300 text-right w-[15%]">액션</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-surface-100 dark:divide-surface-800">
          {activeClients.map(c => {
            const stat = discrepancies[c.id] || { match: 0, mismatch: 0, missingRecord: 0, missingVoucher: 0, issueDates: [], mismatchDates: [], missingRecordDates: [], missingVoucherDates: [] };
            const totalIssues = stat.mismatch + stat.missingRecord + stat.missingVoucher;
            const hasNoData = stat.match === 0 && totalIssues === 0;

            return (
              <tr 
                key={c.id}
                onClick={() => onSelectClient(c.id)}
                className="group hover:bg-surface-50 dark:hover:bg-surface-800/50 transition-colors cursor-pointer"
              >
                <td className="py-4 px-6">
                  <span className="font-bold text-base text-surface-900 dark:text-surface-100 group-hover:text-primary-600 dark:group-hover:text-primary-400 transition-colors">
                    {c.name}
                  </span>
                </td>
                <td className="py-4 px-6">
                  {hasNoData ? (
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-surface-100 dark:bg-surface-800 text-surface-600 dark:text-surface-400 text-sm font-medium">
                      기록 없음
                    </span>
                  ) : totalIssues === 0 ? (
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-emerald-50 dark:bg-emerald-900/20 text-emerald-700 dark:text-emerald-400 text-sm font-bold border border-emerald-200 dark:border-emerald-800/30">
                      <CheckCircle2 className="w-4 h-4" />
                      모두 일치 ({stat.match}건)
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-red-50 dark:bg-red-900/20 text-red-700 dark:text-red-400 text-sm font-bold border border-red-200 dark:border-red-800/30">
                      <AlertCircle className="w-4 h-4" />
                      검수 필요 ({totalIssues}건)
                    </span>
                  )}
                </td>
                <td className="py-4 px-6">
                  {totalIssues > 0 ? (
                    <div className="flex flex-wrap items-center gap-2">
                      {stat.mismatch > 0 && (
                        <span 
                          onClick={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            const openDate = stat.firstMismatchDate || '';
                            if (openDate) onEditRecord(c.id, openDate);
                          }}
                          className="inline-flex items-center px-2 py-1 rounded-md bg-amber-50 dark:bg-amber-900/20 text-amber-700 dark:text-amber-400 border border-amber-200 dark:border-amber-800/30 text-xs font-medium cursor-pointer hover:ring-2 hover:ring-amber-400 hover:ring-offset-1 transition-all"
                          title="클릭하여 우측 패널에서 수정하기"
                        >
                          시간다름 <span className="ml-1 font-bold">{stat.mismatch}건</span>
                          <span className="ml-1 text-[10px] opacity-75">{getDaysString(stat.mismatchDates)}</span>
                        </span>
                      )}
                      {stat.missingRecord > 0 && (
                        <span 
                          onClick={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            const openDate = stat.firstMissingRecordDate || '';
                            if (openDate) onEditRecord(c.id, openDate);
                          }}
                          className="inline-flex items-center px-2 py-1 rounded-md bg-rose-50 dark:bg-rose-900/20 text-rose-700 dark:text-rose-400 border border-rose-200 dark:border-rose-800/30 text-xs font-medium cursor-pointer hover:ring-2 hover:ring-rose-400 hover:ring-offset-1 transition-all"
                          title="클릭하여 우측 패널에서 수정하기"
                        >
                          일지누락 <span className="ml-1 font-bold">{stat.missingRecord}건</span>
                          <span className="ml-1 text-[10px] opacity-75">{getDaysString(stat.missingRecordDates)}</span>
                        </span>
                      )}
                      {stat.missingVoucher > 0 && (
                        <span 
                          onClick={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            const openDate = stat.firstMissingVoucherDate || '';
                            if (openDate) onEditRecord(c.id, openDate);
                          }}
                          className="inline-flex items-center px-2 py-1 rounded-md bg-purple-50 dark:bg-purple-900/20 text-purple-700 dark:text-purple-400 border border-purple-200 dark:border-purple-800/30 text-xs font-medium cursor-pointer hover:ring-2 hover:ring-purple-400 hover:ring-offset-1 transition-all"
                          title="클릭하여 우측 패널에서 수정하기"
                        >
                          결제누락 <span className="ml-1 font-bold">{stat.missingVoucher}건</span>
                          <span className="ml-1 text-[10px] opacity-75">{getDaysString(stat.missingVoucherDates)}</span>
                        </span>
                      )}
                    </div>
                  ) : (
                    <span className="text-surface-400 dark:text-surface-600 text-sm">-</span>
                  )}
                </td>
                <td className="py-4 px-6 text-right">
                  <button 
                    className="inline-flex items-center gap-1.5 px-4 py-2 bg-white dark:bg-surface-800 hover:bg-surface-50 dark:hover:bg-surface-700 text-surface-700 dark:text-surface-300 border border-surface-200 dark:border-surface-700 rounded-lg text-sm font-medium transition-all group-hover:border-primary-300 dark:group-hover:border-primary-700 group-hover:text-primary-600 dark:group-hover:text-primary-400 shadow-sm"
                    onClick={(e) => {
                      e.stopPropagation();
                      onSelectClient(c.id);
                    }}
                  >
                    출력 화면 <ChevronRight className="w-4 h-4 opacity-50" />
                  </button>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      </div>
    </div>
  );
}
