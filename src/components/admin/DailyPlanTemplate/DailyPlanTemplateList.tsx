import { Clock, Users } from 'lucide-react';
import { WEEKDAY_ORDER, hasWeekdayOverrides, type DailyPlanTemplate } from '../../../types/dailyPlanTemplate';

interface Props {
  templates: DailyPlanTemplate[];
  /** templateId → 연결된 이용자 이름 목록 */
  usageMap: Record<string, string[]>;
  selectedId: string | null;
  onSelect: (id: string) => void;
}

/** 계획틀의 전체 항목 수 — 공통 슬롯 + 요일별 override 슬롯 합계 */
function countSlots(tmpl: DailyPlanTemplate): number {
  const weekdayCount = WEEKDAY_ORDER.reduce<number>(
    (sum, w) => sum + (tmpl.slotsByWeekday?.[w]?.length ?? 0),
    0,
  );
  return tmpl.slots.length + weekdayCount;
}

/** 하루 계획틀 관리 좌측 목록 패널. 선택한 계획틀의 상세는 우측 카드에서 보여준다. */
export default function DailyPlanTemplateList({ templates, usageMap, selectedId, onSelect }: Props) {
  return (
    <div className="glass-card p-3 lg:sticky lg:top-4">
      <div className="flex items-center justify-between px-2 pb-2 mb-1 border-b border-surface-200/70 dark:border-surface-700/60">
        <h2 id="daily-plan-template-list-label" className="text-sm font-bold text-surface-800 dark:text-surface-100">
          계획틀 목록
        </h2>
        <span className="text-xs font-medium text-surface-500 dark:text-surface-500">{templates.length}개</span>
      </div>

      <ul
        aria-labelledby="daily-plan-template-list-label"
        className="flex flex-col gap-1 max-h-[70vh] overflow-y-auto"
      >
        {templates.map(tmpl => {
          const isSelected = tmpl.id === selectedId;
          const usageCount = (usageMap[tmpl.id] ?? []).length;
          return (
            <li key={tmpl.id}>
              <button
                type="button"
                onClick={() => onSelect(tmpl.id)}
                aria-current={isSelected ? 'true' : undefined}
                aria-label={`${tmpl.label} 계획틀 (${countSlots(tmpl)}개 항목, 연결된 이용자 ${usageCount}명)`}
                className={`w-full text-left px-3 py-2.5 rounded-xl border transition-all ${
                  isSelected
                    ? 'bg-primary-50 dark:bg-primary-900/25 border-primary-300 dark:border-primary-700 shadow-sm'
                    : 'bg-transparent border-transparent hover:bg-surface-100/70 dark:hover:bg-surface-800/60'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span
                    className={`font-semibold truncate ${
                      isSelected
                        ? 'text-primary-700 dark:text-primary-300'
                        : 'text-surface-800 dark:text-surface-100'
                    }`}
                  >
                    {tmpl.label}
                  </span>
                  {hasWeekdayOverrides(tmpl) && (
                    <span
                      className="shrink-0 text-[10px] font-bold px-1.5 py-0.5 rounded-md bg-amber-100 dark:bg-amber-900/40 text-amber-700 dark:text-amber-200 border border-amber-300 dark:border-amber-700"
                      title="요일별로 다른 시간표를 사용합니다."
                    >
                      요일별
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-3 mt-1 text-xs text-surface-500 dark:text-surface-400">
                  <span className="inline-flex items-center gap-1">
                    <Clock className="w-3 h-3" aria-hidden="true" />
                    {countSlots(tmpl)}개 항목
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <Users className="w-3 h-3" aria-hidden="true" />
                    {usageCount}명
                  </span>
                </div>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
