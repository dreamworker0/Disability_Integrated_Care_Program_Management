/**
 * sendAlimtalk — 발송 재시도 금지 회귀 가드
 *
 * 알림톡 발송 POST는 비멱등이라 재시도하면 사용자에게 중복 발송된다.
 * 2026-05 리팩터 커밋(ef4ea5f)이 retries: 3 을 유입시킨 전례가 있어,
 * 두 발송 함수가 fetchWithRetry 를 반드시 retries: 0 으로 부르는지 고정한다.
 * (.agent/rules/cloud-functions.md §7 주의사항 5)
 */
const mockFetchWithRetry = jest.fn();

jest.mock('../utils/fetchWithRetry', () => ({
    fetchWithRetry: (...args: unknown[]) => mockFetchWithRetry(...args),
}));

import { sendApprovalAlimtalk, sendReminderAlimtalk, sendRejectionAlimtalk } from '../utils/sendAlimtalk';

/** 원래 값이 없던 env 는 delete 로 복원 — `env.X = undefined` 는 문자열 "undefined"가 된다 */
function restoreEnv(key: string, original: string | undefined): void {
    if (original === undefined) delete process.env[key];
    else process.env[key] = original;
}

describe('sendAlimtalk 재시도 금지 (중복 발송 방지)', () => {
    let originalProxyUrl: string | undefined;
    let originalProxyToken: string | undefined;

    beforeEach(() => {
        jest.clearAllMocks();
        jest.spyOn(console, 'log').mockImplementation();
        jest.spyOn(console, 'error').mockImplementation();
        mockFetchWithRetry.mockResolvedValue({
            json: async () => ({ success: true }),
        });
        // 같은 jest 워커에서 다른 테스트 파일이 이어 돌므로, 기존 env 를 백업 후 복원한다
        originalProxyUrl = process.env.ALIMTALK_PROXY_URL;
        originalProxyToken = process.env.ALIMTALK_PROXY_TOKEN;
        process.env.ALIMTALK_PROXY_URL = 'https://proxy.test/send.php';
        process.env.ALIMTALK_PROXY_TOKEN = 'test-token';
    });

    afterEach(() => {
        jest.restoreAllMocks();
        restoreEnv('ALIMTALK_PROXY_URL', originalProxyUrl);
        restoreEnv('ALIMTALK_PROXY_TOKEN', originalProxyToken);
    });

    // 함수마다 인자 모양이 다르므로(반려는 신청일자·사유를 받는다) thunk 로 감싼다
    it.each([
        ['sendApprovalAlimtalk', () => sendApprovalAlimtalk('010-1234-5678', '홍길동', '테스트기관', 'INV123')],
        ['sendReminderAlimtalk', () => sendReminderAlimtalk('010-1234-5678', '홍길동', '테스트기관', 'INV123')],
        ['sendRejectionAlimtalk', () => sendRejectionAlimtalk('010-1234-5678', '홍길동', '테스트기관', '2026년 7월 29일', '사유')],
    ])('%s 은 retries: 0 으로 정확히 1회만 발송한다', async (_name, send) => {
        const result = await send();

        expect(result.success).toBe(true);
        expect(mockFetchWithRetry).toHaveBeenCalledTimes(1);
        const opts = mockFetchWithRetry.mock.calls[0][1] as { retries?: number; method?: string };
        expect(opts.method).toBe('POST');
        expect(opts.retries).toBe(0);
    });

    it('ALIMTALK_PROXY_TOKEN 끝의 개행·공백은 다듬어서 헤더에 싣는다', async () => {
        process.env.ALIMTALK_PROXY_TOKEN = '  test-token\n';

        await sendApprovalAlimtalk('010-1234-5678', '홍길동', '테스트기관', 'INV123');

        const opts = mockFetchWithRetry.mock.calls[0][1] as { headers: Record<string, string> };
        expect(opts.headers['X-API-Token']).toBe('test-token');
    });

    it('반려 안내는 UJ_8528 템플릿과 등록된 강조표기·본문 구조로 보낸다', async () => {
        await sendRejectionAlimtalk('010-1234-5678', '홍길동', '테스트기관', '2026년 7월 29일', '증빙서류 불일치\n상세 설명');

        const body = JSON.parse((mockFetchWithRetry.mock.calls[0][1] as { body: string }).body);
        const params = body.aligo_params as Record<string, string>;

        expect(params.tpl_code).toBe('UJ_8528');
        // 강조표기는 승인 템플릿과 달리 "장애인" 뒤에 공백이 있다 — 한 글자만 달라도 알리고가 거부한다
        expect(params.subject_1).toBe('장애인 통합돌봄기록관리');
        expect(params.emtitle_1).toBe('기관 신청 결과 안내');
        expect(params.message_1).toBe(
            '안녕하세요, 홍길동님.\n' +
            '장애인 통합돌봄기록관리 프로그램에 신청하신 기관 등록이 아래와 같은 사유로 반려되었습니다.\n' +
            '내용을 확인하신 후 정보를 수정하여 다시 신청해 주시기 바랍니다.\n' +
            '■ 신청 기관: 테스트기관\n' +
            '■ 신청 일자: 2026년 7월 29일\n' +
            '■ 반려 사유:\n' +
            '증빙서류 불일치\n상세 설명'
        );
        // CRLF 혼입 방지 (알리고는 LF 만 허용)
        expect(params.message_1).not.toContain('\r');
    });

    it('반려 사유가 아주 길어도 본문 상한을 넘기지 않게 자른다', async () => {
        await sendRejectionAlimtalk('01012345678', '홍길동', '테스트기관', '2026년 7월 29일', 'ㄱ'.repeat(2000));

        const body = JSON.parse((mockFetchWithRetry.mock.calls[0][1] as { body: string }).body);
        const message = (body.aligo_params as Record<string, string>).message_1;

        expect(message.length).toBeLessThanOrEqual(1000);
        expect(message.endsWith('…')).toBe(true);
    });

    it('프록시 예외 시 재던지지 않고 { success: false } 로 수렴한다 (호출측 폴백 유지)', async () => {
        mockFetchWithRetry.mockRejectedValue(new Error('timeout'));

        const result = await sendApprovalAlimtalk('01012345678', '홍길동', '테스트기관', 'INV123');

        expect(result.success).toBe(false);
        expect(mockFetchWithRetry).toHaveBeenCalledTimes(1);
    });
});
