/**
 * miniMarkdown — 문의·건의 질문과 운영자 답변을 서식대로 보여 주는 작은 마크다운 해석기
 * (프론트엔드 + Cloud Functions 공용 정본)
 *
 * ⛔ functions/src/utils/miniMarkdown.ts 를 직접 고치지 말 것. 그 파일은 functions 빌드 전(prebuild)에
 * 이 파일에서 그대로 복사되는 생성물이다(faqData.ts 와 같은 방식). 둘이 달라지면
 * src/__tests__/lib/miniMarkdownFunctionsCopy.test.ts 가 실패한다.
 *
 * 운영자 화면·알림함(프론트)과 푸시 미리보기(서버)가 **같은 해석**을 쓰도록 여기 하나만 둔다.
 * 화면마다 따로 해석하면 앱에서는 목록인데 푸시에서는 별표가 보이는 식으로 어긋난다.
 *
 * 외부 라이브러리(react-markdown 등)를 쓰지 않는 이유:
 *  - 번들 예산이 빠듯하고, 서버 쪽에도 같은 것을 따로 들여야 한다.
 *  - 필요한 문법은 몇 가지뿐이다.
 *
 * 지원: 문단·줄바꿈 / # 제목(1~3) / -·*·+ 목록 / 1. 번호 목록 / > 인용 / --- 구분선 /
 *       **굵게** / *기울임* / `코드` / [글자](주소) / 맨 주소 자동 링크
 * 표·이미지·HTML·각주는 넣지 않는다.
 *
 * **HTML은 해석하지 않는다.** 결과는 문자열이 아니라 구조(AST)이고, 그리는 쪽(MarkdownText)이
 * 글자를 텍스트 노드로만 넣는다. 사용자가 쓴 질문을 그대로 그려도 스크립트가 끼어들 수 없다.
 * 링크는 http·https·mailto만 링크로 만든다.
 *
 * 이 파일은 다른 모듈을 import 하지 않는다 — functions 트리로 복사돼도 그대로 컴파일되어야 한다.
 */

export type MdInline =
    | { type: 'text'; text: string }
    | { type: 'strong'; children: MdInline[] }
    | { type: 'em'; children: MdInline[] }
    | { type: 'code'; text: string }
    | { type: 'link'; href: string; children: MdInline[] };

export type MdBlock =
    | { type: 'paragraph'; lines: MdInline[][] }
    | { type: 'heading'; level: 1 | 2 | 3; children: MdInline[] }
    | { type: 'list'; ordered: boolean; start: number; items: MdInline[][] }
    | { type: 'quote'; lines: MdInline[][] }
    | { type: 'hr' };

const HEADING_RE = /^(#{1,3})\s+(.*)$/;
const BULLET_RE = /^\s*[-*+]\s+(.*)$/;
const ORDERED_RE = /^\s*(\d{1,3})[.)]\s+(.*)$/;
const QUOTE_RE = /^\s*>\s?(.*)$/;
const HR_RE = /^\s*([-*_])(\s*\1){2,}\s*$/;

/** 링크로 만들어도 되는 주소인가 — javascript:·data: 같은 것은 글자로 남긴다 */
export function isSafeHref(href: string): boolean {
    return /^(https?:\/\/|mailto:)/i.test(href.trim());
}

// ── 인라인 ──

interface InlineMatch {
    index: number;
    length: number;
    node: MdInline;
}

/** 맨 주소 — 끝에 붙은 문장부호(.,)!?)는 주소에서 뺀다 */
const URL_RE = /https?:\/\/[^\s<>"'`]+[^\s<>"'`.,;:!?)\]]/;

function findFirst(text: string): InlineMatch | null {
    const candidates: InlineMatch[] = [];

    const code = /`([^`\n]+)`/.exec(text);
    if (code) candidates.push({ index: code.index, length: code[0].length, node: { type: 'code', text: code[1] } });

    const link = /\[([^\]\n]+)\]\(([^)\s]+)\)/.exec(text);
    if (link) {
        candidates.push(isSafeHref(link[2])
            ? { index: link.index, length: link[0].length, node: { type: 'link', href: link[2], children: parseInline(link[1]) } }
            // 안전하지 않은 주소는 글자 그대로 둔다(대괄호까지) — 무엇을 적었는지는 보이게
            : { index: link.index, length: link[0].length, node: { type: 'text', text: link[0] } });
    }

    const strong = /\*\*(?=\S)([^\n]*?\S)\*\*/.exec(text);
    if (strong) candidates.push({ index: strong.index, length: strong[0].length, node: { type: 'strong', children: parseInline(strong[1]) } });

    // 기울임은 별표 하나 — 굵게(**)의 별표와 헷갈리지 않게 앞뒤가 별표가 아닌 경우만,
    // 그리고 '2 * 3'처럼 공백이 붙은 별표는 기울임이 아니다.
    const em = /(^|[^*])\*(?=[^\s*])([^*\n]*?[^\s*])\*(?!\*)/.exec(text);
    if (em) {
        const lead = em[1].length;
        candidates.push({ index: em.index + lead, length: em[0].length - lead, node: { type: 'em', children: parseInline(em[2]) } });
    }

    const url = URL_RE.exec(text);
    if (url) candidates.push({ index: url.index, length: url[0].length, node: { type: 'link', href: url[0], children: [{ type: 'text', text: url[0] }] } });

    if (candidates.length === 0) return null;
    // 가장 앞에서 시작하는 것. 같은 자리면 위에 적은 순서(코드 → 링크 → 굵게 → 기울임 → 주소)가 이긴다.
    return candidates.reduce((best, c) => (c.index < best.index ? c : best));
}

export function parseInline(text: string): MdInline[] {
    const out: MdInline[] = [];
    let rest = text;
    while (rest) {
        const m = findFirst(rest);
        if (!m) {
            out.push({ type: 'text', text: rest });
            break;
        }
        if (m.index > 0) out.push({ type: 'text', text: rest.slice(0, m.index) });
        out.push(m.node);
        rest = rest.slice(m.index + m.length);
    }
    return out;
}

// ── 블록 ──

export function parseMarkdown(source: string): MdBlock[] {
    const lines = (source ?? '').replace(/\r\n?/g, '\n').split('\n');
    const blocks: MdBlock[] = [];
    let i = 0;

    while (i < lines.length) {
        const line = lines[i];
        if (!line.trim()) { i++; continue; }

        if (HR_RE.test(line)) { blocks.push({ type: 'hr' }); i++; continue; }

        const h = HEADING_RE.exec(line);
        if (h) {
            blocks.push({ type: 'heading', level: h[1].length as 1 | 2 | 3, children: parseInline(h[2].trim()) });
            i++;
            continue;
        }

        if (QUOTE_RE.test(line)) {
            const quoted: MdInline[][] = [];
            while (i < lines.length && QUOTE_RE.test(lines[i])) {
                quoted.push(parseInline(QUOTE_RE.exec(lines[i])![1]));
                i++;
            }
            blocks.push({ type: 'quote', lines: quoted });
            continue;
        }

        const bullet = BULLET_RE.exec(line);
        const ordered = ORDERED_RE.exec(line);
        if (bullet || ordered) {
            const isOrdered = !bullet;
            const re = isOrdered ? ORDERED_RE : BULLET_RE;
            const items: MdInline[][] = [];
            const start = isOrdered ? Number(ordered![1]) : 1;
            while (i < lines.length && re.test(lines[i]) && !HR_RE.test(lines[i])) {
                const m = re.exec(lines[i])!;
                items.push(parseInline((isOrdered ? m[2] : m[1]).trim()));
                i++;
            }
            blocks.push({ type: 'list', ordered: isOrdered, start, items });
            continue;
        }

        // 문단 — 빈 줄이나 다른 블록이 나올 때까지. 한 줄 바꿈도 줄바꿈으로 살린다
        // (지금까지 질문·답변이 줄바꿈 그대로 보였으므로, 마크다운 표준처럼 붙여 쓰면 기존 글이 뭉개진다).
        const para: MdInline[][] = [];
        while (i < lines.length && lines[i].trim()
            && !HR_RE.test(lines[i]) && !HEADING_RE.test(lines[i]) && !QUOTE_RE.test(lines[i])
            && !BULLET_RE.test(lines[i]) && !ORDERED_RE.test(lines[i])) {
            para.push(parseInline(lines[i]));
            i++;
        }
        blocks.push({ type: 'paragraph', lines: para });
    }
    return blocks;
}

// ── 글자만 (푸시 미리보기·목록 요약) ──

function inlineText(nodes: MdInline[]): string {
    return nodes.map(n => {
        switch (n.type) {
            case 'text': return n.text;
            case 'code': return n.text;
            case 'link': return inlineText(n.children);
            default: return inlineText(n.children);
        }
    }).join('');
}

/**
 * 기호를 걷어낸 글자 — 서식을 못 그리는 자리(푸시 미리보기, 접힌 목록 요약)에 쓴다.
 * 줄 구분은 유지한다(목록은 '• ', 번호 목록은 '1. '). 링크는 글자만 남긴다.
 */
export function markdownToPlainText(source: string): string {
    return parseMarkdown(source).map(b => {
        switch (b.type) {
            case 'paragraph': return b.lines.map(inlineText).join('\n');
            case 'heading': return inlineText(b.children);
            case 'quote': return b.lines.map(inlineText).join('\n');
            case 'list': return b.items.map((it, k) => `${b.ordered ? `${b.start + k}.` : '•'} ${inlineText(it)}`).join('\n');
            case 'hr': return '';
        }
    }).filter(Boolean).join('\n');
}
