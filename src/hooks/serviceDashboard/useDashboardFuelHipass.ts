import { useState, useCallback } from 'react';
import { loadFuelHipassStats } from './loadFuelHipassStats';

export function useDashboardFuelHipass() {
    const [fuelStats, setFuelStats] = useState<{
        totalCount: number; totalCost: number;
        monthCount: number; monthCost: number; prevMonthCost: number;
    } | null>(null);
    const [hipassStats, setHipassStats] = useState<{
        totalCount: number; totalAmount: number;
        monthCount: number; monthAmount: number; prevMonthAmount: number;
    } | null>(null);
    const [dailyFuelCost, setDailyFuelCost] = useState<{ date: string; cost: number }[]>([]);
    const [dailyHipassAmount, setDailyHipassAmount] = useState<{ date: string; amount: number }[]>([]);

    const fetchFuelHipassStats = useCallback(async () => {
        await loadFuelHipassStats({
            setFuelStats,
            setHipassStats,
            setDailyFuelCost,
            setDailyHipassAmount,
        });
    }, []);

    return {
        fuelStats,
        hipassStats,
        dailyFuelCost,
        dailyHipassAmount,
        fetchFuelHipassStats
    };
}
