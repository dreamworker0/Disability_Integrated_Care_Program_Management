import { describe, it, expect } from 'vitest';
import { parseMarkdown, parseInline, markdownToPlainText, isSafeHref } from '@/lib/miniMarkdown';

/**
 * 문의·건의 질문과 운영자 답변용 작은 마크다운 해석기(src/lib/miniMarkdown.ts).
 * 운영자 화면·알림함·푸시 미리보기(서버 복사본)가 모두 이 해석을 쓰므로 규칙을 여기서 고정한다.
 */
describe('parseInline', () => {
    it('굵게·기울임·코드·링크를 읽는다', () => {
        expect(parseInline('**굵게** *기울임* `코드` [안내](https://a.kr)')).toEqual([
            { type: 'strong', children: [{ type: 'text', text: '굵게' }] },
            { type: 'text', text: ' ' },
            { type: 'em', children: [{ type: 'text', text: '기울임' }] },
            { type: 'text', text: ' ' },
            { type: 'code', text: '코드' },
            { type: 'text', text: ' ' },
            { type: 'link', href: 'https://a.kr', children: [{ type: 'text', text: '안내' }] },
        ]);
    });

    it('맨 주소를 링크로 만들고 끝의 문장부호는 뺀다', () => {
        expect(parseInline('주소는 https://a.kr/x. 입니다')).toEqual([
            { type: 'text', text: '주소는 ' },
            { type: 'link', href: 'https://a.kr/x', children: [{ type: 'text', text: 'https://a.kr/x' }] },
            { type: 'text', text: '. 입니다' },
        ]);
    });

    it('mailto: 링크는 만든다', () => {
        expect(parseInline('[메일](mailto:help@example.com)')).toEqual([
            { type: 'link', href: 'mailto:help@example.com', children: [{ type: 'text', text: '메일' }] },
        ]);
    });

    it.each(['javascript:alert(1)', 'data:text/html,x', 'vbscript:x', '/상대경로'])('%s 주소는 링크로 만들지 않고 글자로 둔다', (href) => {
        const nodes = parseInline(`[누르기](${href})`);
        expect(nodes.some(n => n.type === 'link')).toBe(false);
        expect(nodes.map(n => (n.type === 'text' ? n.text : '')).join('')).toContain('[누르기]');
    });

    it('HTML 태그는 해석하지 않고 글자로 남긴다', () => {
        expect(parseInline('<script>alert(1)</script>')).toEqual([{ type: 'text', text: '<script>alert(1)</script>' }]);
    });

    it('짝이 없는 별표·공백 붙은 별표는 글자 그대로', () => {
        expect(parseInline('2 * 3 = 6, **미완')).toEqual([{ type: 'text', text: '2 * 3 = 6, **미완' }]);
    });

    it('굵게 안의 링크도 읽는다', () => {
        expect(parseInline('**https://a.kr 참고**')).toEqual([
            {
                type: 'strong',
                children: [
                    { type: 'link', href: 'https://a.kr', children: [{ type: 'text', text: 'https://a.kr' }] },
                    { type: 'text', text: ' 참고' },
                ],
            },
        ]);
    });

    it('코드 안의 기호는 서식으로 읽지 않는다', () => {
        expect(parseInline('`**그대로**`')).toEqual([{ type: 'code', text: '**그대로**' }]);
    });
});

describe('isSafeHref', () => {
    it('http·https·mailto만 허용한다', () => {
        expect(isSafeHref('https://a.kr')).toBe(true);
        expect(isSafeHref('HTTP://a.kr')).toBe(true);
        expect(isSafeHref('mailto:a@b.kr')).toBe(true);
        expect(isSafeHref('javascript:alert(1)')).toBe(false);
        expect(isSafeHref(' JavaScript:alert(1)')).toBe(false);
        expect(isSafeHref('data:text/html,x')).toBe(false);
    });
});

describe('parseMarkdown', () => {
    it('문단 안의 줄바꿈을 살린다 — 지금까지 질문·답변이 줄바꿈 그대로 보였다', () => {
        expect(parseMarkdown(['첫 줄', '둘째 줄', '', '새 문단'].join('\n'))).toEqual([
            { type: 'paragraph', lines: [[{ type: 'text', text: '첫 줄' }], [{ type: 'text', text: '둘째 줄' }]] },
            { type: 'paragraph', lines: [[{ type: 'text', text: '새 문단' }]] },
        ]);
    });

    it('제목·목록·번호 목록·인용·구분선을 읽는다', () => {
        const blocks = parseMarkdown(['# 안내', '- 하나', '* 둘', '', '3. 셋', '4) 넷', '> 인용', '---'].join('\n'));
        expect(blocks.map(b => b.type)).toEqual(['heading', 'list', 'list', 'quote', 'hr']);
        expect(blocks[1]).toMatchObject({ ordered: false, items: [[{ text: '하나' }], [{ text: '둘' }]] });
        expect(blocks[2]).toMatchObject({ ordered: true, start: 3 });
    });

    it('제목은 1~3단계만 — #### 는 문단', () => {
        expect(parseMarkdown('### 셋')[0]).toMatchObject({ type: 'heading', level: 3 });
        expect(parseMarkdown('#### 넷')[0].type).toBe('paragraph');
    });

    it('빈 줄 여러 개는 블록 사이 구분일 뿐이다', () => {
        expect(parseMarkdown('가\n\n\n\n나').map(b => b.type)).toEqual(['paragraph', 'paragraph']);
    });

    it('줄 앞 굵게(**)는 목록이 아니다', () => {
        expect(parseMarkdown('**중요** 내용')[0].type).toBe('paragraph');
    });

    it('글 안의 HTML 블록도 문단 글자로 남는다', () => {
        expect(parseMarkdown('<img src=x onerror="alert(1)">')).toEqual([
            { type: 'paragraph', lines: [[{ type: 'text', text: '<img src=x onerror="alert(1)">' }]] },
        ]);
    });

    it('윈도우 줄바꿈(CRLF)도 같은 결과', () => {
        expect(parseMarkdown('가\r\n나')).toEqual(parseMarkdown('가\n나'));
    });

    it('빈 글은 빈 목록', () => {
        expect(parseMarkdown('')).toEqual([]);
    });
});

describe('markdownToPlainText', () => {
    it('기호를 걷고 링크는 글자만, 목록은 •·번호로 남긴다', () => {
        expect(markdownToPlainText(['# 제목', '**굵게** [안내](https://a.kr)', '> 인용', '- 하나', '3. 셋째', '---'].join('\n')))
            .toBe(['제목', '굵게 안내', '인용', '• 하나', '3. 셋째'].join('\n'));
    });

    it('맨 주소는 주소 그대로 남는다', () => {
        expect(markdownToPlainText('https://a.kr 참고')).toBe('https://a.kr 참고');
    });

    it('기호 없이 쓴 글은 바뀌지 않는다', () => {
        expect(markdownToPlainText('안녕하세요.\n확인했습니다.')).toBe('안녕하세요.\n확인했습니다.');
    });
});
