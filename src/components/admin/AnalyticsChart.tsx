import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer } from 'recharts';

interface AnalyticsChartProps {
    chartData: Record<string, unknown>[];
    isDark: boolean;
}

export default function AnalyticsChart({ chartData, isDark }: AnalyticsChartProps) {
    return (
        <ResponsiveContainer minWidth={1} minHeight={1} initialDimension={{ width: 600, height: 300 }}>
            <BarChart data={chartData} margin={{ top: 10, right: 30, left: 0, bottom: 20 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--tw-colors-surface-200)" />
                <XAxis dataKey="name" tick={{ fill: 'var(--tw-colors-surface-500)' }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fill: 'var(--tw-colors-surface-500)' }} axisLine={false} tickLine={false} />
                <Tooltip
                    cursor={{ fill: isDark ? 'var(--tw-colors-surface-700)' : 'var(--tw-colors-surface-100)', opacity: 0.5 }}
                    contentStyle={{ 
                        borderRadius: '12px', 
                        border: isDark ? '1px solid var(--tw-colors-surface-700)' : 'none', 
                        boxShadow: '0 4px 6px -1px rgb(0 0 0 / 0.1)',
                        backgroundColor: isDark ? 'var(--tw-colors-surface-800)' : '#fff',
                        color: isDark ? 'var(--tw-colors-surface-100)' : 'inherit'
                    }}
                />
                <Legend wrapperStyle={{ paddingTop: '20px' }} />
                <Bar dataKey="결제된 시간 (바우처)" fill="var(--tw-colors-primary-500)" radius={[4, 4, 0, 0]} maxBarSize={60} />
                <Bar dataKey="기록된 시간 (일지)" fill="var(--tw-colors-emerald-500)" radius={[4, 4, 0, 0]} maxBarSize={60} />
            </BarChart>
        </ResponsiveContainer>
    );
}
