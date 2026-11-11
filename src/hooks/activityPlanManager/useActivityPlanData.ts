import { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { format } from 'date-fns';
import { useAuth } from '../useAuth';
import { getActivityPlansByDate } from '../../lib/firestore/activityPlans';
import { getDailyPlanTemplates } from '../../lib/firestore/dailyPlanTemplates';
import { fetchMonthlyOrgData, peekMonthlyOrgData, invalidateMonthlyOrgDataSnapshot } from '../../lib/firestore/monthlyOrgData';
import type { MonthlyOrgData, MonthlyOrgDataOptions } from '../../lib/firestore/monthlyOrgData';
import { useActivityCalendarView } from '../activityRecord/useActivityCalendarView';
import { useScheduleExclusion } from '../useScheduleExclusion';
import { getGroupsForYearMonth } from '../../lib/groupHistory';
import { isBeneficiaryActiveInMonth } from '../../lib/beneficiaryUtils';
import toast from '../../lib/toast';

import type { ActivityPlan } from '../../types/activityPlan';
import type { Beneficiary } from '../../types/beneficiary';
import type { Organization } from '../../types/organization';
import type { User as AppUser } from '../../types/user';
import type { Program } from '../../types/program';
import type { DailyPlanTemplate } from '../../types/dailyPlanTemplate';
import type { ClassMatching } from '../../types/classMatching';
import type { BeneficiaryMonthlyActivity } from '../../types/beneficiaryMonthlyActivity';
import type { DailyPlanTemplateItem } from '../../components/admin/DailyPlanTemplate/types';
import { useDebouncedMonthEffect } from '../useDebouncedMonthEffect';
import { logger } from '../../lib/logger';
import { localCache } from '../../lib/localCache';
import { buildProgramCategoryMap } from '../../lib/activityPlanProgramCategory';

/** 월 무관 — 최초 1회 + mutation 후 재조회 시에만 */
const STATIC_OPTIONS: MonthlyOrgDataOptions = {
  beneficiaries: true,
  organization: true,
  templates: true,
  members: true,
  programs: true,
};

/** 월 종속 — 월이 바뀌면 다시 가져옴 */
const MONTHLY_OPTIONS: MonthlyOrgDataOptions = {
  plans: true,
  classMatchings: true,
  monthlyActivities: true,
  customHolidays: true,
};

/**
 * useActivityPlanData — 활동계획 화면의 데이터 로드·달력 뷰·필터
 * (useActivityPlanManager 의 서브훅)
 *
 * static(월 무관) → monthly(월 종속) 순서 로드, stale-while-revalidate 스냅샷,
 * 날짜 부분 재조회(refetchDates), 계획틀 캐시 무효화 구독을 담당한다.
 */
export function useActivityPlanData() {
  const { userData } = useAuth();

  const [plans, setPlans] = useState<ActivityPlan[]>([]);
  // 이용자·기관 원본은 static 으로 한 번 받고, 월별 필터(종결 월·반 이력)는 아래에서 현재 월 기준으로 파생한다.
  // 예전에는 static 로드 시점의 월로 한 번만 걸러 상태에 넣어, 월을 옮겨도 이용자·반 목록이 첫 진입 월에
  // 고정됐다(2026-10-14 테스트 확충 중 발견).
  const [allBeneficiaries, setAllBeneficiaries] = useState<Beneficiary[]>([]);
  const [organization, setOrganization] = useState<Organization | null>(null);
  const [employees, setEmployees] = useState<AppUser[]>([]);
  const [allProgramObjects, setAllProgramObjects] = useState<Program[]>([]);
  // programs/programObjects 는 allProgramObjects 에서 파생 — 별도 상태 동기화 불필요 (Gemini 리뷰)
  const programObjects = useMemo(() => allProgramObjects.filter(p => p.isActive), [allProgramObjects]);
  const programs = useMemo(() => Array.from(new Set(programObjects.map(p => p.subCategory))), [programObjects]);
  const [dailyPlanTemplatesData, setDailyPlanTemplatesData] = useState<DailyPlanTemplate[]>([]);
  const [classMatchings, setClassMatchings] = useState<ClassMatching[]>([]);
  const [beneficiaryActivities, setBeneficiaryActivities] = useState<BeneficiaryMonthlyActivity[]>([]);
  const [loading, setLoading] = useState(false);
  const [holidays, setHolidays] = useState<Record<string, string>>({});
  // 기관 문서의 레거시 주말·공휴일 필드 — scheduleSettings 이력이 없는 달의 폴백으로만 쓴다.
  const [orgLegacyExclusion, setOrgLegacyExclusion] = useState<{ excludeWeekends?: boolean; excludeHolidays?: boolean }>({});
  const [orgDailyPlanTemplate, setOrgDailyPlanTemplate] = useState<DailyPlanTemplateItem[] | undefined>(undefined);

  const [filterTypes, setFilterTypes] = useState<string[]>(['all']);

  // 주말·공휴일 제외 설정 — 설정 화면의 "주말·공휴일 설정 이력"이 단일 출처다.
  const { resolveExclusion } = useScheduleExclusion(orgLegacyExclusion);
  const resolveExcludeWeekends = useCallback(
    (ym: string) => resolveExclusion(ym).excludeWeekends,
    [resolveExclusion]
  );

  // 달력 뷰(현재 월·뷰 타입·표시 날짜·이동) — 공용 훅 재사용 (이 화면은 focusMonth 없음 → null)
  const {
    currentMonth, setCurrentMonth, viewType, setViewType, displayDays,
  } = useActivityCalendarView(null, resolveExcludeWeekends);

  const currentYearMonth = format(currentMonth, 'yyyy-MM');

  // 종결(endDate)은 월 기준 — 종결 월까지는 계획 입력 대상으로 남는다. 보고 있는 월 기준으로 거른다.
  const beneficiaries = useMemo(
    () => allBeneficiaries.filter(b => isBeneficiaryActiveInMonth(b, currentYearMonth)),
    [allBeneficiaries, currentYearMonth],
  );

  // 반 목록: 그 달 반별 매칭에 나온 반이 우선이고, 매칭이 없으면 기관의 반 이력(그 달 기준)으로 폴백한다.
  const allGroups = useMemo(() => {
    const fromMatchings = Array.from(new Set(classMatchings.map(m => m.group).filter(Boolean))).sort();
    return fromMatchings.length > 0 ? fromMatchings : getGroupsForYearMonth(organization, currentYearMonth);
  }, [classMatchings, organization, currentYearMonth]);

  const orgSettings = useMemo(() => ({
    ...resolveExclusion(format(currentMonth, 'yyyy-MM')),
    dailyPlanTemplate: orgDailyPlanTemplate,
  }), [resolveExclusion, currentMonth, orgDailyPlanTemplate]);

  const dailyPlanTemplate = orgSettings.dailyPlanTemplate || [];
  const REQUIRED_SLOTS = dailyPlanTemplate.map(t => t.name);

  // 프로그램명 → {대분류, 중분류} 맵 (저장 시 계획에 분류를 denormalize 하는 데 사용).
  // 비활성 프로그램도 포함한 전체 목록으로 만든다 — 그러지 않으면 비활성 프로그램을 쓰는
  // 계획을 재저장할 때 분류표에 값이 있는데도 대분류/중분류가 유실된다.
  const programCategoryMap = useMemo(() => buildProgramCategoryMap(allProgramObjects), [allProgramObjects]);
  // '신규 프로그램' 판별용 이름 집합도 전체 목록 기준. 비활성 프로그램은 이미 등록된
  // 것이므로 신규로 잡아 중복 등록(addProgram)하지 않도록 한다. (드롭다운 옵션인
  // programs/programObjects 는 활성만 노출)
  const knownProgramNames = useMemo(
    () => new Set(allProgramObjects.map(p => p.subCategory).filter(Boolean)),
    [allProgramObjects]
  );

  const toggleFilter = (id: string) => {
    if (id === 'all') {
      setFilterTypes(['all']);
    } else {
      let newFilters = filterTypes.filter(f => f !== 'all');
      if (newFilters.includes(id)) {
        newFilters = newFilters.filter(f => f !== id);
      } else {
        newFilters.push(id);
      }
      if (newFilters.length === 0) newFilters = ['all'];
      setFilterTypes(newFilters);
    }
  };

  // 월 빠른 전환 등으로 페칭이 겹칠 때 늦게 도착한 이전 응답이 상태를 덮지 않도록 한다.
  const fetchSeqRef = useRef(0);
  // static 데이터 최초 로드 완료 여부 — 월 데이터는 static 로드 후에만 의미가 있으므로 순서 보호용.
  const staticLoadedRef = useRef(false);
  // static 로드 진행 중 여부 — 월 이동 시 "아직 로딩 중"(기다림)과 "실패한 뒤"(재시도)를 구분한다.
  const staticInFlightRef = useRef(false);

  /** 월 무관 데이터 (beneficiaries, organization, templates, members, programs) 최초 1회 로드 */
  const fetchStaticData = async () => {
    if (!userData?.organizationId) return;
    staticInFlightRef.current = true;
    try {
      const yearMonth = format(currentMonth, 'yyyy-MM');
      const data = await fetchMonthlyOrgData(userData.organizationId, yearMonth, STATIC_OPTIONS);
      // 월별 필터는 걸지 않고 원본을 둔다 — beneficiaries·allGroups 가 보고 있는 월 기준으로 파생한다.
      setAllBeneficiaries(data.beneficiaries ?? []);
      const orgData = data.organization ?? null;
      setOrganization(orgData);
      setOrgLegacyExclusion({
        excludeWeekends: orgData?.excludeWeekends,
        excludeHolidays: orgData?.excludeHolidays,
      });
      setOrgDailyPlanTemplate(orgData?.dailyPlanTemplate);
      setDailyPlanTemplatesData(data.templates ?? []);
      setEmployees((data.members ?? []).filter(e => !e.disabledAt));
      setAllProgramObjects(data.programs ?? []);
      staticLoadedRef.current = true;
    } catch (error) {
      logger.error('Error fetching static data:', error);
      toast.error('기본 데이터를 불러오지 못했습니다.');
    } finally {
      staticInFlightRef.current = false;
    }
  };

  /**
   * 월 종속 데이터 (plans, classMatchings, monthlyActivities, holidays) 로드.
   * @param opts.skipSnapshot mutation 직후 재조회 시 true.
   */
  const fetchMonthlyData = async (opts?: { skipSnapshot?: boolean }) => {
    if (!userData?.organizationId) return;
    const seq = ++fetchSeqRef.current;
    const yearMonth = format(currentMonth, 'yyyy-MM');

    const applyMonthlyData = (data: MonthlyOrgData) => {
      setPlans(data.plans ?? []);
      setClassMatchings(data.classMatchings ?? []);
      setBeneficiaryActivities(data.monthlyActivities ?? []);
      setHolidays(data.holidays ?? {});
      // allGroups 는 classMatchings·organization·현재 월에서 파생된다 (위 useMemo)
    };

    // stale-while-revalidate: 마지막 페칭 스냅샷이 있으면 스피너 없이 즉시 그림.
    const cached = opts?.skipSnapshot
      ? null
      : peekMonthlyOrgData(userData.organizationId, yearMonth, MONTHLY_OPTIONS);
    if (cached) applyMonthlyData(cached);
    else setLoading(true);

    // 콜드 로딩(메모리 스냅샷 없음): Firestore 로컬(IndexedDB) 캐시로 첫 화면을 먼저 그린다.
    let serverApplied = false;
    if (!cached && !opts?.skipSnapshot) {
      fetchMonthlyOrgData(userData.organizationId, yearMonth, MONTHLY_OPTIONS, { source: 'cache' })
        .then(cacheData => {
          if (serverApplied || seq !== fetchSeqRef.current) return;
          if ((cacheData.plans?.length ?? 0) === 0) return;
          applyMonthlyData(cacheData);
          setLoading(false);
        })
        .catch(() => { /* 캐시 선표시 실패는 무시 — 서버 페칭이 곧 그린다 */ });
    }

    try {
      const data = await fetchMonthlyOrgData(userData.organizationId, yearMonth, MONTHLY_OPTIONS);
      if (seq !== fetchSeqRef.current) return;
      serverApplied = true;
      applyMonthlyData(data);
    } catch (error) {
      if (seq !== fetchSeqRef.current) return;
      logger.error('Error fetching monthly data:', error);
      toast.error('월별 데이터를 불러오지 못했습니다.');
    } finally {
      if (seq === fetchSeqRef.current) setLoading(false);
    }
  };

  /** mutation 직후 전체 월 데이터 재조회 (skipSnapshot: true) */
  const fetchData = () => fetchMonthlyData({ skipSnapshot: true });

  // static 완료 뒤 이어서 부르는 monthly 는 그 시점의 최신 currentMonth 로 불러야 한다 — 마운트 시점 클로저를
  // 쓰면 static 로딩 중에 월을 옮긴 경우 옛 달을 불러온다.
  const fetchMonthlyLatestRef = useRef(fetchMonthlyData);
  fetchMonthlyLatestRef.current = fetchMonthlyData;

  // ── 최초 마운트 시 static 데이터 로드 → 완료 후 monthly 데이터 로드 ──
  useEffect(() => {
    if (!userData?.organizationId) return;
    staticLoadedRef.current = false;
    fetchStaticData().then(() => {
      fetchMonthlyLatestRef.current();
    });
    // orgId 변경 시에만 재실행 (currentMonth 변경은 아래 useDebouncedMonthEffect가 담당)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userData?.organizationId]);

  // 월 빠른 연속 이동 시 중간 월 페칭을 막는다 — 첫 진입은 위 useEffect에서 처리, 이후 변경만 디바운스.
  // static 로드가 실패한 채라면 월 이동 때 static 부터 다시 시도한다 — 예전에는 한 번 실패하면 이후 월 이동이
  // 전부 무시돼, 달력은 다른 달인데 계획은 첫 달 것이 남았다(2026-10-14 테스트 확충 중 발견).
  useDebouncedMonthEffect(
    () => {
      if (staticLoadedRef.current) fetchMonthlyData();
      // 로딩 중이면 기다린다 — 끝나면 위 effect 가 최신 월로 monthly 를 부른다
      else if (!staticInFlightRef.current) fetchStaticData().then(() => fetchMonthlyLatestRef.current());
    },
    [currentMonth, userData?.organizationId],
    !!userData?.organizationId,
  );

  /**
   * mutation 직후 영향받은 날짜의 계획만 부분 재조회한다.
   * 한 달 계획이 수천 건이라 매 저장마다 월 전체를 재다운로드하면 수 초씩 걸리던 것을,
   * 해당 날짜(수십 건)만 다시 받아 상태에 병합하는 방식으로 줄인다.
   * 실패 시에는 기존 전체 재조회로 폴백한다.
   */
  const refetchDates = async (dates: (string | undefined)[]) => {
    const orgId = userData?.organizationId;
    if (!orgId) return;
    const uniq = Array.from(new Set(dates.filter((d): d is string => !!d)));
    if (uniq.length === 0) {
      fetchData();
      return;
    }
    try {
      const lists = await Promise.all(uniq.map(d => getActivityPlansByDate(orgId, d)));
      const fresh = lists.flat();
      setPlans(prev => [...prev.filter(p => !uniq.includes(p.date)), ...fresh]);
      // 메모리 스냅샷은 mutation 이전 데이터로 남으므로 해당 월을 무효화한다
      new Set(uniq.map(d => d.slice(0, 7))).forEach(ym => invalidateMonthlyOrgDataSnapshot(orgId, ym));
    } catch (err) {
      logger.error('날짜 부분 재조회 실패 — 전체 재조회로 폴백:', err);
      fetchData();
    }
  };

  // 계획틀 설정(DailyPlanTemplateManager)에서 템플릿을 수정/추가/삭제하면 localCache가
  // 무효화된다. 같은 탭에 마운트된 이 화면은 fetchData 의존성이 바뀌지 않아 갱신되지 않으므로,
  // 무효화 신호를 구독해 템플릿만 즉시 refetch 한다(새로고침 없이 정합성 확보).
  useEffect(() => {
    const orgId = userData?.organizationId;
    if (!orgId) return;
    const unsub = localCache.subscribe(`dailyPlanTemplates_${orgId}`, () => {
      getDailyPlanTemplates(orgId)
        .then(setDailyPlanTemplatesData)
        .catch(err => logger.error('계획틀 캐시 무효화 후 refetch 실패:', err));
    });
    return unsub;
  }, [userData?.organizationId]);

  const getPlansForDay = (date: Date) => {
    const dateStr = format(date, 'yyyy-MM-dd');
    return plans.filter(p => p.date === dateStr);
  };

  const getStaffName = (uid?: string) => {
    if (!uid) return '직원 미지정';
    const emp = employees.find(e => (e.id || e.uid) === uid);
    return emp ? emp.name : '알수없음';
  };

  return {
    currentMonth, setCurrentMonth, viewType, setViewType, displayDays,
    plans, beneficiaries, allGroups, employees, programs, programObjects,
    dailyPlanTemplatesData, classMatchings, beneficiaryActivities, loading, holidays, orgSettings,
    filterTypes, toggleFilter,
    programCategoryMap, knownProgramNames,
    REQUIRED_SLOTS,
    // 외부(일괄 업로드 onSuccess 등)에서는 mutation 직후에 호출하므로 스냅샷을 건너뛴다.
    fetchData,
    refetchDates,
    getPlansForDay, getStaffName,
  };
}
