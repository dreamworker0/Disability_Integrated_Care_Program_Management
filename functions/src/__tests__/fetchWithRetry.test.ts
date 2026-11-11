/**
 * fetchWithRetry — 외부 API 호출(알림톡, OCR, holidayProxy 등) 의 신뢰성 단위 테스트.
 * 알림톡 PHP 프록시 같은 SPOF 가 일시 실패해도 재시도가 정상 동작하는지 보장한다.
 */
import { fetchWithRetry, redactUrlForLog } from '../utils/fetchWithRetry';

describe('fetchWithRetry', () => {
  const originalFetch = global.fetch;

  afterEach(() => {
    global.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  it('첫 시도에 200 OK 면 즉시 반환', async () => {
    const ok = new Response('ok', { status: 200 });
    global.fetch = jest.fn().mockResolvedValue(ok);

    const res = await fetchWithRetry('https://x.test', { retries: 3, baseDelayMs: 1 });
    expect(res.status).toBe(200);
    expect(global.fetch).toHaveBeenCalledTimes(1);
  });

  it('5xx 응답은 retry 후 마지막 시도에서 실패 throw', async () => {
    global.fetch = jest.fn().mockResolvedValue(
      new Response('boom', { status: 503, statusText: 'Service Unavailable' }),
    );

    await expect(
      fetchWithRetry('https://x.test', { retries: 2, baseDelayMs: 1 }),
    ).rejects.toThrow(/HTTP Error: 503/);
    expect(global.fetch).toHaveBeenCalledTimes(3); // 첫 시도 + retries 2
  });

  it('429 도 retry 대상', async () => {
    let calls = 0;
    global.fetch = jest.fn().mockImplementation(() => {
      calls++;
      if (calls < 3) return Promise.resolve(new Response('rate', { status: 429 }));
      return Promise.resolve(new Response('ok', { status: 200 }));
    });

    const res = await fetchWithRetry('https://x.test', { retries: 3, baseDelayMs: 1 });
    expect(res.status).toBe(200);
    expect(calls).toBe(3);
  });

  it('4xx 클라이언트 에러는 retry 하지 않음', async () => {
    global.fetch = jest.fn().mockResolvedValue(
      new Response('bad', { status: 400 }),
    );
    const res = await fetchWithRetry('https://x.test', { retries: 3, baseDelayMs: 1 });
    expect(res.status).toBe(400);
    expect(global.fetch).toHaveBeenCalledTimes(1);
  });

  it('타임아웃 시 AbortError 메시지로 변환되어 throw', async () => {
    global.fetch = jest.fn().mockImplementation((_url, opts) => {
      return new Promise((_resolve, reject) => {
        const signal = (opts as RequestInit).signal as AbortSignal | undefined;
        signal?.addEventListener('abort', () => {
          const err: Error & { name: string } = new Error('aborted') as Error & { name: string };
          err.name = 'AbortError';
          reject(err);
        });
      });
    });

    await expect(
      fetchWithRetry('https://x.test', { retries: 1, baseDelayMs: 1, timeoutMs: 10 }),
    ).rejects.toThrow(/timeout/);
  });
});

describe('redactUrlForLog — 재시도 경고 로그의 시크릿 마스킹', () => {
  const originalFetch = global.fetch;
  afterEach(() => {
    global.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  it('serviceKey 등 비밀 쿼리 값만 *** 로 가리고 나머지는 남긴다', () => {
    expect(
      redactUrlForLog('https://apis.data.go.kr/x?serviceKey=SECRET%2Babc&solYear=2026&numOfRows=100'),
    ).toBe('https://apis.data.go.kr/x?serviceKey=***&solYear=2026&numOfRows=100');
    expect(redactUrlForLog('https://h.test/p?api_key=k&token=t&q=1#frag')).toBe('https://h.test/p?api_key=***&token=***&q=1');
  });

  it('쿼리가 없으면 그대로', () => {
    expect(redactUrlForLog('https://proxy.test/send.php')).toBe('https://proxy.test/send.php');
  });

  it('재시도 경고에 키 원문이 찍히지 않는다', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation();
    global.fetch = jest.fn()
      .mockResolvedValueOnce(new Response('boom', { status: 503 }))
      .mockResolvedValueOnce(new Response('ok', { status: 200 }));

    await fetchWithRetry('https://apis.data.go.kr/x?serviceKey=TOPSECRET&solYear=2026', { retries: 1, baseDelayMs: 1 });

    const logged = warn.mock.calls.map((c) => String(c[0])).join('\n');
    expect(logged).toContain('serviceKey=***');
    expect(logged).not.toContain('TOPSECRET');
  });
});
