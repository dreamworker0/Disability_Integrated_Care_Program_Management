import { describe, it, expect } from 'vitest';

/**
 * Sentry 데이터 수집 범위 회귀 테스트.
 *
 * @sentry/react 11 은 dataCollection 을 비워 두면 사용자 정보(IP)·쿠키·HTTP 요청/응답 본문 등을 기본으로
 * 수집한다. 이용자 개인정보를 다루는 앱이라 v10 범위를 명시해 두었다 — 누가 옵션을 "정리"하다 지우면
 * 개인정보가 Sentry 로 새기 시작하므로 여기서 고정한다. (functions 쪽: functions/src/__tests__/sentryDataCollection.test.ts)
 */
import { SENTRY_DATA_COLLECTION } from '../../lib/sentry';

describe('SENTRY_DATA_COLLECTION — v10 수준의 수집 범위 유지', () => {
  it('HTTP 요청·응답 본문을 수집하지 않는다', () => {
    expect(SENTRY_DATA_COLLECTION.httpBodies).toEqual([]);
  });

  it('사용자 정보(IP)·쿠키를 자동 수집하지 않는다 (사용자 식별은 setSentryUser 가 직접 넣는다)', () => {
    expect(SENTRY_DATA_COLLECTION.userInfo).toBe(false);
    expect(SENTRY_DATA_COLLECTION.cookies).toBe(false);
  });

  it('헤더·쿼리 파라미터에서 IP·사용자 식별 키를 제외한다', () => {
    const deny = { deny: expect.arrayContaining(['forwarded', '-ip', '-user']) };
    expect(SENTRY_DATA_COLLECTION.httpHeaders).toEqual({ request: deny, response: deny });
    expect(SENTRY_DATA_COLLECTION.urlQueryParams).toEqual(deny);
  });
});
