import { memo } from 'react';
import {
    BarChart, Bar, XAxis, YAxis, CartesianGrid,
    Tooltip, Cell, ResponsiveContainer,
} from 'recharts';
import type { WeekdayPattern } from '../../../hooks/useAnalyticsDashboard';

interface WeekdayChartProps {
    data: WeekdayPattern[];
    isDark: boolean;
}

// 요일별 색상 — 주말은 부드러운 amber, 평일은 indigo 계열
const DAY_COLORS: Record<string, string> = {
    '월': '#6366f1', '화': '#8b5cf6', '수': '#a78bfa',
    '목': '#6366f1', '금': '#818cf8',
    '토': '#f59e0b', '일': '#ef4444',
};

export default memo(function WeekdayChart({ data, isDark }: WeekdayChartProps) {
    const tickColor = isDark ? '#94a3b8' : '#64748b';
    const gridColor = isDark ? '#334155' : '#e2e8f0';

    const maxCount = Math.max(...data.map(d => d.count), 1);

    return (
        <ResponsiveContainer width="100%" height="100%" initialDimension={{ width: 600, height: 224 }}>
            <BarChart data={data} margin={{ top: 10, right: 10, left: 0, bottom: 5 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={gridColor} />
                <XAxis
                    dataKey="day"
                    tick={{ fill: tickColor, fontSize: 13, fontWeight: 600 }}
                    axisLine={false}
                    tickLine={false}
                />
                <YAxis
                    tick={{ fill: tickColor, fontSize: 12 }}
                    axisLine={false}
                    tickLine={false}
                    domain={[0, maxCount + 2]}
                />
                <Tooltip
                    contentStyle={{
                        borderRadius: '12px',
                        border: isDark ? '1px solid #334155' : 'none',
                        boxShadow: '0 8px 24px rgb(0 0 0 / 0.15)',
                        backgroundColor: isDark ? '#1e293b' : '#fff',
                        color: isDark ? '#f1f5f9' : '#0f172a',
                        fontSize: '13px',
                    }}
                    cursor={{ fill: isDark ? 'rgba(255,255,255,0.04)' : 'rgba(0,0,0,0.04)' }}
                    formatter={(value: unknown, name: unknown) => {
                        const v = value as number;
                        const n = name as string;
                        if (n === 'count') return [`${v} 건`, '활동 기록 수'];
                        if (n === 'hours') return [`${v} h`, '활동 시간'];
                        return [v, n];
                    }}
                />
                <Bar dataKey="count" name="count" radius={[6, 6, 0, 0]} maxBarSize={50}>
                    {data.map((entry) => (
                        <Cell key={entry.day} fill={DAY_COLORS[entry.day] ?? '#6366f1'} />
                    ))}
                </Bar>
            </BarChart>
        </ResponsiveContainer>
    );
});
