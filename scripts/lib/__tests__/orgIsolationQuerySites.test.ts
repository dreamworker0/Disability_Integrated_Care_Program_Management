// @vitest-environment node
/**
 * 조직 격리 쿼리 지점 검사 테스트.
 *
 * 1. **실제 저장소** — src·functions/src·scripts 의 `where('orgId' | 'organizationId', …)` 가
 *    `ORG_ISOLATION_FIELDS` 와 같은 필드를 쓰는지, 해석 못 한 지점이 등록 목록과 같은지.
 * 2. **해석기** — 상수·import·for…of·템플릿 경로를 따라가고, 못 따라가면 숨기지 않는지.
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import path from 'path';
import {
    collectQuerySites,
    fieldMismatches,
    unresolvedDrift,
    type QuerySite,
} from '../orgIsolationQuerySites';

const repoRoot = path.resolve(__dirname, '..', '..', '..');

describe('실제 저장소의 격리 쿼리 지점', () => {
    let sites: QuerySite[] = [];
    // 저장소 전체를 파싱한다 — 부하가 걸린 CI 에서 기본 5초를 넘기지 않도록 넉넉히 둔다.
    beforeAll(() => { sites = collectQuerySites(repoRoot); }, 60_000);

    it('지점을 실제로 찾는다 (검사가 조용히 0건이 되지 않도록)', () => {
        const files = new Set(sites.map(s => s.file.split('/')[0] === 'functions' ? 'functions' : s.file.split('/')[0]));
        expect(files).toEqual(new Set(['src', 'functions', 'scripts']));
        expect(sites.length).toBeGreaterThan(50);
    });

    it('모든 지점이 컬렉션에 맞는 격리 필드를 쓴다', () => {
        expect(fieldMismatches(sites)).toEqual([]);
    });

    it('컬렉션을 확정 못 한 지점은 등록된 범용 헬퍼뿐이다', () => {
        expect(unresolvedDrift(sites)).toEqual([]);
    });

    it('기관 영구 삭제 루프는 상수 배열의 컬렉션 전부로 해석된다', () => {
        const purge = sites.filter(s => s.file === 'functions/src/utils/purgeOrganization.ts');
        const loopOrgId = purge.find(s => s.field === 'orgId');
        expect(loopOrgId?.collections).toEqual(expect.arrayContaining(['beneficiaries', 'substituteStaff', 'voucherPayments']));
    });

    it('import 한 상수와 템플릿 하위 컬렉션 경로를 따라간다', () => {
        const queries = sites.filter(s => s.file === 'src/lib/firestore/activityRecordsQueries.ts');
        expect(queries.length).toBeGreaterThan(0);
        expect(queries.every(s => s.collections?.[0] === 'activityRecords')).toBe(true);

        const hourHistories = sites.find(s => s.file === 'src/lib/firestore/beneficiaries.ts'
            && s.collections?.includes('beneficiaries/hourHistories'));
        expect(hourHistories).toBeDefined();
    });
});

describe('해석기', () => {
    const fixture = (files: Record<string, string>): QuerySite[] => {
        const dir = mkdtempSync(path.join(tmpdir(), 'org-isolation-'));
        try {
            for (const [rel, body] of Object.entries(files)) {
                mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
                writeFileSync(path.join(dir, rel), body);
            }
            return collectQuerySites(dir, ['src', 'functions/src']);
        } finally {
            rmSync(dir, { recursive: true, force: true });
        }
    };
    const byLine = (sites: QuerySite[]) => Object.fromEntries(sites.map(s => [s.line, s.collections]));

    it('Admin 체인·클라이언트 query·import 상수·for…of·하위 컬렉션을 해석한다', () => {
        const sites = fixture({
            'src/shared.ts': "export const COL = 'activityRecords';\n",
            'src/client.ts': [
                "import { COL } from './shared';",                                                         // 1
                "const ref = collection(db, 'users').withConverter(conv);",                                  // 2
                "query(collection(db, COL), where('orgId', '==', o));",                                      // 3
                "query(ref, where('organizationId', '==', o));",                                             // 4
                "function f(id: string) { query(collection(db, `beneficiaries/${id}/hourHistories`), where('orgId', '==', o)); }", // 5
            ].join('\n'),
            'functions/src/admin.ts': [
                'const LIST = ["groups", "programs"] as const;',                                             // 1
                'for (const col of LIST) { db.collection(col).where("orgId", "==", o); }',                   // 2
                'db.collection("beneficiaries").doc(id).collection("hourHistories").orderBy("x").where("orgId", "==", o);', // 3
            ].join('\n'),
        });
        const client = byLine(sites.filter(s => s.file === 'src/client.ts'));
        expect(client).toEqual({ 3: ['activityRecords'], 4: ['users'], 5: ['beneficiaries/hourHistories'] });
        const admin = byLine(sites.filter(s => s.file === 'functions/src/admin.ts'));
        expect(admin).toEqual({ 2: ['groups', 'programs'], 3: ['beneficiaries/hourHistories'] });
        expect(fieldMismatches(sites)).toEqual([]);
    });

    it('필드를 잘못 쓰면, 정책에 없는 컬렉션이면 보고한다', () => {
        const sites = fixture({
            'functions/src/bad.ts': [
                'db.collection("beneficiaries").where("organizationId", "==", o);',
                'db.collection("organizations").where("orgId", "==", o);',
            ].join('\n'),
        });
        expect(fieldMismatches(sites)).toEqual([
            'functions/src/bad.ts:1 — beneficiaries 는 `orgId` 로 격리되는데 `organizationId` 로 거른다',
            'functions/src/bad.ts:2 — organizations 는 정책에 격리 필드가 없는데 `orgId` 로 거른다',
        ]);
    });

    it('매개변수로 받은 컬렉션·query 밖에서 만든 where 는 미해석으로 드러낸다', () => {
        const sites = fixture({
            'src/generic.ts': [
                "export function g(col: string) { return query(collection(db, col), where('orgId', '==', o)); }",
                "const constraints = [where('orgId', '==', o)];",
            ].join('\n'),
        });
        expect(sites.map(s => s.collections)).toEqual([undefined, undefined]);
        expect(unresolvedDrift(sites)[0]).toMatch(/^src\/generic\.ts:1,2 — 컬렉션을 확정할 수 없다/);
    });
});
