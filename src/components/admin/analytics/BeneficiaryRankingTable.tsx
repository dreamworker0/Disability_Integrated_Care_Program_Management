import { memo } from 'react';
import type { BeneficiaryMissing } from '../../../hooks/useAnalyticsDashboard';

interface BeneficiaryRankingTableProps {
    data: BeneficiaryMissing[];
}

function getMissingBadge(rate: number) {
    if (rate >= 80) return { label: '심각', cls: 'bg-red-500/15 text-red-500 dark:text-red-400 border border-red-500/30' };
    if (rate >= 50) return { label: '주의', cls: 'bg-amber-500/15 text-amber-500 dark:text-amber-400 border border-amber-500/30' };
    return { label: '경고', cls: 'bg-yellow-500/15 text-yellow-600 dark:text-yellow-400 border border-yellow-500/30' };
}

export default memo(function BeneficiaryRankingTable({ data }: BeneficiaryRankingTableProps) {
    if (data.length === 0) {
        return (
            <div className="flex flex-col items-center justify-center h-full gap-3 text-surface-400">
                <svg className="w-10 h-10 opacity-40" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M9 12.75L11.25 15 15 9.75M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                </svg>
                <p className="text-sm">누락된 기록이 없습니다 🎉</p>
            </div>
        );
    }

    return (
        <div className="overflow-auto h-full">
            <table className="w-full text-sm min-w-[480px]">
                <thead>
                    <tr className="border-b border-surface-200 dark:border-surface-700">
                        <th className="text-left py-2 px-3 text-xs font-semibold text-surface-400 uppercase tracking-wide w-8">#</th>
                        <th className="text-left py-2 px-3 text-xs font-semibold text-surface-400 uppercase tracking-wide">이용자명</th>
                        <th className="text-right py-2 px-3 text-xs font-semibold text-surface-400 uppercase tracking-wide">결제</th>
                        <th className="text-right py-2 px-3 text-xs font-semibold text-surface-400 uppercase tracking-wide">기록</th>
                        <th className="text-right py-2 px-3 text-xs font-semibold text-surface-400 uppercase tracking-wide">누락</th>
                        <th className="text-center py-2 px-3 text-xs font-semibold text-surface-400 uppercase tracking-wide">상태</th>
                    </tr>
                </thead>
                <tbody>
                    {data.map((item, idx) => {
                        const badge = getMissingBadge(item.missingRate);
                        return (
                            <tr
                                key={item.beneficiaryId}
                                className="border-b border-surface-100 dark:border-surface-800 hover:bg-surface-50 dark:hover:bg-surface-800/50 transition-colors"
                            >
                                <td className="py-2.5 px-3 text-surface-400 font-mono text-xs">{idx + 1}</td>
                                <td className="py-2.5 px-3">
                                    <span className="font-semibold text-surface-800 dark:text-surface-100">
                                        {item.beneficiaryName}
                                    </span>
                                </td>
                                <td className="py-2.5 px-3 text-right text-surface-500 dark:text-surface-400">
                                    {item.voucherHours.toLocaleString()}h
                                </td>
                                <td className="py-2.5 px-3 text-right text-emerald-600 dark:text-emerald-400 font-medium">
                                    {item.activityHours.toLocaleString()}h
                                </td>
                                <td className="py-2.5 px-3 text-right text-red-500 dark:text-red-400 font-bold">
                                    -{item.missingHours.toLocaleString()}h
                                </td>
                                <td className="py-2.5 px-3 text-center">
                                    <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-semibold ${badge.cls}`}>
                                        {badge.label} {item.missingRate}%
                                    </span>
                                </td>
                            </tr>
                        );
                    })}
                </tbody>
            </table>
        </div>
    );
});
