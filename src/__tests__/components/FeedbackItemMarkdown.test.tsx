import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
import FeedbackItem from '@/components/superAdmin/FeedbackItem';
import type { Feedback } from '@/types';

/**
 * 운영자 문의·건의 관리 — 질문·답변은 서식대로, 접힌 요약은 기호를 걷은 글자로,
 * 답변 칸은 서식 단추가 달린 편집기다.
 */
const base: Feedback = {
    id: 'fb1',
    authorUid: 'u1',
    content: '',
    message: '**로그인**이 안 돼요\n- 크롬\n- 사파리',
    status: 'unread',
    aiDraft: '확인했습니다.',
};

function renderItem(fb: Feedback, expanded: boolean, onSendReply = vi.fn()) {
    render(
        <FeedbackItem
            fb={fb}
            expandedId={expanded ? fb.id : null}
            orgNames={{}}
            copiedMessage={null}
            sendingReply={null}
            replyError={null}
            regeneratingDraftId={null}
            onToggleExpand={vi.fn()}
            onToggleResolve={vi.fn()}
            onSetDeleteTarget={vi.fn()}
            onSetSelectedImage={vi.fn()}
            onCopyMessage={vi.fn()}
            onSendReply={onSendReply}
            onRegenerateDraft={vi.fn()}
        />,
    );
    return onSendReply;
}

describe('FeedbackItem 마크다운', () => {
    it('접힌 요약은 서식 기호 없이 글자만 보인다', () => {
        renderItem(base, false);
        const header = screen.getByRole('button', { name: '피드백 펼치기/접기' });
        expect(header.textContent).toContain('로그인이 안 돼요');
        expect(header.textContent).not.toContain('**');
        expect(header.querySelector('strong')).toBeNull();
    });

    it('펼치면 질문 본문이 서식대로 보이고, 답변 칸에 서식 단추와 도움말이 붙는다', () => {
        renderItem(base, true);
        expect(screen.getByText('로그인').tagName).toBe('STRONG');
        expect(screen.getAllByRole('listitem').map(li => li.textContent)).toEqual(['크롬', '사파리']);

        expect(screen.getByRole('toolbar', { name: '서식' })).toBeInTheDocument();
        const textarea = screen.getByLabelText('답변 내용') as HTMLTextAreaElement;
        expect(textarea.value).toBe('확인했습니다.');
        expect(textarea).toHaveAttribute('aria-describedby', 'reply-help-fb1');
    });

    it('서식 단추로 넣은 기호가 그대로 발송된다', () => {
        const onSendReply = renderItem(base, true);
        const textarea = screen.getByLabelText('답변 내용') as HTMLTextAreaElement;
        textarea.setSelectionRange(0, 2);
        fireEvent.click(screen.getByRole('button', { name: /굵게/ }));
        fireEvent.click(screen.getByRole('button', { name: /답변 발송/ }));
        expect(onSendReply).toHaveBeenCalledWith('fb1', '**확인**했습니다.');
    });

    it('발송된 답변도 서식대로 보인다', () => {
        renderItem({ ...base, status: 'resolved', reply: '## 안내\n[도움말](https://example.com)' }, true);
        const sent = screen.getByText('✅ 발송된 답변').closest('div')!.parentElement!;
        expect(within(sent).getByText('안내').className).toContain('font-bold');
        expect(within(sent).getByRole('link', { name: '도움말' })).toHaveAttribute('href', 'https://example.com');
        expect(screen.queryByRole('toolbar')).toBeNull();
    });
});
