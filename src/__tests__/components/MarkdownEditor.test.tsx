import { describe, it, expect } from 'vitest';
import { useState } from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import MarkdownEditor from '@/components/common/MarkdownEditor';

/** 운영자 답변 칸 — 서식 단추 줄 + 쓰기/미리보기 탭 */
function Harness({ initial = '' }: { initial?: string }) {
    const [value, setValue] = useState(initial);
    return (
        <>
            <label htmlFor="ed">답변</label>
            <MarkdownEditor id="ed" value={value} onChange={setValue} describedBy="ed-help" />
            <p id="ed-help">도움말</p>
        </>
    );
}

const textarea = () => screen.getByLabelText('답변') as HTMLTextAreaElement;

describe('MarkdownEditor', () => {
    it('단추 줄은 이름 있는 toolbar 이고, 단추마다 이름과 단축키 안내가 있다', () => {
        render(<Harness />);
        const toolbar = screen.getByRole('toolbar', { name: '서식' });
        const bold = screen.getByRole('button', { name: '굵게 (Ctrl+B)' });
        expect(toolbar).toContainElement(bold);
        expect(bold).toHaveAttribute('title', '굵게 (Ctrl+B)');
        for (const name of ['기울임 (Ctrl+I)', '제목', '목록', '번호 목록', '인용', '코드', '링크 (Ctrl+K)']) {
            expect(screen.getByRole('button', { name })).toBeInTheDocument();
        }
        expect(textarea()).toHaveAttribute('aria-describedby', 'ed-help');
        expect(screen.getByRole('button', { name: '쓰기' })).toHaveAttribute('aria-pressed', 'true');
        expect(screen.getByRole('button', { name: '미리보기' })).toHaveAttribute('aria-pressed', 'false');
    });

    it('단추를 누를 때 mousedown 기본 동작을 막아 입력 칸 선택이 풀리지 않는다', () => {
        render(<Harness />);
        const notPrevented = fireEvent.mouseDown(screen.getByRole('button', { name: /굵게/ }));
        expect(notPrevented).toBe(false);
    });

    it('글자를 고르고 [굵게]를 누르면 감싸고, 그 글자를 계속 선택해 둔다', () => {
        render(<Harness initial="반영했습니다" />);
        const el = textarea();
        el.setSelectionRange(0, 2);
        fireEvent.click(screen.getByRole('button', { name: /굵게/ }));
        expect(el.value).toBe('**반영**했습니다');
        expect(el.value.slice(el.selectionStart, el.selectionEnd)).toBe('반영');
    });

    it('[목록]은 커서가 있는 줄 앞에 기호를 붙인다', () => {
        render(<Harness initial="첫째" />);
        textarea().setSelectionRange(0, 0);
        fireEvent.click(screen.getByRole('button', { name: '목록' }));
        expect(textarea().value).toBe('- 첫째');
    });

    it('Ctrl+B·Ctrl+I·Ctrl+K 단축키가 동작한다', () => {
        render(<Harness initial="가나" />);
        const el = textarea();
        el.setSelectionRange(0, 2);
        fireEvent.keyDown(el, { key: 'b', ctrlKey: true });
        expect(el.value).toBe('**가나**');

        fireEvent.keyDown(el, { key: 'b', ctrlKey: true });
        expect(el.value).toBe('가나');

        el.setSelectionRange(0, 2);
        fireEvent.keyDown(el, { key: 'i', ctrlKey: true });
        expect(el.value).toBe('*가나*');

        el.setSelectionRange(1, 3);
        fireEvent.keyDown(el, { key: 'k', metaKey: true });
        expect(el.value).toBe('*[가나](https://)*');
        expect(el.value.slice(el.selectionStart, el.selectionEnd)).toBe('https://');
    });

    it('Shift가 섞인 조합은 가로채지 않는다', () => {
        render(<Harness initial="가나" />);
        const el = textarea();
        el.setSelectionRange(0, 2);
        fireEvent.keyDown(el, { key: 'B', ctrlKey: true, shiftKey: true });
        expect(el.value).toBe('가나');
    });

    it('[미리보기]에서는 서식대로 보이고 단추 줄이 숨는다, [쓰기]로 돌아오면 글이 그대로다', () => {
        render(<Harness initial={'**중요**\n- 하나'} />);
        fireEvent.click(screen.getByRole('button', { name: '미리보기' }));
        expect(screen.getByRole('button', { name: '미리보기' })).toHaveAttribute('aria-pressed', 'true');
        expect(screen.getByText('중요').tagName).toBe('STRONG');
        expect(screen.queryByRole('toolbar')).toBeNull();
        expect(screen.queryByLabelText('답변')).toBeNull();

        fireEvent.click(screen.getByRole('button', { name: '쓰기' }));
        expect(textarea().value).toBe('**중요**\n- 하나');
    });

    it('빈 글을 미리 보면 안내가 뜬다', () => {
        render(<Harness />);
        fireEvent.click(screen.getByRole('button', { name: '미리보기' }));
        expect(screen.getByText('미리 볼 내용이 없어요.')).toBeInTheDocument();
    });
});
