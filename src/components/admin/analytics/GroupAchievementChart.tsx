import { memo } from 'react';
import type { GroupAchievement } from '../../../hooks/useAnalyticsDashboard';

interface GroupAchievementChartProps {
    data: GroupAchievement[];
}

function getRateColor(rate: number): { bar: string; text: string; bg: string } {
    if (rate >= 80) return { bar: '#10b981', text: 'text-emerald-500 dark:text-emerald-400', bg: 'bg-emerald-500/10 dark:bg-emerald-500/20' };
    if (rate >= 50) return { bar: '#f59e0b', text: 'text-amber-500 dark:text-amber-400', bg: 'bg-amber-500/10 dark:bg-amber-500/20' };
    return { bar: '#ef4444', text: 'text-red-500 dark:text-red-400', bg: 'bg-red-500/10 dark:bg-red-500/20' };
}

export default memo(function GroupAchievementChart({ data }: GroupAchievementChartProps) {
    if (data.length === 0) {
        return (
            <div className="flex flex-col items-center justify-center h-full gap-3 text-surface-400">
                <svg className="w-10 h-10 opacity-40" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M18 18.72a9.094 9.094 0 003.741-.479 3 3 0 00-4.682-2.72m.94 3.198l.001.031c0 .225-.012.447-.037.666A11.944 11.944 0 0112 21c-2.17 0-4.207-.576-5.963-1.584A6.062 6.062 0 016 18.719m12 0a5.971 5.971 0 00-.941-3.197m0 0A5.995 5.995 0 0012 12.75a5.995 5.995 0 00-5.058 2.772m0 0a3 3 0 00-4.681 2.72 8.986 8.986 0 003.74.477m.94-3.197a5.971 5.971 0 00-.94 3.197M15 6.75a3 3 0 11-6 0 3 3 0 016 0zm6 3a2.25 2.25 0 11-4.5 0 2.25 2.25 0 014.5 0zm-13.5 0a2.25 2.25 0 11-4.5 0 2.25 2.25 0 014.5 0z" />
                </svg>
                <p className="text-sm">이번 달 등록된 반이 없습니다</p>
            </div>
        );
    }

    return (
        <div className="flex flex-col gap-4 h-full overflow-y-auto pr-1">
            {data.map((group) => {
                const colors = getRateColor(group.achievementRate);
                return (
                    <div key={group.groupName} className="flex flex-col gap-1.5">
                        <div className="flex items-center justify-between">
                            <div className="flex items-center gap-2">
                                <span className="font-semibold text-sm text-surface-800 dark:text-surface-100">
                                    {group.groupName}
                                </span>
                                <span className="text-xs text-surface-400">
                                    {group.recordedCount} / {group.beneficiaryCount}명 기록
                                </span>
                            </div>
                            <span className={`text-sm font-bold ${colors.text}`}>
                                {group.achievementRate}%
                            </span>
                        </div>
                        {/* 프로그레스 바 */}
                        <div className="relative w-full h-2.5 bg-surface-200 dark:bg-surface-700 rounded-full overflow-hidden">
                            <div
                                className="absolute left-0 top-0 h-full rounded-full transition-all duration-700 ease-out"
                                style={{
                                    width: `${group.achievementRate}%`,
                                    backgroundColor: colors.bar,
                                    boxShadow: `0 0 8px ${colors.bar}66`,
                                }}
                            />
                        </div>
                    </div>
                );
            })}
        </div>
    );
});
