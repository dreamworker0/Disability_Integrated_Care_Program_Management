/**
 * 정리 스크립트의 실행 게이트 — `--execute` 오타로 운영 데이터를 지우지 않게 한다.
 *
 * 순수 판정으로 분리한 이유는 adminApp.ts 의 `projectMismatchReason` 과 같다: 운영 삭제를
 * 막는 조건은 실제로 삭제해 보지 않고도 검증할 수 있어야 한다.
 *
 * 게이트를 프로젝트 ID 타이핑으로 잡은 것은 이 저장소가 이미 쓰는 방식이다
 * (deploy.yml 의 수동 배포도 프로젝트 ID 를 직접 입력하게 한다). `--yes` 같은 값은
 * 셸 히스토리에서 그대로 재실행되기 쉬워 오타 방지 효과가 없다.
 */
export interface ExecutionGateInput {
    /** --execute 플래그가 있는가 */
    execute: boolean;
    /** --confirm=<값> 으로 들어온 값 */
    confirm?: string;
    /** 실제로 쓰기가 향하는 프로젝트 */
    targetProjectId: string;
}

/** 거부해야 하면 사유 문자열, 진행해도 되면 null. */
export function executionRefusalReason(input: ExecutionGateInput): string | null {
    // 드라이런은 아무것도 쓰지 않으므로 확인값이 필요 없다.
    if (!input.execute) return null;

    if (!input.confirm) {
        return `--execute 에는 --confirm=${input.targetProjectId} 가 필요합니다. 대상 프로젝트 ID 를 직접 입력하세요.`;
    }
    if (input.confirm !== input.targetProjectId) {
        return `확인값이 대상 프로젝트와 다릅니다 (입력=${input.confirm}, 대상=${input.targetProjectId}).`;
    }
    return null;
}
