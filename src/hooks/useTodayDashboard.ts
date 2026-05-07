import { useState, useEffect, useCallback } from 'react';
import { useAuth } from './useAuth';
import { format } from 'date-fns';
import { getActivityPlansByMonth } from '../lib/firestore/activityPlans';
import { getBeneficiaries } from '../lib/firestore/beneficiaries';
import { getClassMatchings } from '../lib/firestore/classMatchings';
import type { ActivityPlan } from '../types/activityPlan';
import type { Beneficiary } from '../types/beneficiary';
import type { ClassMatching } from '../types/classMatching';
import type { ActivityRecord } from '../types/activityRecord';
import { getMonthlyMyActivityRecords } from '../lib/firestore/activityRecords';
import { fetchPublicHolidays } from '../lib/holidayApi';

export function useTodayDashboard(targetDate: Date = new Date()) {
  const { userData } = useAuth();
  const [isLoading, setIsLoading] = useState(true);
  const [plans, setPlans] = useState<ActivityPlan[]>([]);
  const [beneficiaries, setBeneficiaries] = useState<Record<string, Beneficiary>>({});
  const [myMatchings, setMyMatchings] = useState<ClassMatching[]>([]);
  const [myGroups, setMyGroups] = useState<string[]>([]);
  const [todayRecords, setTodayRecords] = useState<ActivityRecord[]>([]);
  const [holidays, setHolidays] = useState<Record<string, string>>({});

  const targetDateStr = format(targetDate, 'yyyy-MM-dd');

  const fetchData = useCallback(async () => {
    const userId = userData?.uid || userData?.id;
    
    if (!userData?.organizationId || !userId) {
      setIsLoading(false);
      return;
    }
    try {
      setIsLoading(true);
      const todayStr = targetDateStr;
      const yearMonthStr = targetDateStr.substring(0, 7);
      
      const targetYear = targetDate.getFullYear();
      const [allPlans, benList, matchings, myRecords, holidayMap] = await Promise.all([
        getActivityPlansByMonth(userData.organizationId, yearMonthStr),
        getBeneficiaries(userData.organizationId),
        getClassMatchings(userData.organizationId, yearMonthStr),
        getMonthlyMyActivityRecords(userData.organizationId, userId, yearMonthStr),
        fetchPublicHolidays(targetYear)
      ]);

      setHolidays(holidayMap);

      setTodayRecords(myRecords.filter(r => r.date === todayStr));

      const benMap = benList.reduce((acc, b) => {
        acc[b.id] = b;
        return acc;
      }, {} as Record<string, Beneficiary>);
      setBeneficiaries(benMap);

      // 직원이 담당하는 반(group) 목록 추출
      // 데이터 로드 순서에 따른 오류(일부 찌꺼기 데이터가 먼저 읽히는 문제)를 방지하기 위해,
      // 해당 반에서 가장 많이 지정된(다수결) staffId를 그 반의 대표 담당자로 판단합니다.
      const groupStaffCountMap: Record<string, Record<string, number>> = {};
      matchings.forEach(m => {
        if (m.group && m.staffId) {
          if (!groupStaffCountMap[m.group]) groupStaffCountMap[m.group] = {};
          groupStaffCountMap[m.group][m.staffId] = (groupStaffCountMap[m.group][m.staffId] || 0) + 1;
        }
      });

      const groupStaffMap: Record<string, string> = {};
      Object.keys(groupStaffCountMap).forEach(group => {
        const counts = groupStaffCountMap[group];
        let maxCount = 0;
        let repStaffId = '';
        Object.keys(counts).forEach(staffId => {
          if (counts[staffId] > maxCount) {
            maxCount = counts[staffId];
            repStaffId = staffId;
          }
        });
        groupStaffMap[group] = repStaffId;
      });

      const myGroups = Object.keys(groupStaffMap).filter(g => groupStaffMap[g] === userId);

      // 활동 계획 필터링: 내가 직접 담당자(staffUid)로 지정되었거나, 내가 담당하는 반(group)의 일정인 경우
      const todayPlans = allPlans.filter(p => 
        p.date === todayStr && 
        (p.staffUid === userId || (p.group && myGroups.includes(p.group)))
      );
      
      // 커스텀 정렬: 지정된 timeSlot 우선 정렬 후 startTime 정렬
      const timeSlotOrder = [
        '송영1',
        '오전프',
        '점심',
        '오후프1',
        '오후프2',
        '송영2'
      ];
      
      todayPlans.sort((a, b) => {
        const indexA = timeSlotOrder.indexOf(a.timeSlot || '');
        const indexB = timeSlotOrder.indexOf(b.timeSlot || '');
        
        if (indexA !== -1 && indexB !== -1) {
          if (indexA !== indexB) return indexA - indexB;
        } else if (indexA !== -1) {
          return -1;
        } else if (indexB !== -1) {
          return 1;
        }
        
        return (a.startTime || '').localeCompare(b.startTime || '');
      });

      setPlans(todayPlans);

      // 1. 내가 담당하는 반(group)에 속한 경우 (해당 반 전체 포함)
      // 2. 반이 배정되지 않은(미배정) 경우에 한하여, 개별적으로 내 uid/id가 staffId로 지정된 경우 포함
      // 이렇게 해야 다른 반(예: C반)에 소속된 특정 이용자에게 과거 담당자 ID가 남아있어 내 화면에 뜨는 버그를 방지할 수 있습니다.
      const mine = matchings.filter(m => 
        (m.group && myGroups.includes(m.group)) || 
        (!m.group && m.staffId === userId)
      );
      
      setMyMatchings(mine);
      setMyGroups(myGroups);

    } catch (err) {
      console.error(err);
    } finally {
      setIsLoading(false);
    }
  }, [userData?.organizationId, userData?.uid, userData?.id, targetDateStr, targetDate]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  return { isLoading, plans, beneficiaries, myMatchings, myGroups, todayRecords, holidays, refresh: fetchData, fetchedDateStr: targetDateStr };
}
