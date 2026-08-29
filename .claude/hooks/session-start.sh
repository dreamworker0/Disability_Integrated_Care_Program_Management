#!/usr/bin/env bash
# SessionStart 훅 — 클라우드(웹) 세션의 부트스트랩.
#
# husky의 pre-commit/pre-push가 푸시 전 마지막 로컬 검증 지점이다(ci.yml이 CI에서
# 상위집합을 재실행하지만, master 머지가 곧 프로덕션 배포인 지금(ADR-0006) 로컬에서
# 먼저 잡아야 CI 왕복을 아낀다) — 그런데 husky는 `npm ci`의
# prepare 단계에서 `core.hooksPath`를 배선한다. 클라우드 세션은 매번 fresh clone
# 으로 시작해 node_modules가 없으므로, 설치 전에는:
#   1. lint·type-check·테스트가 아예 실행 불가
#   2. `core.hooksPath`가 미설정 → 커밋·푸시 게이트가 **조용히** 꺼진 상태
# 2번이 특히 위험하다(실패가 아니라 무검증 통과로 보인다). 이 훅이 그 빈칸을 메운다.
#
# 로컬 개발 기계는 대상이 아니다 — CLAUDE_CODE_REMOTE로 걸러 원격에서만 돈다.
# 동기 실행(async 아님): 세션 시작이 몇십 초 늦더라도, 설치가 끝나기 전에
# 에이전트가 테스트를 돌려 거짓 실패를 보는 경쟁 상태를 만들지 않는다.

set -euo pipefail

[ "${CLAUDE_CODE_REMOTE:-}" = "true" ] || exit 0

ROOT="${CLAUDE_PROJECT_DIR:-$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)}"
cd "$ROOT"

# package-lock 해시를 node_modules 안에 스탬프로 남긴다.
# - 컨테이너 캐시가 살아 있는 세션에서는 재설치 없이 통과(멱등)
# - 락파일이 바뀌면 다시 설치
# `npm install`이 아니라 `npm ci`를 쓴다 — install은 package-lock.json을 갱신할 수 있고,
# 그러면 세션이 dirty worktree로 시작해 lint-staged가 의도치 않은 락파일을 물고 간다.
install_deps() {
    local dir="$1" label="$2"
    local stamp="$dir/node_modules/.session-start-stamp"
    local want
    want="$(sha256sum "$dir/package-lock.json" | cut -d' ' -f1)"

    if [ -f "$stamp" ] && [ "$(cat "$stamp")" = "$want" ]; then
        echo "  · ${label}: 의존성 최신 — 설치 생략"
        return
    fi

    # npm의 deprecated 경고는 stderr로 쏟아진다 — 세션 컨텍스트를 오염시키므로
    # 로그로 받아두고 실패했을 때만 꼬리를 보여준다.
    local log
    log="$(mktemp)"
    echo "  · ${label}: npm ci …"
    if ! (cd "$dir" && npm ci --no-audit --no-fund) >"$log" 2>&1; then
        echo "  · ❌ ${label}: npm ci 실패" >&2
        tail -30 "$log" >&2
        return 1
    fi
    echo "$want" >"$stamp"
    echo "  · ${label}: 설치 완료 ($(grep -oE 'added [0-9]+ packages' "$log" | tail -1))"
    rm -f "$log"
}

echo "▶ 클라우드 세션 부트스트랩 (장애인 통합돌봄 PWA)"

install_deps "$ROOT" "root"
install_deps "$ROOT/functions" "functions"

# husky 배선 확인. npm ci가 prepare로 처리하지만, node_modules가 캐시에서 살아 돌아온
# 세션에서는 prepare가 돌지 않는다 — .git/config가 초기화된 경우 게이트가 꺼진다.
if [ "$(git config core.hooksPath || true)" != ".husky/_" ]; then
    echo "  · husky 훅 재배선 (core.hooksPath 미설정)"
    npx husky
fi
echo "  · 커밋·푸시 게이트 배선 확인: core.hooksPath=$(git config core.hooksPath)"

# Firestore Rules 테스트(다기관 격리의 유일한 자동 검증)는 에뮬레이터 JAR를 처음 실행할 때
# 내려받는다. 컨테이너 상태는 이 훅이 끝난 뒤 캐시되므로 여기서 미리 받아두면
# 이후 세션의 `npm run test:rules:ci`가 곧바로 뜬다. 네트워크 정책이 막을 수 있으니 비치명적.
# firebase-tools 는 버전 고정 devDependency 다 — 클라우드 이미지의 전역 `firebase` CLI 가
# 사라진 것이 2026-08-29 확인됐고(2026-08-04 검증 당시에는 있었다), 전역 CLI 에 기대면
# rules 변경 푸시가 "검증 실패"가 아니라 "명령 없음"으로 죽는다. npm ci 뒤에는
# node_modules/.bin/firebase 가 항상 있고, npm 스크립트(test:rules:ci)가 그걸 쓴다.
if npx --no-install firebase-tools setup:emulators:firestore >/dev/null 2>&1; then
    echo "  · Firestore 에뮬레이터 JAR 준비됨"
else
    echo "  · ⚠ 에뮬레이터 JAR 사전 다운로드 실패 — test:rules:ci 첫 실행 시 받는다"
fi

cat <<'EOS'
✅ 부트스트랩 완료. 이 환경에서 검증된 명령:
   npm run type-check · npm test · npm run build · npm run audit
   npm run test:rules:ci (Firestore 에뮬레이터) · (cd functions && npx tsc --noEmit && npm test)
ℹ️  배포는 클라우드에서 하지 않는다 — 자격증명이 없고, .agent/rules/deploy-guard.md 상 로컬 전용이다.
EOS
