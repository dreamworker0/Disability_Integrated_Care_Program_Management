import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * 결제 화면은 토스 SDK 를 진입 시에만 불러온다(index.html 전역 로드 제거).
 * 로드에 실패하면 '준비 중...' 으로 멈추지 않고 안내와 다시 시도 버튼을 보여야 한다.
 */

// CLIENT_KEY 는 PaymentPage 의 모듈 상수라 import 전에 심어야 한다
vi.hoisted(() => {
    (import.meta.env as Record<string, string>).VITE_TOSS_CLIENT_KEY = 'test_ck_dummy';
});

const mockUser = { uid: 'u1', email: 'a@b.c' };
const mockUserData = { id: 'u1', name: '관리자', organizationId: 'org1', role: 'admin' };
vi.mock('../../hooks/useAuth', () => ({
    useAuth: () => ({ user: mockUser, userData: mockUserData }),
}));
vi.mock('../../hooks/firestore/useBeneficiaries', () => ({
    useBeneficiaries: () => ({ beneficiaries: [{ id: 'b1' }, { id: 'b2' }], loading: false }),
}));
vi.mock('react-router-dom', () => ({ useNavigate: () => vi.fn() }));
vi.mock('firebase/functions', () => ({ httpsCallable: vi.fn() }));
vi.mock('../../lib/firebase', () => ({ firebaseFunctions: {} }));
vi.mock('../../hooks/useToast', () => ({ useToast: () => ({ showToast: vi.fn() }) }));
vi.mock('../../lib/logger', () => ({ logger: { error: vi.fn() } }));

const mockLoad = vi.fn();
vi.mock('../../lib/tossPaymentsSdk', () => ({
    loadTossPaymentsSdk: () => mockLoad(),
}));

import PaymentPage from '../../components/payment/PaymentPage';

const renderPage = () => render(<PaymentPage />);

describe('PaymentPage — 토스 SDK 지연 로드', () => {
    beforeEach(() => {
        mockLoad.mockReset();
    });

    it('SDK 가 로드되면 결제 버튼이 활성화된다', async () => {
        const payment = vi.fn(() => ({ requestPayment: vi.fn() }));
        mockLoad.mockResolvedValue(vi.fn(() => ({ payment })));

        renderPage();

        const btn = await screen.findByRole('button', { name: '10,000원 결제하기' });
        expect(btn).toBeEnabled();
        expect(payment).toHaveBeenCalledWith({ customerKey: 'u1' });
        expect(mockLoad).toHaveBeenCalledTimes(1);
        expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    });

    it('로드에 실패하면 안내를 띄우고, 다시 시도로 재로드한다', async () => {
        mockLoad.mockRejectedValueOnce(new Error('network'));
        const payment = vi.fn(() => ({ requestPayment: vi.fn() }));
        mockLoad.mockResolvedValueOnce(vi.fn(() => ({ payment })));

        renderPage();

        const alert = await screen.findByRole('alert');
        expect(alert).toHaveTextContent('결제 모듈을 불러오지 못했습니다');
        expect(screen.getByRole('button', { name: '결제 모듈을 불러오지 못했습니다' })).toBeDisabled();

        fireEvent.click(screen.getByRole('button', { name: '결제 모듈 다시 불러오기' }));

        await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
        expect(await screen.findByRole('button', { name: '10,000원 결제하기' })).toBeEnabled();
        expect(mockLoad).toHaveBeenCalledTimes(2);
    });
});
