import { render, screen, act } from '@testing-library/react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import OfflineBanner, { RECONNECTED_NOTICE_MS } from '../../components/common/OfflineBanner';

const fire = (type: 'online' | 'offline') => act(() => { window.dispatchEvent(new Event(type)); });

describe('OfflineBanner (온·오프라인 안내)', () => {
    afterEach(() => { vi.useRealTimers(); });

    it('오프라인이면 경고 배너를, 다시 연결되면 재연결 배너를 잠시 보여 준 뒤 숨긴다', () => {
        vi.useFakeTimers();
        render(<OfflineBanner />);
        expect(screen.queryByRole('alert')).toBeNull();

        fire('offline');
        expect(screen.getByRole('alert')).toHaveTextContent('오프라인 상태입니다');

        fire('online');
        expect(screen.queryByRole('alert')).toBeNull();
        expect(screen.getByRole('status')).toHaveTextContent('다시 연결되었습니다');

        act(() => { vi.advanceTimersByTime(RECONNECTED_NOTICE_MS); });
        expect(screen.queryByRole('status')).toBeNull();
    });

    it('연결이 다시 끊겼다 이어지면 마지막 재연결부터 안내 시간을 다시 잰다', () => {
        vi.useFakeTimers();
        render(<OfflineBanner />);

        fire('offline');
        fire('online');
        act(() => { vi.advanceTimersByTime(RECONNECTED_NOTICE_MS - 500); });
        fire('offline');
        fire('online');
        // 첫 재연결의 타이머가 남아 있었다면 여기서 두 번째 안내가 일찍 사라졌다
        act(() => { vi.advanceTimersByTime(1000); });
        expect(screen.getByRole('status')).toHaveTextContent('다시 연결되었습니다');

        act(() => { vi.advanceTimersByTime(RECONNECTED_NOTICE_MS); });
        expect(screen.queryByRole('status')).toBeNull();
    });
});
