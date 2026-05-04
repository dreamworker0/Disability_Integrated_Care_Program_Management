import { useState, useEffect, useCallback } from 'react';
import { useAuth } from './useAuth';
import { format } from 'date-fns';
import { getActivityPlansByMonth } from '../lib/firestore/activityPlans';
import { getBeneficiaries } from '../lib/firestore/beneficiaries';
import type { ActivityPlan } from '../types/activityPlan';
import type { Beneficiary } from '../types/beneficiary';

export function useTodayDashboard() {
  const { userData } = useAuth();
  const [isLoading, setIsLoading] = useState(true);
  const [plans, setPlans] = useState<ActivityPlan[]>([]);
  const [beneficiaries, setBeneficiaries] = useState<Record<string, Beneficiary>>({});

  const fetchData = useCallback(async () => {
    if (!userData?.organizationId || !userData?.uid) {
      setIsLoading(false);
      return;
    }
    try {
      setIsLoading(true);
      const todayStr = format(new Date(), 'yyyy-MM-dd');
      const yearMonthStr = format(new Date(), 'yyyy-MM');
      
      const [allPlans, benList] = await Promise.all([
        getActivityPlansByMonth(userData.organizationId, yearMonthStr),
        getBeneficiaries(userData.organizationId)
      ]);

      const todayPlans = allPlans.filter(p => p.date === todayStr && p.staffUid === userData.uid);
      // 시간순 정렬
      todayPlans.sort((a, b) => (a.startTime || '').localeCompare(b.startTime || ''));
      setPlans(todayPlans);

      const benMap = benList.reduce((acc, b) => {
        acc[b.id] = b;
        return acc;
      }, {} as Record<string, Beneficiary>);
      setBeneficiaries(benMap);

    } catch (err) {
      console.error(err);
    } finally {
      setIsLoading(false);
    }
  }, [userData?.organizationId, userData?.uid]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  return { isLoading, plans, beneficiaries, refresh: fetchData };
}
