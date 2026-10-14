/**
 * 조직 격리 필드 정책 — 어떤 컬렉션이 어떤 필드(`orgId` / `organizationId`)로 기관을 격리하는가.
 *
 * ## 왜 필요한가
 *
 * 격리 필드명이 컬렉션마다 다르다(역사적 이유 — docs/firestore-field-naming.md §3). 필드를 잘못
 * 쓴 쿼리는 실행 경로에 따라 다르게 실패한다:
 *
 * - **클라이언트**: rules 가 목록 쿼리를 증명하지 못해 `permission-denied` — 시끄럽게 드러난다.
 * - **Cloud Functions·scripts (Admin SDK)**: rules 를 우회하므로 **조용히 빈 결과**가 된다.
 *   기관 영구 삭제가 데이터를 남기거나 알림이 안 가도 아무도 모른다.
 *
 * 그런데 컬렉션→필드 대응이 rules, `purgeOrganization` 상수, 문서 대조표 여러 곳에 손으로 복사돼
 * 있었고 이미 어긋나 있었다(2026-10-14 — 대조표에서 `substituteStaff`·`notifications`·`feedbacks`
 * 누락, 격리 필드가 없는 `organizations` 를 `organizationId` 쪽에 기재).
 *
 * ## 목록을 손으로 두는 이유
 *
 * `publicInvokerPolicy` 와 같다. 소스에서 추론만 하면 "rules 에 새 컬렉션을 추가했는데 기관 삭제가
 * 그 컬렉션을 빠뜨렸다"를 막을 수 없다. 기대 대응을 여기 명시하고, rules·삭제 상수·문서가 이와
 * 어긋나면 `__tests__/orgIsolationPolicy.test.ts` 가 깨지게 한다. 개별 쿼리 지점은
 * `orgIsolationQuerySites.ts` 가 같은 정책으로 검사한다.
 */

export type OrgIsolationField = 'orgId' | 'organizationId';

/**
 * 문서 필드로 기관을 격리하는 컬렉션 → 그 필드명. 하위 컬렉션은 `부모/자식` 경로로 적는다.
 *
 * 여기 없는 컬렉션은 다른 방식으로 격리된다 — `organizations` 는 문서 ID 자체가 기관 ID 이고
 * 그 하위 설정 컬렉션은 경로로, `favorites`·`orders`·`payments`·`orgApplications` 는 사용자 단위로.
 */
export const ORG_ISOLATION_FIELDS: Readonly<Record<string, OrgIsolationField>> = {
    activityPlans: 'orgId',
    activityRecords: 'orgId',
    beneficiaries: 'orgId',
    'beneficiaries/hourHistories': 'orgId',
    beneficiaryMonthlyActivities: 'orgId',
    groups: 'orgId',
    programs: 'orgId',
    substituteStaff: 'orgId',
    voucherPayments: 'orgId',

    classMatchings: 'organizationId',
    feedbacks: 'organizationId',
    notifications: 'organizationId',
    users: 'organizationId',
};

/** 기관 영구 삭제가 격리 필드 쿼리가 아닌 **별도 단계**로 지우는 컬렉션 (users — 로그인 계정·superAdmin 처리 때문). */
export const PURGED_SEPARATELY: readonly string[] = ['users'];

export type FieldMapping = Map<OrgIsolationField, Set<string>>;

const FIELDS: readonly OrgIsolationField[] = ['orgId', 'organizationId'];
const isField = (s: string): s is OrgIsolationField => (FIELDS as readonly string[]).includes(s);

/** 정책을 필드 → 컬렉션 집합으로 뒤집는다. `topLevelOnly` 면 하위 컬렉션(`a/b`)을 뺀다. */
export function policyMapping(topLevelOnly: boolean): FieldMapping {
    const mapping: FieldMapping = new Map(FIELDS.map(f => [f, new Set<string>()]));
    for (const [collection, field] of Object.entries(ORG_ISOLATION_FIELDS)) {
        if (topLevelOnly && collection.includes('/')) continue;
        mapping.get(field)?.add(collection);
    }
    return mapping;
}

// ── firestore.rules ────────────────────────────────────────────────────────

/**
 * `firestore.rules` 의 match 블록마다 그 블록이 **직접** 참조하는 격리 필드를 모은다
 * (하위 match 블록의 참조는 하위 블록 몫). 키는 컬렉션 경로(`beneficiaries/hourHistories`).
 *
 * 참조로 보는 것: `….data.orgId`(resource·request.resource·get() 결과)와 따옴표 문자열
 * `'organizationId'`(orgFieldUnchanged·keys().hasAny 등). 경로 와일드카드 변수 `{orgId}` 와
 * 헬퍼 인자 `isOrgMember(orgId)` 는 필드가 아니므로 세지 않는다.
 */
export function deriveRulesIsolationFields(rulesText: string): Map<string, Set<OrgIsolationField>> {
    // 주석 안에도 중괄호·필드명이 나온다 — 먼저 걷어낸다.
    const text = rulesText.replace(/\/\/[^\n]*/g, '');
    const root = /match\s+\/databases\/\{database\}\/documents\s*\{/.exec(text);
    if (!root) throw new Error('firestore.rules 에서 match /databases/{database}/documents 블록을 찾지 못했다');

    const result = new Map<string, Set<OrgIsolationField>>();
    const rootOpen = root.index + root[0].length - 1;
    walkBlocks(text, rootOpen + 1, closingBrace(text, rootOpen), [], result);
    return result;
}

function closingBrace(text: string, open: number): number {
    let depth = 0;
    for (let i = open; i < text.length; i++) {
        if (text[i] === '{') depth++;
        else if (text[i] === '}' && --depth === 0) return i;
    }
    throw new Error(`firestore.rules: ${open} 위치의 중괄호가 닫히지 않는다`);
}

function walkBlocks(
    text: string,
    start: number,
    end: number,
    prefix: readonly string[],
    result: Map<string, Set<OrgIsolationField>>,
): void {
    const matchRe = /match\s+(\/\S*)\s*\{/g;
    matchRe.lastIndex = start;
    let m: RegExpExecArray | null;
    while ((m = matchRe.exec(text)) && m.index < end) {
        const open = m.index + m[0].length - 1;
        const close = closingBrace(text, open);
        const segments = m[1].split('/').filter(s => s && !s.startsWith('{'));
        const path = [...prefix, ...segments];

        // 이 블록 자신의 본문 = 하위 match 블록을 뺀 나머지
        let own = '';
        let cursor = open + 1;
        const childRe = /match\s+\/\S*\s*\{/g;
        childRe.lastIndex = cursor;
        let c: RegExpExecArray | null;
        while ((c = childRe.exec(text)) && c.index < close) {
            own += text.slice(cursor, c.index);
            cursor = closingBrace(text, c.index + c[0].length - 1) + 1;
            childRe.lastIndex = cursor;
        }
        own += text.slice(cursor, close);

        const fields = new Set<OrgIsolationField>();
        for (const f of own.matchAll(/\.data\.(orgId|organizationId)\b|'(orgId|organizationId)'/g)) {
            const field = f[1] ?? f[2];
            if (isField(field)) fields.add(field);
        }
        if (fields.size > 0) result.set(path.join('/'), fields);

        walkBlocks(text, open + 1, close, path, result);
        matchRe.lastIndex = close + 1;
    }
}

// ── functions/src/utils/purgeOrganization.ts ───────────────────────────────

/**
 * `export const NAME = [ "a", "b" ] as const;` 형태의 상수에서 문자열 목록을 뽑는다.
 * functions/ 는 별도 TS 프로젝트(firebase-admin 버전도 다르다)라 import 대신 소스를 읽는다.
 */
export function parseStringArrayConst(source: string, name: string): string[] {
    const m = new RegExp(`export const ${name}\\s*=\\s*\\[([^\\]]*)\\]`).exec(source);
    if (!m) throw new Error(`상수 ${name} 를 찾지 못했다 — 선언 형태가 바뀌었다면 파서를 함께 고칠 것`);
    return [...m[1].matchAll(/["']([^"']+)["']/g)].map(x => x[1]);
}

// ── 문서 대조표 ─────────────────────────────────────────────────────────────

export interface DocTable {
    /** 표 형태 — 행(`| \`orgId\` | a, b |`), 열(`| 필드명 = \`orgId\` | …`), 컬렉션별(`| \`a\` | \`orgId\` |`) */
    format: 'row' | 'column' | 'perCollection';
    mapping: FieldMapping;
    /** 컬렉션 이름으로 읽을 수 없었던 항목 — 표를 "a, b, c" 목록으로 유지해야 검사가 성립한다 */
    unparsed: string[];
}

const cellsOf = (line: string): string[] => line.trim().replace(/^\||\|$/g, '').split('|').map(s => s.trim());
const unticked = (s: string): string => s.replace(/`/g, '').trim();
const COLLECTION_NAME = /^[a-z][A-Za-z]*$/;

function readList(cell: string, mapping: FieldMapping, field: OrgIsolationField, unparsed: string[]): void {
    for (const item of cell.split(',').map(unticked).filter(Boolean)) {
        if (COLLECTION_NAME.test(item)) mapping.get(field)?.add(item);
        else unparsed.push(item);
    }
}

/** 마크다운에서 격리 필드 대조표를 찾아 형태별로 돌려준다. 같은 형태의 표는 하나로 합친다. */
export function parseDocTables(markdown: string): DocTable[] {
    const lines = markdown.split(/\r?\n/);
    const tables = new Map<DocTable['format'], DocTable>();
    const tableOf = (format: DocTable['format']): DocTable => {
        let t = tables.get(format);
        if (!t) {
            t = { format, mapping: new Map(FIELDS.map(f => [f, new Set<string>()])), unparsed: [] };
            tables.set(format, t);
        }
        return t;
    };

    for (let i = 0; i < lines.length; i++) {
        if (!lines[i].trim().startsWith('|')) continue;
        const cells = cellsOf(lines[i]);

        // 열 형태: 머리글 각 칸이 "… = `orgId`", 구분선 다음 줄이 데이터
        const headerFields = cells.map(c => /=\s*`(orgId|organizationId)`/.exec(c)?.[1]);
        if (headerFields.length > 0 && headerFields.every(f => f && isField(f))) {
            const data = lines[i + 2] ? cellsOf(lines[i + 2]) : [];
            const t = tableOf('column');
            headerFields.forEach((f, idx) => {
                if (f && isField(f)) readList(data[idx] ?? '', t.mapping, f, t.unparsed);
            });
            i += 2;
            continue;
        }

        // 행 형태: 첫 칸이 정확히 `orgId` / `organizationId`
        const first = cells[0] ?? '';
        if (/^`(orgId|organizationId)`$/.test(first) && cells.length >= 2) {
            const f = unticked(first);
            const t = tableOf('row');
            if (isField(f)) readList(cells[1], t.mapping, f, t.unparsed);
            continue;
        }

        // 컬렉션별 형태: 첫 칸이 컬렉션 하나, 둘째 칸이 정확히 `orgId` / `organizationId`
        const second = cells[1] ?? '';
        if (/^`[a-z][A-Za-z]*`$/.test(first) && /^`(orgId|organizationId)`$/.test(second)) {
            const f = unticked(second);
            if (isField(f)) tableOf('perCollection').mapping.get(f)?.add(unticked(first));
        }
    }
    return [...tables.values()];
}

// ── 비교 ───────────────────────────────────────────────────────────────────

/** 두 대응을 비교해 사람이 읽을 수 있는 차이 목록을 돌려준다 (없으면 빈 배열). */
export function mappingProblems(expected: FieldMapping, actual: FieldMapping, label: string): string[] {
    const problems: string[] = [];
    for (const field of FIELDS) {
        const want = expected.get(field) ?? new Set<string>();
        const got = actual.get(field) ?? new Set<string>();
        const missing = [...want].filter(c => !got.has(c)).sort();
        const extra = [...got].filter(c => !want.has(c)).sort();
        if (missing.length) problems.push(`${label}: \`${field}\` 쪽에 빠짐 — ${missing.join(', ')}`);
        if (extra.length) problems.push(`${label}: \`${field}\` 쪽에 정책에 없는 항목 — ${extra.join(', ')}`);
    }
    return problems;
}
