import { useState, useEffect, useCallback } from 'react';
import { collection, query, where, getDocs, orderBy } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { getBeneficiaries } from '../lib/firestore/beneficiaries';
import { logger } from '../lib/logger';

// ─── 타입 정의 ────────────────────────────────────────────────────────────────

export interface MonthlyTrend {
  month: string;
  yearMonth: string;
  voucherHours: number;
  activityHours: number;
  achievementRate: number;
}

export interface WeekdayPattern {
  day: string;
  count: number;
  hours: number;
}

export interface GroupAchievement {
  groupName: string;
  beneficiaryCount: number;
  recordedCount: number;
  achievementRate: number;
}

export interface BeneficiaryMissing {
  beneficiaryId: string;
  beneficiaryName: string;
  voucherHours: number;
  activityHours: number;
  missingHours: number;
  missingRate: number;
}

export interface MonthStats {
  voucherHours: number;
  activityHours: number;
  missingHours: number;
  achievementRate: number;
}

// ─── 유틸리티 ─────────────────────────────────────────────────────────────────

function calcHours(startTime?: string, endTime?: string): number {
  if (!startTime || !endTime) return 0;
  const [sh, sm] = startTime.split(':').map(Number);
  const [eh, em] = endTime.split(':').map(Number);
  const mins = (eh * 60 + em) - (sh * 60 + sm);
  return mins > 0 ? mins / 60 : 0;
}

function getPast6Months(currentYearMonth: string): string[] {
  const [y, m] = currentYearMonth.split('-').map(Number);
  const months: string[] = [];
  for (let i = 5; i >= 0; i--) {
    const d = new Date(y, m - 1 - i, 1);
    const ym = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    months.push(ym);
  }
  return months;
}

const WEEKDAY_LABELS = ['일', '월', '화', '수', '목', '금', '토'];

// ─── 단일 달 통계 조회 ────────────────────────────────────────────────────────
async function fetchMonthStats(orgId: string, ym: string): Promise<{ vHours: number; aHours: number; docs: import('firebase/firestore').QueryDocumentSnapshot[] }> {
  const startDate = `${ym}-01`;
  const endDate = `${ym}-31`;

  const [vSnap, aSnap] = await Promise.all([
    getDocs(query(
      collection(db, 'voucherPayments'),
      where('orgId', '==', orgId),
      where('approvedAt', '>=', startDate),
      where('approvedAt', '<=', `${endDate} 23:59:59`),
    )),
    getDocs(query(
      collection(db, 'activityRecords'),
      where('orgId', '==', orgId),
      where('date', '>=', startDate),
      where('date', '<=', endDate),
    )),
  ]);

  let vHours = 0;
  vSnap.docs.forEach(d => {
    const data = d.data();
    // totalMinutes 또는 usedHours 필드 지원
    if (data.totalMinutes) {
      vHours += Number(data.totalMinutes) / 60;
    } else if (data.usedHours) {
      vHours += Number(data.usedHours);
    }
  });

  let aHours = 0;
  aSnap.docs.forEach(d => {
    const data = d.data();
    aHours += calcHours(data.startTime as string, data.endTime as string);
  });

  return { vHours, aHours, docs: aSnap.docs };
}

// ─── 메인 훅 ──────────────────────────────────────────────────────────────────

export function useAnalyticsDashboard(orgId: string, yearMonth: string) {
  const [loading, setLoading] = useState(false);
  const [monthStats, setMonthStats] = useState<MonthStats>({
    voucherHours: 0, activityHours: 0, missingHours: 0, achievementRate: 0,
  });
  const [trendData, setTrendData] = useState<MonthlyTrend[]>([]);
  const [weekdayData, setWeekdayData] = useState<WeekdayPattern[]>([]);
  const [groupData, setGroupData] = useState<GroupAchievement[]>([]);
  const [beneficiaryRanking, setBeneficiaryRanking] = useState<BeneficiaryMissing[]>([]);

  const fetchAll = useCallback(async () => {
    if (!orgId) return;
    setLoading(true);

    try {
      const past6 = getPast6Months(yearMonth);

      // ── 1. 6개월 트렌드 — 실패해도 개별 월은 건너뜀 ─────────────────────
      const trendSettled = await Promise.allSettled(
        past6.map(ym => fetchMonthStats(orgId, ym).then(result => ({ ym, ...result })))
      );

      const trend: MonthlyTrend[] = past6.map((ym, idx) => {
        const result = trendSettled[idx];
        if (result.status === 'fulfilled') {
          const { vHours, aHours } = result.value;
          const achievementRate = vHours > 0 ? Math.min(100, Math.round((aHours / vHours) * 100)) : 0;
          return {
            month: `${ym.split('-')[1]}월`,
            yearMonth: ym,
            voucherHours: Math.round(vHours * 10) / 10,
            activityHours: Math.round(aHours * 10) / 10,
            achievementRate,
          };
        }
        // 실패한 달은 0으로 표시
        return {
          month: `${ym.split('-')[1]}월`,
          yearMonth: ym,
          voucherHours: 0,
          activityHours: 0,
          achievementRate: 0,
        };
      });
      setTrendData(trend);

      // ── 2. 현재 달 요약 통계 ─────────────────────────────────────────────
      const currentTrend = trend.find(t => t.yearMonth === yearMonth);
      setMonthStats({
        voucherHours: currentTrend?.voucherHours ?? 0,
        activityHours: currentTrend?.activityHours ?? 0,
        missingHours: Math.max(0, Math.round(((currentTrend?.voucherHours ?? 0) - (currentTrend?.activityHours ?? 0)) * 10) / 10),
        achievementRate: currentTrend?.achievementRate ?? 0,
      });

      // ── 3. 현재 달 활동기록 (요일별 + 반별 분석용) ────────────────────────
      const currentMonthResult = trendSettled[past6.indexOf(yearMonth)];
      const currentDocs = currentMonthResult?.status === 'fulfilled'
        ? currentMonthResult.value.docs
        : [];

      // ── 4. 요일별 패턴 ────────────────────────────────────────────────────
      const weekdayMap: Record<number, { count: number; hours: number }> = {};
      for (let i = 0; i < 7; i++) weekdayMap[i] = { count: 0, hours: 0 };

      currentDocs.forEach(d => {
        const data = d.data();
        const dateStr = data.date as string;
        if (!dateStr) return;
        const dow = new Date(dateStr).getDay();
        weekdayMap[dow].count += 1;
        weekdayMap[dow].hours += calcHours(data.startTime as string, data.endTime as string);
      });

      const weekdays: WeekdayPattern[] = [1, 2, 3, 4, 5, 6, 0].map(dow => ({
        day: WEEKDAY_LABELS[dow],
        count: weekdayMap[dow].count,
        hours: Math.round(weekdayMap[dow].hours * 10) / 10,
      }));
      setWeekdayData(weekdays);

      // ── 5. 반별 달성률 — orderBy 없이 조회 후 클라이언트 정렬 ─────────────
      const [groupsResult, beneficiariesResult] = await Promise.allSettled([
        getDocs(query(
          collection(db, 'groups'),
          where('orgId', '==', orgId),
          where('yearMonth', '==', yearMonth),
          // orderBy 제거 → 클라이언트 정렬로 인덱스 불필요
        )),
        getBeneficiaries(orgId),
      ]);

      if (groupsResult.status === 'fulfilled') {
        const groups = groupsResult.value.docs
          .map(d => ({
            id: d.id,
            groupName: d.data().groupName as string,
            beneficiaryIds: (d.data().beneficiaryIds as string[]) ?? [],
          }))
          .sort((a, b) => a.groupName.localeCompare(b.groupName, 'ko')); // 클라이언트 정렬

        const recordedBeneficiaryIds = new Set<string>(
          currentDocs.map(d => d.data().beneficiaryId as string).filter(Boolean)
        );

        const groupAchievements: GroupAchievement[] = groups.map(group => {
          const total = group.beneficiaryIds.length;
          const recorded = group.beneficiaryIds.filter(bid => recordedBeneficiaryIds.has(bid)).length;
          return {
            groupName: group.groupName,
            beneficiaryCount: total,
            recordedCount: recorded,
            achievementRate: total > 0 ? Math.round((recorded / total) * 100) : 0,
          };
        });
        setGroupData(groupAchievements);
      } else {
        logger.error('[useAnalyticsDashboard] 반 데이터 로드 실패:', groupsResult.reason);
        setGroupData([]);
      }

      // ── 6. 수혜자별 누락 랭킹 ─────────────────────────────────────────────
      // 현재 달 바우처 (orderedBy 없이 단순 조회)
      try {
        const vSnap = await getDocs(query(
          collection(db, 'voucherPayments'),
          where('orgId', '==', orgId),
          where('approvedAt', '>=', `${yearMonth}-01`),
          where('approvedAt', '<=', `${yearMonth}-31 23:59:59`),
        ));

        const beneficiaryVoucherMap: Record<string, number> = {};
        vSnap.docs.forEach(d => {
          const data = d.data();
          const name = data.beneficiaryName as string;
          if (!name) return;
          const hours = data.totalMinutes ? Number(data.totalMinutes) / 60 : Number(data.usedHours || 0);
          beneficiaryVoucherMap[name] = (beneficiaryVoucherMap[name] ?? 0) + hours;
        });

        const beneficiaryActivityMap: Record<string, number> = {};
        currentDocs.forEach(d => {
          const data = d.data();
          const name = data.beneficiaryName as string;
          if (!name) return;
          beneficiaryActivityMap[name] = (beneficiaryActivityMap[name] ?? 0)
            + calcHours(data.startTime as string, data.endTime as string);
        });

        const beneficiaries = beneficiariesResult.status === 'fulfilled' ? beneficiariesResult.value : [];

        const ranking: BeneficiaryMissing[] = [];
        Object.entries(beneficiaryVoucherMap).forEach(([name, vHours]) => {
          if (vHours <= 0) return;
          const beneficiary = beneficiaries.find(b => b.name === name);
          const aHours = beneficiaryActivityMap[name] ?? 0;
          const missingHours = Math.max(0, vHours - aHours);
          if (missingHours <= 0) return;
          ranking.push({
            beneficiaryId: beneficiary?.id ?? name,
            beneficiaryName: name,
            voucherHours: Math.round(vHours * 10) / 10,
            activityHours: Math.round(aHours * 10) / 10,
            missingHours: Math.round(missingHours * 10) / 10,
            missingRate: Math.round((missingHours / vHours) * 100),
          });
        });

        ranking.sort((a, b) => b.missingHours - a.missingHours);
        setBeneficiaryRanking(ranking.slice(0, 10));
      } catch (e) {
        logger.error('[useAnalyticsDashboard] 누락 랭킹 로드 실패:', e);
        setBeneficiaryRanking([]);
      }

    } catch (error) {
      logger.error('[useAnalyticsDashboard] 통계 로드 실패:', error);
    } finally {
      setLoading(false);
    }
  }, [orgId, yearMonth]);

  useEffect(() => {
    fetchAll();
  }, [fetchAll]);

  return {
    loading,
    monthStats,
    trendData,
    weekdayData,
    groupData,
    beneficiaryRanking,
    refetch: fetchAll,
  };
}
