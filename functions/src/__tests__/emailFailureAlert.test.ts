/**
 * 메일 발송 실패 알림 회귀 가드
 *
 * 승인 메일 전송 실패 경로에는 알림이 하나도 없었다(2026-09-11 발견).
 * 실패하면 승인된 기관이 초대코드를 못 받는데 console.error 만 남아,
 * Cloud Logging 을 직접 열기 전까지 아무도 모르는 상태였다.
 * functions 쪽 Sentry 는 SENTRY_DSN_FUNCTIONS 미설정으로 프로덕션에서 no-op 이라
 * Discord 가 유일하게 살아 있는 채널이다 — 그 호출을 고정한다.
 */
const mockSendDiscordAlert = jest.fn();
const mockSendMail = jest.fn();

jest.mock('../utils/discord', () => ({
    sendDiscordAlert: (...args: unknown[]) => mockSendDiscordAlert(...args),
}));

jest.mock('nodemailer', () => ({
    createTransport: () => ({ sendMail: (...args: unknown[]) => mockSendMail(...args) }),
}));

import { sendApprovalEmailHelper } from '../utils/sendApprovalEmail';

/** 원래 값이 없던 env 는 delete 로 복원 — `env.X = undefined` 는 문자열 "undefined"가 된다 */
function restoreEnv(key: string, original: string | undefined): void {
    if (original === undefined) delete process.env[key];
    else process.env[key] = original;
}

describe('승인 메일 실패 시 Discord 알림', () => {
    let originalUser: string | undefined;
    let originalPass: string | undefined;

    beforeEach(() => {
        jest.clearAllMocks();
        jest.spyOn(console, 'log').mockImplementation();
        jest.spyOn(console, 'error').mockImplementation();
        mockSendDiscordAlert.mockResolvedValue(undefined);
        originalUser = process.env.GMAIL_USER;
        originalPass = process.env.GMAIL_APP_PASSWORD;
        process.env.GMAIL_USER = 'sender@test.local';
        process.env.GMAIL_APP_PASSWORD = 'app-password';
    });

    afterEach(() => {
        restoreEnv('GMAIL_USER', originalUser);
        restoreEnv('GMAIL_APP_PASSWORD', originalPass);
    });

    it('SMTP 전송이 실패하면 Discord 로 알린다', async () => {
        mockSendMail.mockRejectedValue(new Error('Invalid login: 535 authentication failed'));

        const result = await sendApprovalEmailHelper('admin@org.test', '테스트기관', 'CODE123');

        expect(result.success).toBe(false);
        expect(mockSendDiscordAlert).toHaveBeenCalledTimes(1);
        const alert = mockSendDiscordAlert.mock.calls[0][0];
        expect(alert.title).toContain('전송 실패');
        // 어느 기관의 어느 주소로 못 갔는지가 곧 대응 정보다
        expect(alert.description).toContain('테스트기관');
        expect(alert.description).toContain('Invalid login');
        // 주소는 외부 공용 채널이라 가려서 싣는다(utils/piiMask.ts) — 기관 이름으로 신청 관리 화면에서 찾는다.
        expect(alert.fields).toEqual(
            expect.arrayContaining([expect.objectContaining({ value: 'ad***@org.test' })]),
        );
        expect(JSON.stringify(alert)).not.toContain('admin@org.test');
    });

    it('GMAIL 환경변수가 없으면 전건 실패이므로 역시 알린다', async () => {
        delete process.env.GMAIL_APP_PASSWORD;

        const result = await sendApprovalEmailHelper('admin@org.test', '테스트기관', 'CODE123');

        expect(result.success).toBe(false);
        expect(mockSendMail).not.toHaveBeenCalled();
        expect(mockSendDiscordAlert).toHaveBeenCalledTimes(1);
        expect(mockSendDiscordAlert.mock.calls[0][0].description).toContain('환경변수 미설정');
    });

    it('발송에 성공하면 알리지 않는다', async () => {
        mockSendMail.mockResolvedValue({ messageId: 'ok' });

        const result = await sendApprovalEmailHelper('admin@org.test', '테스트기관', 'CODE123');

        expect(result.success).toBe(true);
        expect(mockSendDiscordAlert).not.toHaveBeenCalled();
    });

    it('Discord 알림 자체가 실패해도 예외를 밖으로 던지지 않는다', async () => {
        mockSendMail.mockRejectedValue(new Error('SMTP down'));
        mockSendDiscordAlert.mockRejectedValue(new Error('webhook 404'));

        await expect(
            sendApprovalEmailHelper('admin@org.test', '테스트기관', 'CODE123'),
        ).resolves.toEqual(expect.objectContaining({ success: false }));
    });
});
