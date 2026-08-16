/**
 * Firestore/Functions 의 권한 거부를 판별하는 공용 헬퍼.
 *
 * 권한 오류를 "저장에 실패했습니다" 같은 일반 문구로 뭉개면 원인이 가려져
 * 사용자도 지원팀도 네트워크 문제와 구분하지 못한다. 호출 측은 이 헬퍼로
 * 분기해 실행 가능한 안내를 띄운다.
 *
 * 주의: 권한 오류에서 강제 로그아웃·리다이렉트를 하지 않는다(AI_RULES.md Rule 2).
 * 토큰 갱신 재시도가 필요한 경로는 `refreshTokenSilently` 를 함께 쓴다.
 */
export function isPermissionDenied(err: unknown): boolean {
  const e = err as { code?: string; message?: string } | null | undefined;
  if (!e) return false;
  return e.code === 'permission-denied'
    || e.code === 'functions/permission-denied'
    || !!e.message?.includes('Missing or insufficient permissions');
}
