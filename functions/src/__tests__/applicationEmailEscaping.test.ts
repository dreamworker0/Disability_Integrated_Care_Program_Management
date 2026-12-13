/**
 * 기관 신청 관련 메일 HTML 이스케이프·수신자 가드 회귀 테스트
 *
 * 2026-12-13 보안 점검: 신청서 값(기관명·신청자 이름·이메일)은 로그인 없이 누구나 넣는데,
 * 운영자에게 가는 "새 기관 신청" 메일과 신청자에게 가는 승인 메일 HTML 에 그대로 들어갔다.
 * 기관명에 <a href="가짜 로그인"> 을 넣으면 서비스 Gmail 이 보낸 정식 메일 안에 피싱 링크가 생겼다.
 * 승인 메일은 쉼표로 이은 여러 주소에도 그대로 나갔다(nodemailer 가 나눠 보낸다).
 */
const mockSendDiscordAlert = jest.fn();
const mockSendMail = jest.fn();

jest.mock('../utils/discord', () => ({
    sendDiscordAlert: (...args: unknown[]) => mockSendDiscordAlert(...args),
}));

jest.mock('nodemailer', () => ({
    createTransport: () => ({ sendMail: (...args: unknown[]) => mockSendMail(...args) }),
}));

// onDocumentWritten 이 핸들러를 그대로 돌려주게 해서 직접 호출한다.
jest.mock('firebase-functions/v2/firestore', () => ({
    onDocumentWritten: (_opts: unknown, handler: unknown) => handler,
}));

import { sendApprovalEmailHelper } from '../utils/sendApprovalEmail';
import { notifyNewApplication } from '../utils/notifyNewApplication';

const EVIL_ORG = '<a href="https://evil.example/login">긴급: 재로그인</a>';
const EVIL_NAME = '<img src=x onerror=alert(1)>';

function restoreEnv(key: string, original: string | undefined): void {
    if (original === undefined) delete process.env[key];
    else process.env[key] = original;
}

describe('신청 관련 메일 — HTML 이스케이프', () => {
    const saved: Record<string, string | undefined> = {};

    beforeEach(() => {
        jest.clearAllMocks();
        jest.spyOn(console, 'log').mockImplementation();
        jest.spyOn(console, 'error').mockImplementation();
        mockSendDiscordAlert.mockResolvedValue(undefined);
        mockSendMail.mockResolvedValue({ messageId: 'ok' });
        for (const k of ['GMAIL_USER', 'GMAIL_APP_PASSWORD', 'NEW_ORG_ALERT_EMAIL']) saved[k] = process.env[k];
        process.env.GMAIL_USER = 'sender@test.local';
        process.env.GMAIL_APP_PASSWORD = 'app-password';
        process.env.NEW_ORG_ALERT_EMAIL = 'ops@test.local';
    });

    afterEach(() => {
        for (const k of Object.keys(saved)) restoreEnv(k, saved[k]);
        jest.restoreAllMocks();
    });

    it('승인 메일 본문에 기관명·이름의 태그가 살아 있지 않다', async () => {
        await sendApprovalEmailHelper('admin@org.test', EVIL_ORG, 'CODE123', EVIL_NAME);

        const html: string = mockSendMail.mock.calls[0][0].html;
        expect(html).not.toContain('<a href="https://evil.example');
        expect(html).not.toContain('<img src=x');
        expect(html).toContain('&lt;a href=&quot;https://evil.example/login&quot;&gt;');
        expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;');
    });

    it.each([
        'a@x.com,b@y.com',
        'a@x.com; b@y.com',
        'a@x.com b@y.com',
        '"x" <a@x.com>',
    ])('승인 메일은 주소 하나가 아니면(%s) 보내지 않는다', async (to) => {
        const result = await sendApprovalEmailHelper(to, '테스트기관', 'CODE123');

        expect(result.success).toBe(false);
        expect(mockSendMail).not.toHaveBeenCalled();
    });

    it('운영자에게 가는 새 기관 신청 메일도 신청서 값을 이스케이프한다', async () => {
        const handler = notifyNewApplication as unknown as (e: unknown) => Promise<void>;
        await handler({
            params: { orgId: 'org-1' },
            data: {
                before: { data: () => undefined },
                after: {
                    data: () => ({
                        status: 'pending',
                        name: EVIL_ORG,
                        applicantName: EVIL_NAME,
                        applicantEmail: 'a@x.com',
                        applicantPhone: '010-0000-0000',
                    }),
                },
            },
        });

        expect(mockSendMail).toHaveBeenCalledTimes(1);
        const html: string = mockSendMail.mock.calls[0][0].html;
        expect(html).not.toContain('<a href="https://evil.example');
        expect(html).not.toContain('<img src=x');
        expect(html).toContain('&lt;a href=&quot;https://evil.example/login&quot;&gt;');

        // Discord(세 서비스 공용 외부 채널)에는 신청자 연락처·이메일·이름을 가려서 싣는다
        expect(mockSendDiscordAlert).toHaveBeenCalledTimes(1);
        const alert = JSON.stringify(mockSendDiscordAlert.mock.calls[0][0]);
        expect(alert).not.toContain('010-0000-0000');
        expect(alert).not.toContain('a@x.com');
        expect(alert).not.toContain(EVIL_NAME);
        expect(alert).toContain('010****00');
    });
});
