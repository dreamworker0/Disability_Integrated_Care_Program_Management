import React, { useMemo } from 'react';
import ChartOrgTrend from './ChartOrgTrend';
import ChartDAU from './ChartDAU';

interface Props {
    // 일별 기관 추이
    dailyActiveOrgStats: { date: string; active: number; inactive: number; rejected: number; deleted: number; dayActive: number; dayInactive: number; dayRejected: number; dayDeleted: number }[];
    // 활성 사용자 추이
    dailyActiveUserStats: { date: string; users: number }[];
    // 첫 직원 등록 소요시간
    firstEmployeeStats: { avg: number; median: number; sameDayRate: number; total: number; } | null;
    firstEmployeeDist: { label: string; count: number; color: string }[];
    firstEmployeeTrend: { month: string; avg: number }[];
}

function DashboardChartSection(props: Props) {
    // 각 차트 컴포넌트가 이미 React.memo를 적용하고 있으므로
    // 부모인 이 컴포넌트도 React.memo로 감싸 props 변경 없을 때 리렌더링 방지
    const content = useMemo(() => (
        <>
            <ChartOrgTrend dailyActiveOrgStats={props.dailyActiveOrgStats} />
            <ChartDAU dailyActiveUserStats={props.dailyActiveUserStats} />
        </>
    ), [props]);

    return content;
}

const MemoizedDashboardChartSection = React.memo(DashboardChartSection);
export default MemoizedDashboardChartSection;
