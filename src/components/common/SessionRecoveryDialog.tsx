/**
 * 세션 복구 안내 — 권한 오류가 토큰 갱신 재시도 뒤에도 풀리지 않을 때 띄운다(App 에 한 번 마운트).
 *
 * 예전에는 이 상황에서 앱이 그 자리에서 자동 로그아웃했다. 이제 사용자가 작성 중인 내용을 확인한 뒤
 * 직접 고른다(AI_RULES Rule 2):
 * - [다시 시도]: 로그아웃 없이 감시를 다시 연다(일시적 네트워크·토큰 지연이면 이것으로 풀린다).
 * - [다시 로그인]: Firestore 오프라인 캐시를 비우고 로그아웃한다(예전 자동 복구와 같은 동작).
 *
 * Esc·바깥 클릭으로 닫히지 않는다 — 어느 쪽이든 골라야 감시가 다시 돈다.
 */
import { useId, useState } from 'react';
import ModalShell from './ModalShell';
import { useSessionRecoveryStore } from '../../store/useSessionRecoveryStore';
import { recoverSessionByRelogin } from '../../lib/sessionRecovery';

export default function SessionRecoveryDialog() {
    const needed = useSessionRecoveryStore(state => state.needed);
    const retry = useSessionRecoveryStore(state => state.retry);
    const [signingOut, setSigningOut] = useState(false);
    const titleId = useId();
    const descId = useId();

    const handleRelogin = async () => {
        setSigningOut(true);
        try {
            await recoverSessionByRelogin();
        } finally {
            setSigningOut(false);
        }
    };

    return (
        <ModalShell
            isOpen={needed}
            role="alertdialog"
            ariaLabelledBy={titleId}
            ariaDescribedBy={descId}
            closeOnEsc={false}
            maxWidthClass="max-w-md"
            zIndexClass="z-[120]"
        >
            <div className="p-6 space-y-3">
                <h2 id={titleId} className="text-lg font-bold text-surface-900 dark:text-surface-50">
                    연결 권한을 확인하지 못했습니다
                </h2>
                <p id={descId} className="text-sm leading-relaxed text-surface-700 dark:text-surface-300">
                    작성 중인 내용이 있으면 먼저 확인해 주세요. 잠시 뒤 [다시 시도]를 누르거나,
                    계속 같은 안내가 뜨면 [다시 로그인]을 눌러 주세요.
                </p>
            </div>
            <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 px-6 pb-6">
                <button
                    type="button"
                    onClick={handleRelogin}
                    disabled={signingOut}
                    className="btn-secondary min-h-12"
                >
                    {signingOut ? '로그아웃 중...' : '다시 로그인'}
                </button>
                <button
                    type="button"
                    onClick={retry}
                    disabled={signingOut}
                    className="btn-primary min-h-12"
                >
                    다시 시도
                </button>
            </div>
        </ModalShell>
    );
}
