/**
 * NonWorkingDayNotice — 오늘이 휴무일이라 다른 날짜를 대신 열었을 때의 안내 배너.
 *
 * 오늘 날짜로 열었다가 주말·공휴일이라 아무것도 없는 빈 화면을 보여 주면, 사용자는
 * 데이터가 사라진 것으로 읽는다. 최근 운영일을 대신 열되 **왜 그 날짜인지 밝히고**
 * 오늘로 돌아갈 길을 함께 둔다.
 */
import { format } from 'date-fns';

interface Props {
  /** 오늘 날짜 */
  today: Date;
  /** 대신 열어 준 날짜 */
  shownDate: Date;
  /** 휴일명 (공휴일이 아니면 비움 — 주말 등) */
  holidayName?: string;
  /** 오늘 화면으로 이동 */
  onGoToToday: () => void;
}

export default function NonWorkingDayNotice({ today, shownDate, holidayName, onGoToToday }: Props) {
  return (
    <div
      role="status"
      className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border border-amber-200 dark:border-amber-800/60 bg-amber-50 dark:bg-amber-900/20 px-4 py-3"
    >
      <span className="text-sm text-amber-800 dark:text-amber-200">
        오늘({format(today, 'M월 d일')})은 <strong>{holidayName || '휴무일'}</strong>이라 최근 운영일인{' '}
        <strong>{format(shownDate, 'M월 d일')}</strong>을 열었습니다.
      </span>
      <button
        type="button"
        onClick={onGoToToday}
        className="btn btn-outline btn-sm ml-auto shrink-0"
        aria-label={`오늘(${format(today, 'M월 d일')}) 화면으로 이동`}
      >
        오늘 보기
      </button>
    </div>
  );
}
