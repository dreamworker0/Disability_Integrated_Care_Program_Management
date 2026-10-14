/**
 * 조직 격리 필드 정책 테스트.
 *
 * `ORG_ISOLATION_FIELDS` 를 기준으로 세 곳의 드리프트를 잡는다:
 *  1. **firestore.rules** — 블록이 참조하는 격리 필드가 정책과 같은지. rules 에 새 컬렉션을
 *     추가하면 여기서 깨지고, 정책을 고치는 순간 아래 2·3 도 함께 맞춰야 한다.
 *  2. **기관 영구 삭제 상수** — 격리 컬렉션을 빠짐없이, 맞는 필드로 지우는지. Admin SDK 라
 *     필드가 틀리면 조용히 0건을 지우고 끝난다.
 *  3. **문서 대조표** — 에이전트·사람이 쿼리를 쓰기 전에 보는 표가 실제와 같은지.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import path from 'path';
import {
    ORG_ISOLATION_FIELDS,
    PURGED_SEPARATELY,
    deriveRulesIsolationFields,
    mappingProblems,
    parseDocTables,
    parseStringArrayConst,
    policyMapping,
    type FieldMapping,
} from '../orgIsolationPolicy';

const repoRoot = path.resolve(__dirname, '..', '..', '..');
const read = (rel: string): string => readFileSync(path.join(repoRoot, rel), 'utf-8');

/** 컬렉션 대조표를 둔 문서 — 표를 새로 복사해 둔 곳이 생기면 여기에 추가한다. */
const DOC_FILES = [
    'AGENTS_SHARED.md',
    '.agent/rules/coding-conventions.md',
    '.agent/rules/firestore-rules.md',
    'docs/firestore-field-naming.md',
];

const mappingOf = (entries: Record<string, string[]>): FieldMapping =>
    new Map([
        ['orgId', new Set(entries.orgId ?? [])],
        ['organizationId', new Set(entries.organizationId ?? [])],
    ]);

describe('firestore.rules 와 정책', () => {
    const derived = deriveRulesIsolationFields(read('firestore.rules'));

    it('한 블록이 두 격리 필드를 섞어 참조하지 않는다', () => {
        const mixed = [...derived].filter(([, fields]) => fields.size > 1).map(([col]) => col);
        expect(mixed).toEqual([]);
    });

    it('격리 필드를 참조하는 블록과 그 필드가 정책과 정확히 같다', () => {
        const fromRules = Object.fromEntries([...derived].map(([col, fields]) => [col, [...fields][0]]));
        expect(fromRules).toEqual(ORG_ISOLATION_FIELDS);
    });
});

describe('기관 영구 삭제(purgeOrganization)와 정책', () => {
    const source = read('functions/src/utils/purgeOrganization.ts');
    const topLevel = policyMapping(true);

    it('ORG_ID_COLLECTIONS 는 orgId 로 격리된 최상위 컬렉션 전부다', () => {
        expect(parseStringArrayConst(source, 'ORG_ID_COLLECTIONS').sort())
            .toEqual([...(topLevel.get('orgId') ?? [])].sort());
    });

    it('ORGANIZATION_ID_COLLECTIONS 는 organizationId 로 격리된 최상위 컬렉션 전부다 (별도 단계 제외)', () => {
        const expected = [...(topLevel.get('organizationId') ?? [])].filter(c => !PURGED_SEPARATELY.includes(c));
        expect(parseStringArrayConst(source, 'ORGANIZATION_ID_COLLECTIONS').sort()).toEqual(expected.sort());
    });
});

describe('문서 대조표와 정책', () => {
    it.each(DOC_FILES)('%s 의 대조표가 정책과 같다', (file) => {
        const tables = parseDocTables(read(file));
        // 표를 하나도 못 찾으면 형식이 바뀐 것 — 검사가 조용히 무력해지지 않도록 실패한다.
        expect(tables.length, `${file} 에서 격리 필드 대조표를 찾지 못했다`).toBeGreaterThan(0);
        for (const table of tables) {
            expect(table.unparsed, `${file} (${table.format}) — 컬렉션 이름이 아닌 항목`).toEqual([]);
            expect(mappingProblems(policyMapping(true), table.mapping, `${file} (${table.format})`)).toEqual([]);
        }
    });
});

describe('파서', () => {
    it('주석 속 중괄호·필드명과 경로 와일드카드는 세지 않고, 하위 블록은 경로로 구분한다', () => {
        const rules = `
            match /databases/{database}/documents {
              // { 'organizationId' } 주석은 무시
              function helper() { return get(/databases/$(database)/documents/users/x).data.organizationId; }
              match /orgs/{orgId} {
                allow read: if isOrgMember(orgId);
                match /settings/{id} { allow read: if true; }
              }
              match /items/{id} {
                allow read: if isOrgMember(resource.data.orgId);
                allow update: if orgFieldUnchanged('orgId');
                match /history/{h} { allow read: if resource.data.orgId == 'x'; }
              }
              match /members/{id} {
                allow create: if !request.resource.data.keys().hasAny(['organizationId']);
              }
            }`;
        expect(Object.fromEntries([...deriveRulesIsolationFields(rules)].map(([k, v]) => [k, [...v]]))).toEqual({
            items: ['orgId'],
            'items/history': ['orgId'],
            members: ['organizationId'],
        });
    });

    it('문서 표 세 가지 형태를 읽고, 목록이 아닌 항목은 unparsed 로 드러낸다', () => {
        const md = [
            '| 필드명 = `orgId` | 필드명 = `organizationId` |',
            '|---|---|',
            '| `a`, `b` | `c` |',
            '',
            '| 필드명 | 컬렉션 |',
            '|---|---|',
            '| `orgId` | `a`, `b` 등 대부분 |',
            '| `organizationId` | c |',
            '',
            '| `a` | `orgId` | 비고 |',
            '| `c` | `organizationId` | 비고 |',
            '| `a/{id}/sub` | `a` | 하위 컬렉션 행은 무시 |',
        ].join('\n');
        const byFormat = Object.fromEntries(parseDocTables(md).map(t => [t.format, t]));
        expect(mappingProblems(mappingOf({ orgId: ['a', 'b'], organizationId: ['c'] }), byFormat.column.mapping, 'column')).toEqual([]);
        expect(byFormat.row.unparsed).toEqual(['b 등 대부분']);
        expect(mappingProblems(mappingOf({ orgId: ['a'], organizationId: ['c'] }), byFormat.perCollection.mapping, 'perCollection')).toEqual([]);
    });

    it('대응 차이를 빠짐·초과 양방향으로 보고한다', () => {
        const problems = mappingProblems(
            mappingOf({ orgId: ['a', 'b'], organizationId: ['c'] }),
            mappingOf({ orgId: ['a'], organizationId: ['c', 'd'] }),
            'doc',
        );
        expect(problems).toEqual([
            'doc: `orgId` 쪽에 빠짐 — b',
            'doc: `organizationId` 쪽에 정책에 없는 항목 — d',
        ]);
    });

    it('상수 선언을 찾지 못하면 조용히 빈 목록이 아니라 예외를 던진다', () => {
        expect(() => parseStringArrayConst('export const OTHER = ["x"];', 'ORG_ID_COLLECTIONS')).toThrow();
    });
});
