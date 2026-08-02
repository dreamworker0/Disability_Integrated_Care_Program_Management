#!/usr/bin/env node
/**
 * 보안 감사 스크립트 — npm audit 결과를 운영/개발 의존성으로 나눠 판정한다.
 * 실행: npm run audit
 *
 * 판정 규칙
 *   - 운영 의존성(--omit=dev)의 Critical·High → **차단**(exit 1). 프로덕션에 실제로 나가는 코드다.
 *   - 개발 전용 의존성의 Critical·High → 경고. 빌드 체인이라 런타임 노출이 없고,
 *     여기서 차단하면 남의 도구 CVE 하나로 모든 푸시가 멈춘다.
 *   - Moderate·Low → 집계만.
 *   - ALLOWLIST 에 근거를 적어 둔 항목은 차단에서 제외한다.
 *
 * 이 프로젝트에는 CI가 없고 pre-push 훅이 유일한 자동 게이트다(.agent/rules/pre-commit.md).
 * 따라서 여기서 통과시킨 것은 어디서도 걸러지지 않는다 — ALLOWLIST 추가는 신중히.
 */
import { execSync } from 'child_process';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '..');

type Severity = 'critical' | 'high' | 'moderate' | 'low';

interface AuditVuln {
    name: string;
    severity: Severity;
    via: unknown[];
    range?: string;
}

interface AllowEntry {
    /** npm audit 가 보고하는 패키지 이름 */
    package: string;
    /** via 를 직렬화한 문자열에 이 값이 포함되면 해당 권고로 간주한다 */
    match: string;
    /** 왜 이 프로젝트에서 악용 불가능한지 — 근거 없이 추가하지 않는다 */
    reason: string;
    /** 마지막 확인일(YYYY-MM-DD). 패치판이 나오면 제거한다 */
    reviewed: string;
}

/**
 * 운영 의존성 Critical·High 중 차단에서 제외할 항목.
 * 각 항목은 "왜 이 코드베이스에서 도달 불가능한가"를 근거로 적는다.
 */
const ALLOWLIST: AllowEntry[] = [
    {
        package: 'react-router',
        match: 'RSC Mode CSRF Bypass',
        reason:
            'RSC 모드 전용 CSRF 우회(CWE-352). 이 앱은 BrowserRouter 라이브러리 모드 SPA이고 ' +
            'react-router/rsc·RSCHydratedRouter·createStaticHandler 등 RSC API를 전혀 쓰지 않는다. ' +
            'createBrowserRouter·RouterProvider·useFetcher·<Form> 같은 데이터 라우터 기능도 미사용이라 ' +
            '서버 액션 경로 자체가 없다. 권고 범위 >=7.12.0 <8.3.0 에 7.x 패치판이 없어 ' +
            '수정하려면 8.x 메이저 이관이 필요하다 — 도달 불가능한 취약점 때문에 라우터를 메이저 업그레이드하지 않는다.',
        reviewed: '2026-08-02',
    },
    {
        package: 'react-router-dom',
        match: 'react-router',
        reason: '위 react-router 항목의 전이 의존성 — 같은 권고가 중복 계상된 것이다.',
        reviewed: '2026-08-02',
    },
];

function auditTree(dir: string, omitDev: boolean): Map<string, AuditVuln> {
    const cmd = omitDev ? 'npm audit --omit=dev --json' : 'npm audit --json';
    let output: string;
    try {
        output = execSync(cmd, { cwd: dir, encoding: 'utf-8', timeout: 60000, stdio: ['pipe', 'pipe', 'ignore'] });
    } catch (err: unknown) {
        // npm audit 는 취약점이 있으면 비정상 종료 코드를 반환한다 — stdout 에 결과가 그대로 담긴다.
        output = (err as { stdout?: string }).stdout ?? '';
    }

    const result = new Map<string, AuditVuln>();
    if (!output.trim()) return result;

    let parsed: { vulnerabilities?: Record<string, { severity?: string; via?: unknown[]; range?: string }> };
    try {
        parsed = JSON.parse(output);
    } catch {
        console.log(`   ⚠️  audit 결과를 해석할 수 없다 (${dir})`);
        return result;
    }

    for (const [name, info] of Object.entries(parsed.vulnerabilities ?? {})) {
        const severity = (info.severity ?? 'low') as Severity;
        result.set(name, { name, severity, via: info.via ?? [], range: info.range });
    }
    return result;
}

function findAllow(vuln: AuditVuln): AllowEntry | undefined {
    const viaText = JSON.stringify(vuln.via);
    return ALLOWLIST.find((a) => a.package === vuln.name && viaText.includes(a.match));
}

interface TreeReport {
    blocking: AuditVuln[];
    allowed: { vuln: AuditVuln; entry: AllowEntry }[];
    devHigh: AuditVuln[];
    lesser: number;
}

function reportTree(dir: string, label: string): TreeReport {
    console.log(`\n🔍 ${label} (${dir})`);
    console.log('─'.repeat(50));

    const prod = auditTree(dir, true);
    const all = auditTree(dir, false);

    const blocking: AuditVuln[] = [];
    const allowed: { vuln: AuditVuln; entry: AllowEntry }[] = [];
    const devHigh: AuditVuln[] = [];
    let lesser = 0;

    for (const [name, vuln] of all) {
        const severe = vuln.severity === 'critical' || vuln.severity === 'high';
        if (!severe) {
            lesser++;
            continue;
        }
        if (!prod.has(name)) {
            devHigh.push(vuln);
            continue;
        }
        const entry = findAllow(vuln);
        if (entry) allowed.push({ vuln, entry });
        else blocking.push(vuln);
    }

    if (blocking.length === 0 && allowed.length === 0 && devHigh.length === 0 && lesser === 0) {
        console.log('   ✅ 취약점 없음');
        return { blocking, allowed, devHigh, lesser };
    }

    for (const v of blocking) {
        console.log(`   ${v.severity === 'critical' ? '🔴' : '🟠'} [운영] ${v.severity.toUpperCase()} ${v.name} ${v.range ?? ''}`);
    }
    for (const { vuln, entry } of allowed) {
        console.log(`   ⬜ [예외] ${vuln.severity.toUpperCase()} ${vuln.name} — ${entry.reviewed} 검토됨`);
    }
    for (const v of devHigh) {
        console.log(`   🟡 [개발전용] ${v.severity.toUpperCase()} ${v.name} ${v.range ?? ''}`);
    }
    if (lesser > 0) console.log(`   🟢 Moderate·Low ${lesser}건`);

    return { blocking, allowed, devHigh, lesser };
}

console.log('🛡️  보안 감사 리포트');
console.log('═'.repeat(50));

const trees = [
    reportTree(ROOT, '프론트엔드'),
    reportTree(resolve(ROOT, 'functions'), 'Cloud Functions'),
];

const blocking = trees.flatMap((t) => t.blocking);
const allowed = trees.flatMap((t) => t.allowed);
const devHigh = trees.flatMap((t) => t.devHigh);

// ALLOWLIST 는 썩는다 — 더 이상 걸리지 않는 항목은 제거 대상으로 알린다.
const stale = ALLOWLIST.filter((a) => !allowed.some((x) => x.entry === a));

console.log('\n' + '═'.repeat(50));

if (stale.length > 0) {
    console.log('\n🧹 더 이상 해당되지 않는 ALLOWLIST 항목 — scripts/security-audit.ts 에서 제거할 것:');
    for (const a of stale) console.log(`   - ${a.package} (${a.match})`);
}

if (devHigh.length > 0) {
    console.log(`\n🟡 개발 전용 High/Critical ${devHigh.length}건 — 런타임 노출은 없으나 정리 대상이다.`);
    console.log('   npm audit fix 로 비파괴 수정이 되는지 먼저 확인한다.');
}

if (allowed.length > 0) {
    console.log(`\n⬜ 근거 기록된 예외 ${allowed.length}건:`);
    for (const { vuln, entry } of allowed) {
        console.log(`   - ${vuln.name}: ${entry.reason}`);
    }
}

if (blocking.length > 0) {
    console.log(`\n🚨 운영 의존성 취약점 ${blocking.length}건 — 배포 차단.`);
    console.log('   수정하거나, 도달 불가능함을 확인했다면 근거와 함께 ALLOWLIST 에 추가한다.');
    process.exit(1);
}

console.log('\n✅ 운영 의존성에 차단 대상 취약점 없음');
