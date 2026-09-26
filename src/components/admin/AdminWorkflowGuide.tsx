/**
 * AdminWorkflowGuide — 운영 순서 가이드
 * "이용자 → 반편성 → 활동계획 → 활동기록 → 기록지 출력" 순서를 데이터로 자동 감지해
 * 지금 어디까지 됐는지/다음에 뭘 해야 하는지 안내한다.
 * 핵심 단계(1~4)가 모두 완료된 기관에는 표시하지 않아 화면을 어지럽히지 않는다.
 */
import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { format } from 'date-fns';
import { CheckCircle2, Circle, ArrowRight, ListChecks, X } from 'lucide-react';
import { getClassMatchings } from '../../lib/firestore/classMatchings';
import { getActivityPlansByMonth } from '../../lib/firestore/activityPlans';
import { getActivityRecordsByMonth } from '../../lib/firestore/activityRecords';
import { logger } from '../../lib/logger';

interface Props {
  organizationId?: string | null;
  beneficiaryCount: number;
  /** 최초 설정 위자드가 떠 있는 동안에는 숨긴다 */
  hidden?: boolean;
}

/**
 * 조회 생략 플래그의 키. 조직·월 단위다.
 *
 * 예전에는 `admin-workflow-complete` 하나에 'true' 를 영구 기록했다. 그 결과
 * (1) 같은 기관의 다른 관리자에게는 가이드가 계속 떴고, (2) 한 번 완료한 기기에서는
 * **다음 달에 아무 준비가 안 된 상태에서도** 가이드가 영영 뜨지 않았으며,
 * (3) 키에 조직이 없어 기관을 옮긴 사용자의 새 기관에서도 숨겨졌다.
 *
 * 이 플래그는 "이 기관의 이 달은 이미 확인했다"는 **조회 절약용 힌트**일 뿐이고,
 * 달이 바뀌면 자연히 만료된다. 조직 전체가 공유해야 하는 사실이라면 기기가 아니라
 * organizations 문서에 두어야 한다 — 여기서는 그럴 필요가 없다(신호를 매번 다시 계산한다).
 */
const completeKey = (orgId: string, yearMonth: string) => `admin-workflow-complete:${orgId}:${yearMonth}`;

export default function AdminWorkflowGuide({ organizationId, beneficiaryCount, hidden }: Props) {
  const navigate = useNavigate();
  const [signals, setSignals] = useState<{ matching: boolean; plan: boolean; record: boolean } | null>(null);
  const [dismissed, setDismissed] = useState(false);
  const yearMonth = format(new Date(), 'yyyy-MM');

  useEffect(() => {
    if (!organizationId || hidden) return;
    // 이 기관의 이번 달을 이미 완료로 확인했으면 추가 조회 없이 건너뛴다.
    try { if (localStorage.getItem(completeKey(organizationId, yearMonth)) === 'true') return; } catch { /* noop */ }

    let cancelled = false;
    (async () => {
      try {
        const [matchings, plans, records] = await Promise.all([
          getClassMatchings(organizationId, yearMonth),
          getActivityPlansByMonth(organizationId, yearMonth),
          getActivityRecordsByMonth(organizationId, yearMonth),
        ]);
        if (cancelled) return;
        setSignals({
          matching: matchings.some(m => m.group),
          plan: plans.length > 0,
          record: records.length > 0,
        });
      } catch (err) {
        logger.error('운영 가이드 신호 조회 실패', err);
      }
    })();
    return () => { cancelled = true; };
  }, [organizationId, hidden, yearMonth]);

  if (hidden || dismissed || !signals) return null;

  const steps = [
    { n: 1, title: '이용자 등록', desc: '서비스 이용자(당사자)를 등록합니다.', done: beneficiaryCount > 0, path: '/admin/beneficiaries' },
    { n: 2, title: '반편성', desc: '이용자를 반에 배정하고 담당 직원을 지정합니다.', done: signals.matching, path: '/admin/class-matching' },
    { n: 3, title: '활동계획', desc: '월별 활동계획을 입력하거나 일괄 업로드합니다.', done: signals.plan, path: '/admin/activity-plans' },
    { n: 4, title: '활동기록', desc: '실제 활동기록을 입력하거나 일괄 업로드합니다.', done: signals.record, path: '/admin/activity-records' },
    { n: 5, title: '기록지 출력', desc: '월별 활동계획 및 기록지를 검수하고 출력합니다.', done: false, path: '/admin/monthly-activity-report' },
  ];

  const coreDone = steps.slice(0, 4).every(s => s.done);
  if (coreDone) {
    if (organizationId) {
      try { localStorage.setItem(completeKey(organizationId, yearMonth), 'true'); } catch { /* noop */ }
    }
    return null;
  }

  // 다음에 해야 할 단계 = 아직 안 된 첫 단계
  const nextStep = steps.find(s => !s.done)?.n ?? 5;

  return (
    <div className="glass-card border-2 border-primary-200 dark:border-primary-800/40 p-6 mb-6 animate-fade-in">
      <div className="flex items-center justify-between mb-1">
        <h2 className="text-lg font-bold text-surface-900 dark:text-surface-100 flex items-center gap-2">
          <span className="w-8 h-8 rounded-lg bg-primary-100 dark:bg-primary-900/30 flex items-center justify-center">
            <ListChecks className="w-4 h-4 text-primary-600 dark:text-primary-400" />
          </span>
          운영 순서 가이드
        </h2>
        <button
          onClick={() => setDismissed(true)}
          className="text-surface-500 dark:text-surface-400 hover:text-surface-600 dark:hover:text-surface-300 transition-colors"
          aria-label="닫기"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
      <p className="text-xs text-surface-500 dark:text-surface-400 mb-4">
        기록지를 출력하려면 아래 순서로 준비하세요. <span className="text-surface-500 dark:text-surface-400">(이번 달 기준)</span>
      </p>

      <ol className="space-y-2">
        {steps.map(s => {
          const isNext = s.n === nextStep;
          return (
            <li
              key={s.n}
              className={`flex items-center gap-3 rounded-lg border p-3 transition-colors ${
                isNext
                  ? 'border-primary-300 dark:border-primary-700/60 bg-primary-50/60 dark:bg-primary-900/15'
                  : 'border-surface-200 dark:border-surface-700 bg-white/50 dark:bg-surface-800/30'
              }`}
            >
              {s.done
                ? <CheckCircle2 className="w-5 h-5 text-emerald-500 shrink-0" />
                : <Circle className={`w-5 h-5 shrink-0 ${isNext ? 'text-primary-500' : 'text-surface-500 dark:text-surface-600'}`} />}
              <div className="min-w-0 flex-1">
                <p className={`text-sm font-semibold ${s.done ? 'text-surface-500 dark:text-surface-400' : 'text-surface-900 dark:text-surface-100'}`}>
                  STEP {s.n}. {s.title}
                  {isNext && <span className="ml-2 text-[10px] font-bold text-primary-600 dark:text-primary-400 bg-primary-100 dark:bg-primary-900/40 px-1.5 py-0.5 rounded">다음 할 일</span>}
                </p>
                <p className="text-xs text-surface-500 dark:text-surface-400 mt-0.5">{s.desc}</p>
              </div>
              <button
                type="button"
                onClick={() => navigate(s.path)}
                className={`shrink-0 inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-sm font-medium transition-colors shadow-sm ${
                  isNext
                    ? 'bg-primary-600 hover:bg-primary-700 text-white'
                    : 'bg-white dark:bg-surface-800 border border-surface-200 dark:border-surface-700 text-surface-700 dark:text-surface-200 hover:bg-surface-50 dark:hover:bg-surface-700'
                }`}
              >
                바로가기 <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
