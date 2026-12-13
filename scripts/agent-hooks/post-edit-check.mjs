#!/usr/bin/env node
/**
 * PostToolUse 훅 — 세션 중 자동 교정 루프(agents.md §2)의 결정적 배선.
 *
 * agents.md §2 는 "편집 직후 lint → tsc → … 자동 검증"을 산문으로 선언하지만,
 * 세션 중에는 그 실행이 모델의 기억에만 의존했다. husky(커밋)·CI(푸시)와 달리
 * in-session 단계가 비어 있었다 → 이 훅이 그 빈칸을 메운다.
 *
 * 동작 (Claude Code 가 stdin 으로 tool_input JSON 을 넘긴다):
 *   - 편집 파일이 .agent/** 또는 CLAUDE.md / AGENTS_SHARED.md  → npm run check:agent-docs
 *   - 편집 파일이 .ts/.tsx/.js/.jsx/.mjs/.cjs                  → npx eslint <file>
 *   - 그 외(.md/.json/.css 등)                                → 검증 생략 (§2.2 표와 동일)
 *
 * 성공 시 침묵(exit 0). 실패 시에만 stderr 로 요약 + exit 2 →
 * Claude 에게 피드백되어 자동 수정을 유도한다.
 *
 * cwd 에 의존하지 않는다: 저장소 루트를 스크립트 위치(scripts/agent-hooks/)에서 역산.
 *
 * 비용(2026-08-02 실측): eslint 단일 파일 약 3.4초, check:agent-docs 약 1.2초.
 * 타입 검사는 일부러 넣지 않았다 — 전체 tsc 는 수십 초라 편집마다 돌릴 수 없고,
 * 그 층은 pre-commit(type-check)·pre-push(type-check:tests 등)이 담당한다.
 */
import { execFileSync, execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const root = path.resolve(path.dirname(__filename), '..', '..');

// stdin(JSON)에서 편집 파일 경로 추출 — 실패하면 조용히 통과(훅이 작업을 막아선 안 됨)
let filePath = '';
try {
    const raw = fs.readFileSync(0, 'utf8');
    const data = JSON.parse(raw);
    filePath = data?.tool_input?.file_path || data?.file_path || '';
} catch {
    process.exit(0);
}

if (!filePath) process.exit(0);

const rel = path.relative(root, path.resolve(filePath)).replace(/\\/g, '/');
const base = path.basename(rel);

// 저장소 밖 파일이면 통과
if (rel.startsWith('..')) process.exit(0);

// 존재하지 않는 경로면 통과. eslint 는 "No files matching the pattern" 으로 죽으므로,
// 없는 파일을 그대로 넘기면 검증 실패가 아니라 도구 오류가 거짓 실패로 보고된다.
if (!fs.existsSync(path.resolve(filePath))) process.exit(0);

const isAgentDoc = rel.startsWith('.agent/') || base === 'CLAUDE.md' || base === 'AGENTS_SHARED.md';
// .mjs/.cjs 도 포함한다 — 이 훅 자신이 .mjs 라서 빠뜨리면 스스로는 검사되지 않는다.
const isCode = /\.(tsx?|jsx?|mjs|cjs)$/.test(rel);

/**
 * 검사를 실행한다. `cmd` 가 문자열이면 셸로(고정 명령만), 배열이면 셸 없이 [실행 파일, ...인자] 로.
 * 편집 파일 경로는 반드시 배열 쪽으로 넘긴다 — 셸 문자열에 넣으면 `a"; 명령 #.ts` 같은 파일 이름이
 * 명령으로 실행된다(2026-12-13 보안 점검).
 */
function run(cmd, label) {
    try {
        if (Array.isArray(cmd)) execFileSync(cmd[0], cmd.slice(1), { cwd: root, stdio: 'pipe' });
        else execSync(cmd, { cwd: root, stdio: 'pipe' });
        process.exit(0);
    } catch (e) {
        const out = `${e.stdout?.toString() || ''}${e.stderr?.toString() || ''}`.trim();
        process.stderr.write(
            `⚠️ [post-edit-check] ${label} 실패 (${rel}) — agents.md §2 자동 교정 루프:\n${out.slice(-4000)}\n`
        );
        process.exit(2); // Claude 에게 피드백 → 자동 수정 유도
    }
}

if (isAgentDoc) {
    run('npm run check:agent-docs --silent', 'check:agent-docs');
} else if (isCode) {
    // lint-staged(커밋 게이트)와 **같은 플래그**를 쓴다. 핵심 규칙(no-explicit-any 등)은
    // 2026-10 error 로 올렸지만 프리셋 기본값이 warn 인 규칙(react-hooks/exhaustive-deps 등)이
    // 남아 있어, 플래그 없이는 eslint 가 0 으로 끝나 — 세션 중 게이트가 커밋 게이트보다
    // 약해지고, 결국 커밋 시점에야 알게 된다.
    // (레포 전체 경고 0건임을 확인하고 켰다. --no-warn-ignored 는 eslint 무시 대상
    //  파일에서 나는 "File ignored" 경고가 거짓 실패가 되는 것을 막는다.)
    // npx(.cmd)는 Windows 에서 셸 없이 실행할 수 없으므로 eslint 진입점을 node 로 직접 부른다.
    const eslintBin = path.join(root, 'node_modules', 'eslint', 'bin', 'eslint.js');
    run([process.execPath, eslintBin, '--max-warnings=0', '--no-warn-ignored', '--', rel], 'eslint');
} else {
    process.exit(0); // 문서/설정 변경은 검증 생략
}
