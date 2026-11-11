import { render, screen, fireEvent, within, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import NotificationBell from '../../components/common/NotificationBell';
import MonthlyActivityClientList from '../../components/admin/MonthlyActivity/MonthlyActivityClientList';
import type { Beneficiary } from '../../types/beneficiary';

/**
 * 중첩 인터랙티브 요소 회귀 테스트.
 * 예전에는 <div role="button" aria-label="…"> 안에 버튼·링크가 들어 있었고, aria-label 이 본문을 덮어
 * 스크린리더가 알림 제목·이용자 검수 상태를 읽지 못했다.
 */

// user 는 렌더마다 같은 객체여야 한다 — NotificationBell 의 구독 effect 가 [user] 에 걸려 있다
const mockUser = { uid: 'u1' };
vi.mock('../../hooks/useAuth', () => ({
    useAuth: () => ({ user: mockUser }),
}));

const deleteNotification = vi.fn((_id: string) => Promise.resolve());
const markNotificationsRead = vi.fn((_ids: string[]) => Promise.resolve());
vi.mock('../../lib/firestore', () => ({
    subscribeNotifications: vi.fn((_uid: string, cb: (n: unknown[]) => void) => {
        cb([{ id: 'n1', title: '승인 완료', message: 'x', read: false }]);
        return () => {};
    }),
    markNotificationsRead: (ids: string[]) => markNotificationsRead(ids),
    getNotifications: vi.fn(() =>
        Promise.resolve([
            { id: 'n1', title: '승인 완료', message: '자세히 https://example.com/a 참고', type: 'approval', read: false },
            { id: 'n2', title: '공지', message: '점검 안내', type: 'admin_notice', read: true },
        ]),
    ),
    deleteNotification: (id: string) => deleteNotification(id),
}));

describe('NotificationBell', () => {
    it('알림이 role=button 으로 감싸이지 않고 제목·본문·링크·삭제 버튼이 각각 노출된다', async () => {
        render(<NotificationBell />);
        const bell = screen.getByRole('button', { name: /알림/ });
        expect(bell).toHaveAttribute('aria-expanded', 'false');
        fireEvent.click(bell);
        expect(bell).toHaveAttribute('aria-expanded', 'true');
        // 열 때 읽지 않은 알림을 건별 쓰기가 아니라 한 번의 일괄 읽음 처리로 넘긴다
        expect(markNotificationsRead).toHaveBeenCalledTimes(1);
        expect(markNotificationsRead).toHaveBeenCalledWith(['n1']);

        const items = await screen.findAllByRole('listitem');
        expect(items).toHaveLength(2);
        // 덮어쓰던 aria-label 이 없어져 제목·본문이 접근 가능한 텍스트로 남는다
        expect(screen.queryByRole('button', { name: /읽은 알림|알림 읽음 처리/ })).not.toBeInTheDocument();
        expect(within(items[0]).getByText('승인 완료')).toBeInTheDocument();
        expect(within(items[0]).getByRole('link', { name: 'https://example.com/a' })).toBeInTheDocument();

        // 삭제 버튼은 다른 버튼 안에 있지 않다
        const del = within(items[0]).getByRole('button', { name: '알림 삭제: 승인 완료' });
        expect(del.parentElement?.closest('button, [role="button"]')).toBeNull();
        fireEvent.click(del);
        await waitFor(() => expect(deleteNotification).toHaveBeenCalledWith('n1'));
    });
});

describe('MonthlyActivityClientList 모바일 카드', () => {
    const clients = [{ id: 'b1', name: '김이용', isActive: true }] as unknown as Beneficiary[];
    const discrepancies = {
        b1: {
            match: 3, mismatch: 1, missingRecord: 0, missingVoucher: 0, missingPlan: 0,
            firstMismatchDate: '2026-10-02',
            issueDates: ['2026-10-02'], mismatchDates: ['2026-10-02'],
            missingRecordDates: [], missingVoucherDates: [], missingPlanDates: [],
        },
    };

    it('카드가 role=button 이 아니고, 출력 버튼과 검수 배지가 서로 중첩되지 않는다', () => {
        const onSelectClient = vi.fn();
        const onEditRecord = vi.fn();
        render(
            <MonthlyActivityClientList
                activeClients={clients}
                discrepancies={discrepancies}
                onSelectClient={onSelectClient}
                onEditRecord={onEditRecord}
            />,
        );
        expect(screen.queryByRole('button', { name: '김이용 출력 화면 열기' })).not.toBeInTheDocument();

        const printBtn = screen.getByRole('button', { name: '김이용 출력 화면' });
        expect(printBtn.parentElement?.closest('button, [role="button"]')).toBeNull();
        fireEvent.click(printBtn);
        expect(onSelectClient).toHaveBeenCalledWith('b1');

        // 모바일 카드 안의 검수 배지(첫 번째 '시간다름')는 출력 화면을 열지 않고 해당 날짜 편집을 연다
        onSelectClient.mockClear();
        const chip = screen.getAllByRole('button', { name: /시간다름/ })[0];
        expect(chip.parentElement?.closest('button, [role="button"]')).toBeNull();
        fireEvent.click(chip);
        expect(onEditRecord).toHaveBeenCalledWith('b1', '2026-10-02');
        expect(onSelectClient).not.toHaveBeenCalled();
    });
});
