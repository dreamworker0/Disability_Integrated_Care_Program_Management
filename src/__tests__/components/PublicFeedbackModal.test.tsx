import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';

vi.mock('firebase/functions', () => ({ httpsCallable: vi.fn(() => vi.fn()) }));
vi.mock('../../lib/firebase', () => ({ firebaseFunctions: {} }));
vi.mock('../../lib/toast', () => ({ default: { success: vi.fn(), error: vi.fn() } }));
vi.mock('../../lib/logger', () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }));

import PublicFeedbackModal from '../../components/common/PublicFeedbackModal';
import { EMPLOYEE_SECTIONS } from '../../data/manual/employee';

describe('PublicFeedbackModal — 서버 한도를 입력 단계에서 알린다', () => {
  it('이름 100자·문의 2000자 한도를 입력칸에 걸고, 현재 글자 수를 문의 칸 설명으로 연결한다', () => {
    render(<PublicFeedbackModal isOpen onClose={() => {}} />);

    expect(screen.getByLabelText(/이름 \(또는 기관명\)/)).toHaveAttribute('maxLength', '100');
    const message = screen.getByLabelText(/문의 내용/);
    expect(message).toHaveAttribute('maxLength', '2000');
    expect(message).toHaveAccessibleDescription('0 / 2,000자');

    fireEvent.change(message, { target: { value: '안녕하세요' } });

    expect(message).toHaveAccessibleDescription('5 / 2,000자');
  });
});

describe('직원 매뉴얼', () => {
  it('구현되지 않은 즐겨찾기 기능을 안내하지 않는다', () => {
    expect(JSON.stringify(EMPLOYEE_SECTIONS)).not.toContain('즐겨찾기');
  });
});
