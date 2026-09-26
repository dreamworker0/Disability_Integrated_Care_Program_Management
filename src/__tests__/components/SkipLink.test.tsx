import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect } from 'vitest';
import SkipLink, { MAIN_CONTENT_ID } from '../../components/common/SkipLink';

describe('SkipLink (본문 바로가기)', () => {
    it('클릭하면 URL 해시 없이 main 으로 포커스를 옮긴다', () => {
        render(
            <>
                <SkipLink />
                <nav><button type="button">메뉴</button></nav>
                <main id={MAIN_CONTENT_ID} tabIndex={-1}>본문</main>
            </>,
        );
        const link = screen.getByRole('link', { name: '본문 바로가기' });
        expect(link).toHaveAttribute('href', `#${MAIN_CONTENT_ID}`);
        const notPrevented = fireEvent.click(link);
        expect(notPrevented).toBe(false); // preventDefault — 해시가 붙지 않는다
        expect(screen.getByRole('main')).toHaveFocus();
    });
});
