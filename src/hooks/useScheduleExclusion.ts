/**
 * useScheduleExclusion — 기관 주말·공휴일 제외 설정(이력)을 화면에서 읽기 위한 훅
 *
 * 설정 화면의 "주말·공휴일 설정 이력"(organizations/{orgId}/scheduleSettings)이
 * 단일 출처다. 이력이 없는 달은 기관 문서의 레거시 필드(excludeWeekends /
 * excludeHolidays)를 폴백으로 쓰고, 그것도 없으면 기본값(모두 제외)이다.
 *
 * 배경: 예전에는 달력이 기관 문서 필드만 읽었는데 그 필드를 바꾸는 UI가 없어,
 * 설정에서 "주말 포함"으로 바꿔도 활동기록·활동계획 달력에 주말이 나오지 않았다.
 *
 * 쓰기(추가/수정/삭제)는 관리자 설정 화면 전용인 useScheduleSettings 를 쓴다.
 */
import { useState, useEffect, useCallback } from 'react';
import { useAuth } from './useAuth';
import { getScheduleSettings } from '../lib/firestore/scheduleSettings';
import { resolveExclusionFlags, type ExclusionFlags } from '../lib/utils/workingDayUtils';
import type { ScheduleSetting } from '../types/scheduleSetting';
import { logger } from '../lib/logger';

/**
 * @param fallback 기관 문서의 레거시 값. 비동기로 늦게 도착해도 되며,
 *   원시값 의존이라 resolveExclusion 의 참조는 값이 실제로 바뀔 때만 갱신된다.
 */
export function useScheduleExclusion(fallback: Partial<ExclusionFlags> = {}) {
    const { userData } = useAuth();
    const orgId = userData?.organizationId;

    const [settings, setSettings] = useState<ScheduleSetting[]>([]);
    const [loading, setLoading] = useState(true);

    useEffect(() => {
        if (!orgId) {
            setLoading(false);
            return;
        }
        let active = true;
        (async () => {
            try {
                const data = await getScheduleSettings(orgId);
                if (active) setSettings(data);
            } catch (err) {
                // 이력을 못 읽어도 화면은 폴백/기본값으로 그려야 하므로 토스트 없이 로깅만 한다.
                if (active) logger.error('일정 설정 이력 로드 실패:', err);
            } finally {
                if (active) setLoading(false);
            }
        })();
        return () => { active = false; };
    }, [orgId]);

    const { excludeWeekends: fallbackWeekends, excludeHolidays: fallbackHolidays } = fallback;

    /** 표시 중인 달(YYYY-MM)에 적용할 제외 설정 */
    const resolveExclusion = useCallback(
        (yearMonth: string): ExclusionFlags => resolveExclusionFlags(settings, yearMonth, {
            excludeWeekends: fallbackWeekends,
            excludeHolidays: fallbackHolidays,
        }),
        [settings, fallbackWeekends, fallbackHolidays]
    );

    return { scheduleSettings: settings, scheduleSettingsLoading: loading, resolveExclusion };
}

export default useScheduleExclusion;
