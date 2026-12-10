import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import MarkdownText from '@/components/common/MarkdownText';

/** 문의·건의 질문과 답변 표시 — 서식은 살리고, 글 안의 HTML은 실행하지 않는다 */
describe('MarkdownText', () => {
    it('굵게·목록·번호 목록·링크를 그린다', () => {
        const { container } = render(
            <MarkdownText text={['**중요**', '- 하나', '- 둘', '', '3. 셋', '', '[안내](https://a.kr)'].join('\n')} />,
        );
        expect(container.querySelector('strong')?.textContent).toBe('중요');
        expect(container.querySelectorAll('ul li')).toHaveLength(2);
        expect(container.querySelector('ol')).toHaveAttribute('start', '3');
        const link = screen.getByRole('link', { name: '안내' });
        expect(link).toHaveAttribute('href', 'https://a.kr');
        expect(link).toHaveAttribute('target', '_blank');
        expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    });

    it('글 안의 HTML은 글자로만 보인다', () => {
        const { container } = render(<MarkdownText text={'<img src=x onerror="alert(1)"> <script>alert(1)</script>'} />);
        expect(container.querySelector('img')).toBeNull();
        expect(container.querySelector('script')).toBeNull();
        expect(container.textContent).toContain('<img src=x');
    });

    it('javascript: 링크는 링크가 아니라 글자로 보인다', () => {
        render(<MarkdownText text="[누르기](javascript:alert(1))" />);
        expect(screen.queryByRole('link')).toBeNull();
        expect(screen.getByText(/\[누르기\]\(javascript:alert\(1\)\)/)).toBeInTheDocument();
    });

    it('기호 없이 쓴 글은 줄바꿈을 그대로 살린다', () => {
        const { container } = render(<MarkdownText text={'첫 줄\n둘째 줄'} />);
        expect(container.querySelectorAll('br')).toHaveLength(1);
    });

    it('stopLinkPropagation이면 링크 클릭이 감싼 요소로 올라가지 않는다', () => {
        const onWrapper = vi.fn();
        render(
            <div role="button" tabIndex={0} onClick={onWrapper} onKeyDown={onWrapper}>
                <MarkdownText text="https://a.kr" stopLinkPropagation />
            </div>,
        );
        fireEvent.click(screen.getByRole('link'));
        expect(onWrapper).not.toHaveBeenCalled();
    });
});
