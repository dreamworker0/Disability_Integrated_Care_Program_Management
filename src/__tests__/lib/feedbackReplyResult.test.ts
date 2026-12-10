import { describe, it, expect } from 'vitest';
import { feedbackReplyResultToast } from '@/lib/feedbackReplyResult';

/**
 * 답변 발송 결과 토스트. 비로그인 문의의 답변 메일이 실패해도 답변은 저장되므로(서버가 되돌리지 않음),
 * "성공"만 띄우면 운영자가 문의자에게 직접 연락해야 한다는 것을 모른다 — 결과를 나눠 알리는지 고정한다.
 */
describe('feedbackReplyResultToast', () => {
    it('로그인 사용자(app)는 예전처럼 성공', () => {
        expect(feedbackReplyResultToast({ success: true, channel: 'app' }))
            .toEqual({ message: '답변이 성공적으로 발송되었습니다.', type: 'success' });
    });

    it('메일 발송 성공은 받은 주소와 함께 성공', () => {
        expect(feedbackReplyResultToast({ success: true, channel: 'email', emailSent: true }, 'a@example.com'))
            .toEqual({ message: '답변을 문의자 이메일(a@example.com)로 보냈습니다.', type: 'success' });
    });

    it('메일 발송 실패는 오래 보이는 경고로, 직접 연락을 안내한다', () => {
        const t = feedbackReplyResultToast({ success: true, channel: 'email', emailSent: false }, 'a@example.com');
        expect(t.type).toBe('warning');
        expect(t.message).toContain('a@example.com');
        expect(t.message).toContain('직접 연락');
        expect(t.duration).toBeGreaterThanOrEqual(10000);
    });

    it('받을 사람이 없으면(none) 경고', () => {
        const t = feedbackReplyResultToast({ success: true, channel: 'none' });
        expect(t.type).toBe('warning');
        expect(t.message).toContain('전달되지 않았습니다');
    });

    it.each([{ success: true }, null, undefined, 'x', { channel: 'fax' }])(
        '모양이 다른 응답(%o — 예: 배포 전 옛 함수)은 성공으로 둔다',
        (data) => {
            expect(feedbackReplyResultToast(data).type).toBe('success');
        },
    );
});
