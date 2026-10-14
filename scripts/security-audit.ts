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
 *   - ALLOWLIST 에 근거를 적어 둔 항목은 차단에서 제외한다. 판정은 권고(via 원소) 단위다 —
 *     한 패키지의 권고가 **전부** 예외에 걸려야 통과하므로, 예외 처리한 패키지에 새 권고가
 *     붙으면 다시 차단된다.
 *
 * 이 감사는 pre-push 훅에서만 돈다 — ci.yml 에는 없다(.agent/rules/pre-commit.md).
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
    /**
     * via 원소 하나(권고 객체 또는 전이 의존성 이름)를 직렬화한 문자열에 이 값이 포함되면
     * 그 원소를 이 항목이 덮는 것으로 본다. 권고는 GHSA ID 로, 전이 계상은 패키지 이름으로 적는다.
     */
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
        package: '@grpc/grpc-js',
        match: 'GHSA-m9gg-hp2v-232j',
        reason:
            'grpc 서버가 requireClientCertificate:false 로 뜰 때 getAuthContext 가 미인증 인증서를 인증된 것처럼 ' +
            '돌려주는 문제 — 서버 측 mTLS 인증 경로 전용이다. ' +
            '@firebase/firestore 는 ~1.9.0 으로 고정해 둔 grpc-js 를 **Node 빌드(dist/*.node.*)에서만** 쓴다. ' +
            '이 앱은 Vite 가 browser 조건(exports.browser → dist/index.esm.js, WebChannel 전송)으로 번들링하고 ' +
            'Capacitor 도 같은 웹 번들을 싣는다 — 빌드 산출물(dist/)에 grpc 코드가 없음을 2026-10-09 확인했다. ' +
            '루트의 Node 측 스크립트·functions 는 firebase 클라이언트 SDK 가 아니라 firebase-admin 을 쓴다. ' +
            '게다가 grpc-js 를 쓰더라도 Firestore SDK 는 grpc **클라이언트**일 뿐 grpc 서버를 띄우지 않는다. ' +
            '수정판(1.13.6/1.14.5)은 firestore 의 ~1.9 범위 밖이고, 최신 @firebase/firestore 도 여전히 ~1.9.0 이라 ' +
            'firebase 13 으로 올려도 해소되지 않는다(npm 제안은 9.14.0 다운그레이드뿐). 업스트림이 범위를 올리면 제거한다.',
        reviewed: '2026-10-09',
    },
    {
        package: '@grpc/grpc-js',
        match: 'GHSA-f596-whhp-79r4',
        reason:
            'grpc 서버의 메서드 핸들러 예외 메시지가 클라이언트로 새는 문제 — grpc 서버를 운영할 때만 해당한다. ' +
            '위 GHSA-m9gg-hp2v-232j 항목과 같은 근거로 도달 불가능하다.',
        reviewed: '2026-10-09',
    },
    {
        package: '@firebase/firestore',
        match: '@grpc/grpc-js',
        reason: '자체 권고가 아니라 위 @grpc/grpc-js 권고의 전이 계상이다.',
        reviewed: '2026-10-09',
    },
    {
        package: '@firebase/firestore-compat',
        match: '@firebase/firestore',
        reason: '@firebase/firestore → @grpc/grpc-js 권고의 전이 계상이다.',
        reviewed: '2026-10-09',
    },
    {
        package: 'firebase',
        match: '@firebase/firestore',
        reason:
            '@firebase/firestore(-compat) → @grpc/grpc-js 권고의 전이 계상이다 — via 의 두 원소 ' +
            '"@firebase/firestore"·"@firebase/firestore-compat" 를 이 항목 하나가 모두 덮는다.',
        reviewed: '2026-10-09',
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

/** via 원소가 하나라도 예외에 걸리지 않으면 undefined — 덮였다면 사용된 항목들을 돌려준다. */
function findAllow(vuln: AuditVuln): AllowEntry[] | undefined {
    if (vuln.via.length === 0) return undefined;
    const used = new Set<AllowEntry>();
    for (const via of vuln.via) {
        const viaText = JSON.stringify(via);
        const entry = ALLOWLIST.find((a) => a.package === vuln.name && viaText.includes(a.match));
        if (!entry) return undefined;
        used.add(entry);
    }
    return [...used];
}

interface TreeReport {
    blocking: AuditVuln[];
    allowed: { vuln: AuditVuln; entries: AllowEntry[] }[];
    devHigh: AuditVuln[];
    lesser: number;
}

function reportTree(dir: string, label: string): TreeReport {
    console.log(`\n🔍 ${label} (${dir})`);
    console.log('─'.repeat(50));

    const prod = auditTree(dir, true);
    const all = auditTree(dir, false);

    const blocking: AuditVuln[] = [];
    const allowed: { vuln: AuditVuln; entries: AllowEntry[] }[] = [];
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
        const entries = findAllow(vuln);
        if (entries) allowed.push({ vuln, entries });
        else blocking.push(vuln);
    }

    if (blocking.length === 0 && allowed.length === 0 && devHigh.length === 0 && lesser === 0) {
        console.log('   ✅ 취약점 없음');
        return { blocking, allowed, devHigh, lesser };
    }

    for (const v of blocking) {
        console.log(`   ${v.severity === 'critical' ? '🔴' : '🟠'} [운영] ${v.severity.toUpperCase()} ${v.name} ${v.range ?? ''}`);
    }
    for (const { vuln, entries } of allowed) {
        const reviewed = entries.map((e) => e.reviewed).sort()[0];
        console.log(`   ⬜ [예외] ${vuln.severity.toUpperCase()} ${vuln.name} — ${reviewed} 검토됨`);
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
const stale = ALLOWLIST.filter((a) => !allowed.some((x) => x.entries.includes(a)));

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
    for (const { vuln, entries } of allowed) {
        for (const entry of entries) console.log(`   - ${vuln.name} (${entry.match}): ${entry.reason}`);
    }
}

if (blocking.length > 0) {
    console.log(`\n🚨 운영 의존성 취약점 ${blocking.length}건 — 배포 차단.`);
    console.log('   수정하거나, 도달 불가능함을 확인했다면 근거와 함께 ALLOWLIST 에 추가한다.');
    process.exit(1);
}

console.log('\n✅ 운영 의존성에 차단 대상 취약점 없음');
