/**
 * 조직 격리 쿼리 지점 검사 — `where('orgId' | 'organizationId', …)` 가 걸린 컬렉션이
 * `ORG_ISOLATION_FIELDS` 의 필드와 맞는지 소스에서 정적으로 확인한다.
 *
 * ## 왜 필요한가
 *
 * 격리 필드를 잘못 쓴 쿼리는 Admin SDK(Cloud Functions·scripts)에서 **조용히 빈 결과**가 된다
 * (`orgIsolationPolicy.ts` 머리말). rules·문서 드리프트는 정책 테스트가 잡지만, 그것만으로는
 * `db.collection("beneficiaries").where("organizationId", …)` 같은 **쿼리 한 줄**의 실수를 못 잡는다.
 *
 * ## 어떻게
 *
 * TypeScript 구문 트리만 쓴다(타입 검사기 없이 — 빠르고 functions/ 의 별도 tsconfig 와 무관하다).
 * `where` 호출에서 컬렉션 표현식까지 거슬러 올라가 경로를 만든다:
 *
 * - Admin SDK: `db.collection(X).doc(…).collection(Y).orderBy(…).where(F, …)` — 수신자 체인
 * - 클라이언트: `query(collection(db, X, id, Y).withConverter(…), where(F, …))` — `query` 의 첫 인자
 *
 * 컬렉션 이름은 문자열 리터럴, 같은 파일·import 한 모듈의 `const`, 템플릿 문자열,
 * `for (const col of CONST_ARRAY)` 까지 따라간다. 문서 ID 자리는 무엇이든 상관없다.
 *
 * 따라갈 수 없는 지점(호출자가 컬렉션을 넘기는 범용 헬퍼 등)은 조용히 통과시키지 않는다 —
 * 테스트가 `UNRESOLVED_QUERY_SITES` 와 파일별 개수까지 맞춰 보게 한다(`publicInvokerPolicy` 와 같은 원칙).
 */
import ts from 'typescript';
import { existsSync, readFileSync, readdirSync, statSync } from 'fs';
import path from 'path';
import { ORG_ISOLATION_FIELDS, type OrgIsolationField } from './orgIsolationPolicy';

/**
 * 컬렉션을 소스에서 확정할 수 없는 격리 쿼리 지점 — 파일(저장소 기준 경로) → 지점 수와 사유.
 * 새 범용 헬퍼를 만들면 여기에 추가하고, 호출처가 정책에 맞는 컬렉션만 넘기는지 사람이 확인한다.
 */
export const UNRESOLVED_QUERY_SITES: Readonly<Record<string, { count: number; reason: string }>> = {
    'src/lib/firestore/batchReplace.ts': {
        count: 1,
        reason: 'replaceByKeyPairsBatch(col, …) — 호출처는 activityPlans·activityRecordsMutations 의 COL (둘 다 orgId 컬렉션)',
    },
    'src/lib/firestore/monthlySync.ts': {
        count: 3,
        reason: 'syncMonth 계열의 opts.col — 호출처는 activityPlans·activityRecords* 의 COL (둘 다 orgId 컬렉션)',
    },
};

/** 검사 대상 루트(저장소 기준). 테스트 코드는 픽스처라 제외한다. */
export const QUERY_SITE_ROOTS: readonly string[] = ['src', 'functions/src', 'scripts'];

export interface QuerySite {
    /** 저장소 기준 경로 (`/` 구분) */
    file: string;
    line: number;
    field: OrgIsolationField;
    /** 가능한 컬렉션 경로들(`a`, `a/b`). 확정하지 못하면 undefined */
    collections: string[] | undefined;
}

const WILDCARD = '*';
const ISOLATION_WHERE = /where\(\s*['"](orgId|organizationId)['"]/;

// ── 파일 수집 ──────────────────────────────────────────────────────────────

function listSourceFiles(dir: string): string[] {
    if (!existsSync(dir)) return [];
    return readdirSync(dir).flatMap((name) => {
        const full = path.join(dir, name);
        if (statSync(full).isDirectory()) {
            return ['node_modules', '__tests__', 'lib-cov'].includes(name) ? [] : listSourceFiles(full);
        }
        return /\.tsx?$/.test(name) && !/\.(test|spec)\.tsx?$/.test(name) && !name.endsWith('.d.ts') ? [full] : [];
    });
}

// ── 구문 트리 해석 ──────────────────────────────────────────────────────────

class Resolver {
    private readonly cache = new Map<string, ts.SourceFile>();

    constructor(private readonly repoRoot: string) {}

    parse(absPath: string): ts.SourceFile {
        let sf = this.cache.get(absPath);
        if (!sf) {
            const kind = absPath.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
            sf = ts.createSourceFile(absPath, readFileSync(absPath, 'utf-8'), ts.ScriptTarget.Latest, true, kind);
            this.cache.set(absPath, sf);
        }
        return sf;
    }

    /** import 경로를 실제 파일로 — 상대 경로·`@/` 별칭, functions ESM 의 `.js` 확장자까지 */
    private resolveModule(fromFile: string, spec: string): string | undefined {
        let base: string;
        if (spec.startsWith('@/')) base = path.join(this.repoRoot, 'src', spec.slice(2));
        else if (spec.startsWith('.')) base = path.resolve(path.dirname(fromFile), spec);
        else return undefined;
        base = base.replace(/\.js$/, '');
        return [`${base}.ts`, `${base}.tsx`, path.join(base, 'index.ts')].find(existsSync);
    }

    /** 모듈이 내보내는 이름의 선언(또는 재내보내기를 따라간 선언) */
    private exportedDeclaration(file: string, name: string, depth: number): ts.Node | undefined {
        if (depth > 5) return undefined;
        const sf = this.parse(file);
        for (const stmt of sf.statements) {
            if (ts.isVariableStatement(stmt) && stmt.modifiers?.some(m => m.kind === ts.SyntaxKind.ExportKeyword)) {
                const decl = stmt.declarationList.declarations.find(d => ts.isIdentifier(d.name) && d.name.text === name);
                if (decl) return decl;
            }
            if (ts.isExportDeclaration(stmt) && stmt.moduleSpecifier && ts.isStringLiteral(stmt.moduleSpecifier)) {
                const target = this.resolveModule(file, stmt.moduleSpecifier.text);
                if (!target) continue;
                if (!stmt.exportClause) {
                    const found = this.exportedDeclaration(target, name, depth + 1); // export * from
                    if (found) return found;
                } else if (ts.isNamedExports(stmt.exportClause)) {
                    const el = stmt.exportClause.elements.find(e => e.name.text === name);
                    if (el) return this.exportedDeclaration(target, (el.propertyName ?? el.name).text, depth + 1);
                }
            }
        }
        return undefined;
    }

    /** 식별자가 가리키는 선언 — 안쪽 스코프부터. 매개변수·구조분해는 undefined(따라갈 수 없음) */
    private binding(id: ts.Identifier, depth: number): ts.Node | undefined {
        const name = id.text;
        let node: ts.Node = id;
        while (node.parent) {
            node = node.parent;
            if (ts.isFunctionLike(node) && node.parameters.some(p => ts.isIdentifier(p.name) && p.name.text === name)) {
                return undefined;
            }
            if ((ts.isForOfStatement(node) || ts.isForInStatement(node) || ts.isForStatement(node))
                && node.initializer && ts.isVariableDeclarationList(node.initializer)) {
                const decl = node.initializer.declarations.find(d => ts.isIdentifier(d.name) && d.name.text === name);
                if (decl) return decl;
            }
            if (ts.isBlock(node) || ts.isSourceFile(node) || ts.isModuleBlock(node) || ts.isCaseClause(node) || ts.isDefaultClause(node)) {
                for (const stmt of node.statements) {
                    if (ts.isVariableStatement(stmt)) {
                        const decl = stmt.declarationList.declarations.find(d => ts.isIdentifier(d.name) && d.name.text === name);
                        if (decl) return decl;
                    }
                    if (ts.isImportDeclaration(stmt) && ts.isStringLiteral(stmt.moduleSpecifier)) {
                        const named = stmt.importClause?.namedBindings;
                        const el = named && ts.isNamedImports(named) ? named.elements.find(e => e.name.text === name) : undefined;
                        if (el) {
                            const target = this.resolveModule(id.getSourceFile().fileName, stmt.moduleSpecifier.text);
                            return target ? this.exportedDeclaration(target, (el.propertyName ?? el.name).text, depth + 1) : undefined;
                        }
                    }
                }
            }
        }
        return undefined;
    }

    /** 문자열이 될 수 있는 값들. 확정할 수 없는 부분은 WILDCARD 로 남긴다 */
    strings(expr: ts.Expression, depth = 0): string[] {
        expr = unwrap(expr);
        if (depth > 8) return [WILDCARD];
        if (ts.isStringLiteral(expr) || ts.isNoSubstitutionTemplateLiteral(expr)) return [expr.text];
        if (ts.isTemplateExpression(expr)) {
            let acc = [expr.head.text];
            for (const span of expr.templateSpans) {
                const parts = this.strings(span.expression, depth + 1);
                acc = acc.flatMap(a => parts.map(p => a + p + span.literal.text));
            }
            return acc;
        }
        if (ts.isIdentifier(expr)) {
            const decl = this.binding(expr, depth);
            if (decl && ts.isVariableDeclaration(decl)) {
                // for (const col of ARRAY) — 배열 원소 전부가 후보
                const loop = decl.parent.parent;
                if (ts.isForOfStatement(loop)) return this.arrayStrings(loop.expression, depth + 1) ?? [WILDCARD];
                if (decl.initializer) return this.strings(decl.initializer, depth + 1);
            }
        }
        return [WILDCARD];
    }

    private arrayStrings(expr: ts.Expression, depth: number): string[] | undefined {
        expr = unwrap(expr);
        if (depth > 8) return undefined;
        if (ts.isArrayLiteralExpression(expr)) {
            const out: string[] = [];
            for (const el of expr.elements) {
                if (ts.isSpreadElement(el)) {
                    const inner = this.arrayStrings(el.expression, depth + 1);
                    if (!inner) return undefined;
                    out.push(...inner);
                } else {
                    out.push(...this.strings(el, depth + 1));
                }
            }
            return out;
        }
        if (ts.isIdentifier(expr)) {
            const decl = this.binding(expr, depth);
            if (decl && ts.isVariableDeclaration(decl) && decl.initializer) return this.arrayStrings(decl.initializer, depth + 1);
        }
        return undefined;
    }

    /**
     * 컬렉션·문서 참조 표현식 → 가능한 경로 세그먼트 목록들.
     * `db`·`getFirestore()` 처럼 경로가 없는 루트는 `[[]]`.
     */
    segments(expr: ts.Expression, depth = 0): string[][] {
        expr = unwrap(expr);
        if (depth > 12) return [[WILDCARD]];
        if (ts.isCallExpression(expr)) {
            const callee = expr.expression;
            // Admin SDK 체인: recv.collection(x) / recv.doc(x) / recv.orderBy(…) …
            if (ts.isPropertyAccessExpression(callee)) {
                const method = callee.name.text;
                const base = this.segments(callee.expression, depth + 1);
                if ((method === 'collection' || method === 'doc') && expr.arguments[0]) {
                    const values = this.strings(expr.arguments[0], depth + 1);
                    return base.flatMap(b => values.map(v => [...b, ...v.split('/')]));
                }
                return base;
            }
            // 클라이언트 모듈 함수: collection(db, …segs) / doc(db, …segs) / query(ref, …)
            if (ts.isIdentifier(callee)) {
                const fn = callee.text;
                if ((fn === 'collection' || fn === 'doc') && expr.arguments.length > 0) {
                    let acc = this.segments(expr.arguments[0], depth + 1);
                    for (const arg of expr.arguments.slice(1)) {
                        const values = this.strings(arg, depth + 1);
                        acc = acc.flatMap(a => values.map(v => [...a, ...v.split('/')]));
                    }
                    return acc;
                }
                if (fn === 'query' && expr.arguments[0]) return this.segments(expr.arguments[0], depth + 1);
                return [[]]; // getFirestore() 등
            }
            return [[]];
        }
        if (ts.isIdentifier(expr)) {
            const decl = this.binding(expr, depth);
            if (decl && ts.isVariableDeclaration(decl) && decl.initializer) return this.segments(decl.initializer, depth + 1);
            return [[]]; // db 매개변수 등 — 경로 없는 루트로 본다
        }
        if (ts.isPropertyAccessExpression(expr)) return [[]]; // this.db 등
        return [[WILDCARD]];
    }
}

function unwrap(expr: ts.Expression): ts.Expression {
    while (
        ts.isParenthesizedExpression(expr) || ts.isAsExpression(expr) || ts.isTypeAssertionExpression(expr)
        || ts.isSatisfiesExpression(expr) || ts.isNonNullExpression(expr) || ts.isAwaitExpression(expr)
    ) {
        expr = expr.expression;
    }
    return expr;
}

/** 경로 세그먼트 → 컬렉션 경로(`a/b`). 컬렉션 자리에 확정 못 한 값이 있으면 undefined */
function collectionPath(segs: string[]): string | undefined {
    const parts = segs.filter(s => s !== '');
    if (parts.length === 0) return undefined;
    const names = parts.filter((_, i) => i % 2 === 0);
    if (names.some(n => n.includes(WILDCARD))) return undefined;
    return names.join('/');
}

// ── 수집 ───────────────────────────────────────────────────────────────────

/** 저장소에서 격리 필드로 거르는 모든 `where` 지점을 찾아 컬렉션을 해석한다 */
export function collectQuerySites(repoRoot: string, roots: readonly string[] = QUERY_SITE_ROOTS): QuerySite[] {
    const resolver = new Resolver(repoRoot);
    const sites: QuerySite[] = [];

    for (const root of roots) {
        for (const abs of listSourceFiles(path.join(repoRoot, root))) {
            if (!ISOLATION_WHERE.test(readFileSync(abs, 'utf-8'))) continue;
            const sf = resolver.parse(abs);
            const rel = path.relative(repoRoot, abs).split(path.sep).join('/');

            const visit = (node: ts.Node): void => {
                if (ts.isCallExpression(node)) {
                    const site = siteOf(node, resolver);
                    if (site) {
                        sites.push({
                            file: rel,
                            line: sf.getLineAndCharacterOfPosition(node.getStart()).line + 1,
                            ...site,
                        });
                    }
                }
                ts.forEachChild(node, visit);
            };
            visit(sf);
        }
    }
    return sites;
}

function siteOf(call: ts.CallExpression, resolver: Resolver): Pick<QuerySite, 'field' | 'collections'> | undefined {
    const callee = call.expression;
    const isWhere = ts.isPropertyAccessExpression(callee) ? callee.name.text === 'where'
        : ts.isIdentifier(callee) && callee.text === 'where';
    const first = call.arguments[0];
    if (!isWhere || !first || !ts.isStringLiteral(first)) return undefined;
    const field = first.text;
    if (field !== 'orgId' && field !== 'organizationId') return undefined;

    let base: ts.Expression | undefined;
    if (ts.isPropertyAccessExpression(callee)) {
        base = callee.expression; // Admin: recv.where(…)
    } else {
        const parent = call.parent;
        // 클라이언트: query(ref, where(…)) — where 가 query 의 인자로 바로 들어간 경우만 따라간다
        if (ts.isCallExpression(parent) && ts.isIdentifier(parent.expression) && parent.expression.text === 'query'
            && parent.arguments.indexOf(call) > 0) {
            base = parent.arguments[0];
        }
    }
    if (!base) return { field, collections: undefined };

    const paths = resolver.segments(base).map(collectionPath);
    if (paths.length === 0 || paths.some(p => p === undefined)) return { field, collections: undefined };
    return { field, collections: [...new Set(paths as string[])] };
}

// ── 판정 ───────────────────────────────────────────────────────────────────

/** 해석된 지점 중 정책과 다른 필드를 쓰는 것 */
export function fieldMismatches(sites: readonly QuerySite[]): string[] {
    const problems: string[] = [];
    for (const site of sites) {
        for (const col of site.collections ?? []) {
            const expected = ORG_ISOLATION_FIELDS[col];
            if (expected === site.field) continue;
            problems.push(expected
                ? `${site.file}:${site.line} — ${col} 는 \`${expected}\` 로 격리되는데 \`${site.field}\` 로 거른다`
                : `${site.file}:${site.line} — ${col} 는 정책에 격리 필드가 없는데 \`${site.field}\` 로 거른다`);
        }
    }
    return problems;
}

/** 해석하지 못한 지점의 파일별 개수가 `UNRESOLVED_QUERY_SITES` 와 다른 것 (양방향) */
export function unresolvedDrift(sites: readonly QuerySite[]): string[] {
    const actual = new Map<string, number[]>();
    for (const site of sites) {
        if (site.collections !== undefined) continue;
        actual.set(site.file, [...(actual.get(site.file) ?? []), site.line]);
    }
    const problems: string[] = [];
    for (const [file, lines] of actual) {
        const listed = UNRESOLVED_QUERY_SITES[file];
        if (!listed) problems.push(`${file}:${lines.join(',')} — 컬렉션을 확정할 수 없다 (상수로 바꾸거나 UNRESOLVED_QUERY_SITES 에 사유와 함께 등록)`);
        else if (listed.count !== lines.length) problems.push(`${file} — 미해석 지점 ${lines.length}곳 (등록 ${listed.count}곳): ${lines.join(',')}행`);
    }
    for (const file of Object.keys(UNRESOLVED_QUERY_SITES)) {
        if (!actual.has(file)) problems.push(`${file} — UNRESOLVED_QUERY_SITES 에 있지만 더는 미해석 지점이 없다 (목록에서 뺄 것)`);
    }
    return problems;
}
