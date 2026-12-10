import { render, screen, fireEvent, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import NotificationBell from '../../components/common/NotificationBell';

/**
 * 알림함 — 문의·건의 답변(feedback_reply)만 운영자가 쓴 마크다운 서식대로 그리고,
 * 다른 알림(서버가 만든 평문)은 예전처럼 글자 그대로 둔다.
 */

// user 는 렌더마다 같은 객체여야 한다 — NotificationBell 의 구독 effect 가 [user] 에 걸려 있다
const mockUser = { uid: 'u1' };
vi.mock('../../hooks/useAuth', () => ({
    useAuth: () => ({ user: mockUser }),
}));

vi.mock('../../lib/firestore', () => ({
    subscribeNotifications: vi.fn((_uid: string, cb: (n: unknown[]) => void) => {
        cb([]);
        return () => {};
    }),
    markNotificationsRead: vi.fn(() => Promise.resolve()),
    getNotifications: vi.fn(() =>
        Promise.resolve([
            {
                id: 'r1',
                title: '의견에 답변이 도착했습니다',
                message: '**반영했습니다**\n- 첫째\n- 둘째\n\n[사용 안내](https://example.com/guide)',
                type: 'feedback_reply',
                read: false,
            },
            { id: 'a1', title: '공지', message: '**별표** 그대로', type: 'admin_notice', read: true },
        ]),
    ),
    deleteNotification: vi.fn(() => Promise.resolve()),
}));

async function openItems() {
    render(<NotificationBell />);
    fireEvent.click(screen.getByRole('button', { name: /알림/ }));
    return screen.findAllByRole('listitem');
}

describe('NotificationBell 답변 서식', () => {
    it('답변 알림은 굵게·목록·링크로 그린다', async () => {
        const [reply] = await openItems();
        expect(within(reply).getByText('반영했습니다').tagName).toBe('STRONG');
        expect(within(reply).getAllByRole('listitem')).toHaveLength(2);
        const link = within(reply).getByRole('link', { name: '사용 안내' });
        expect(link).toHaveAttribute('href', 'https://example.com/guide');
        expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    });

    it('다른 알림은 서식으로 읽지 않는다', async () => {
        const items = await openItems();
        const notice = items.find(li => within(li).queryByText('공지'))!;
        expect(within(notice).getByText('**별표** 그대로')).toBeInTheDocument();
        expect(notice.querySelector('strong')).toBeNull();
    });

    it('답변 안의 링크 클릭은 알림 항목 바깥으로 전파되지 않는다', async () => {
        const [reply] = await openItems();
        const onDocClick = vi.fn();
        document.addEventListener('click', onDocClick);
        try {
            fireEvent.click(within(reply).getByRole('link', { name: '사용 안내' }));
            expect(onDocClick).not.toHaveBeenCalled();
        } finally {
            document.removeEventListener('click', onDocClick);
        }
        // 알림함은 열린 채로 남는다
        expect(screen.getByRole('button', { name: '알림' })).toHaveAttribute('aria-expanded', 'true');
    });
});
