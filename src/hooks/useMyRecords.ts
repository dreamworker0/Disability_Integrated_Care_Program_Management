import { useState, useEffect } from 'react';
import { useAuth } from './useAuth';
import { getMonthlyMyActivityRecords } from '../lib/firestore/activityRecords';
import type { ActivityRecord } from '../types/activityRecord';
import toast from 'react-hot-toast';
import { logger } from '../lib/logger';

export function useMyRecords() {
  const { userData } = useAuth();
  const [thisMonthRecords, setThisMonthRecords] = useState<ActivityRecord[]>([]);
  const [lastMonthRecords, setLastMonthRecords] = useState<ActivityRecord[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    async function loadRecords() {
      if (!userData?.organizationId || !userData?.uid) {
        setIsLoading(false);
        return;
      }
      try {
        const now = new Date();
        const thisYearMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
        
        const lastMonthDate = new Date(now.getFullYear(), now.getMonth() - 1, 1);
        const lastYearMonth = `${lastMonthDate.getFullYear()}-${String(lastMonthDate.getMonth() + 1).padStart(2, '0')}`;

        const [thisMonth, lastMonth] = await Promise.all([
          getMonthlyMyActivityRecords(userData.organizationId, userData.uid, thisYearMonth),
          getMonthlyMyActivityRecords(userData.organizationId, userData.uid, lastYearMonth)
        ]);

        setThisMonthRecords(thisMonth);
        setLastMonthRecords(lastMonth);
      } catch (err) {
        { logger.error('내 활동 기록 불러오기 실패:', err); toast.error('내 활동 기록 불러오기 실패:'); };
        toast.error('활동 기록을 불러오는데 실패했습니다.');
      } finally {
        setIsLoading(false);
      }
    }
    loadRecords();
  }, [userData]);

  return { thisMonthRecords, lastMonthRecords, isLoading };
}
