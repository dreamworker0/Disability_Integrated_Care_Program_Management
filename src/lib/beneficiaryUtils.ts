import type { Beneficiary } from '../types/beneficiary';

export interface BeneficiaryHoursInfo {
  allottedHours: number;
  cityHours: number | null;
  /** 시비 그룹형태 이름 (이력 우선). 없으면 null. */
  cityGroupType: string | null;
  isActive: boolean;
}

/**
 * 특정 연월(YYYY-MM) 기준으로 당사자에게 유효했던 배정 시간 및 정책 정보를 구합니다.
 * 히스토리 배열(appliedYearMonth 기준)을 검색하여 해당 연월 이하의 가장 최신 이력을 반환합니다.
 * 매칭되는 이력이 없는 경우 당사자의 기본 값을 Fallback으로 사용합니다.
 *
 * @param beneficiary 당사자(이용자) 객체
 * @param yearMonth 조회 대상 연월 (예: "2026-05")
 */
export function getBeneficiaryHoursForMonth(
  beneficiary: Beneficiary,
  yearMonth: string
): BeneficiaryHoursInfo {
  const defaultInfo: BeneficiaryHoursInfo = {
    allottedHours: beneficiary.allottedHours,
    cityHours: beneficiary.cityHours ?? null,
    cityGroupType: beneficiary.cityGroupType ?? null,
    isActive: beneficiary.isActive,
  };

  if (!beneficiary.history || beneficiary.history.length === 0) {
    return defaultInfo;
  }

  // yearMonth (YYYY-MM) 이하인 이력들만 필터링
  const applicableHistory = beneficiary.history.filter(
    (h) => h.appliedYearMonth && h.appliedYearMonth <= yearMonth
  );

  if (applicableHistory.length === 0) {
    // 만약 해당 월 혹은 그 이전의 이력이 전혀 없다면, 기본 필드를 Fallback으로 반환합니다.
    return defaultInfo;
  }

  // 1. 적용 연월(appliedYearMonth) 기준 내림차순 정렬
  // 2. 만약 동일한 월에 여러 이력이 있는 경우, 조작 일시(updatedAt) 기준 내림차순 정렬
  applicableHistory.sort((a, b) => {
    const monthCompare = b.appliedYearMonth.localeCompare(a.appliedYearMonth);
    if (monthCompare !== 0) return monthCompare;
    return (b.updatedAt || '').localeCompare(a.updatedAt || '');
  });

  const activeHistory = applicableHistory[0];

  return {
    allottedHours: activeHistory.allottedHours,
    cityHours: activeHistory.cityHours ?? null,
    cityGroupType: activeHistory.cityGroupType ?? null,
    isActive: activeHistory.isActive,
  };
}

/** 종결 월(YYYY-MM). 종결일자가 없으면 빈 문자열. */
export function getTerminationYearMonth(beneficiary: Pick<Beneficiary, 'endDate'>): string {
  return beneficiary.endDate ? beneficiary.endDate.substring(0, 7) : '';
}

/**
 * 종결일자가 이미 지났는지 여부.
 * 종결일자 당일까지는 서비스를 이용하므로, 그 날짜가 지난 뒤에만 '종결됨'으로 본다.
 */
export function isBeneficiaryTerminated(
  beneficiary: Pick<Beneficiary, 'endDate'>,
  today: string,
): boolean {
  return !!beneficiary.endDate && beneficiary.endDate < today;
}

/**
 * 특정 **날짜**(YYYY-MM-DD)에 서비스 이용 대상인지 여부 — 활동기록 입력처럼 날짜가 정해진 곳의 판정.
 * 종결일자 다음 날부터는 그 날짜의 기록을 새로 넣을 수 없다 (종결일 당일까지는 가능).
 */
export function isBeneficiaryActiveOnDate(
  beneficiary: Pick<Beneficiary, 'endDate' | 'isActive'>,
  date: string,
): boolean {
  if (beneficiary.endDate) return date <= beneficiary.endDate;
  return beneficiary.isActive;
}

/**
 * 해당 연월(YYYY-MM)에 서비스 이용 대상인지 여부 — 활동기록·활동계획·반매칭 대상 목록의 공통 판정.
 *
 * 종결일자가 있으면 **종결 월까지는 대상**이고 그 다음 달부터 빠진다.
 * (8/31 종결이면 8월 기록·계획은 그대로 입력할 수 있고, 9월부터 목록에서 사라진다.
 *  종결일이 지나 자동 비활성된 뒤에도 종결 월 이전 달의 기록은 계속 입력·정정할 수 있어야 하므로
 *  종결일자가 있는 경우에는 isActive 대신 월 기준으로 판정한다.)
 * 종결일자가 없으면 기존대로 isActive(수동 활성/일시중단) 를 따른다.
 */
export function isBeneficiaryActiveInMonth(
  beneficiary: Pick<Beneficiary, 'endDate' | 'isActive'>,
  yearMonth: string,
): boolean {
  const endYearMonth = getTerminationYearMonth(beneficiary);
  if (endYearMonth) return endYearMonth >= yearMonth;
  return beneficiary.isActive;
}
