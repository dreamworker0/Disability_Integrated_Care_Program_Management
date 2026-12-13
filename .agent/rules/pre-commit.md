# 검증 게이트 (세션 중 + Git 훅)

검증은 **세 층**이다: 편집 직후(Claude Code 훅) → 커밋(Husky) → 푸시(Husky). `.husky/`에는 훅이 **3개** 있다: `pre-commit`, `commit-msg`, `pre-push`.

## 0. 세션 중 — PostToolUse 훅 (`scripts/agent-hooks/post-edit-check.mjs`)

`.agent/agents.md` §2 는 "편집 직후 lint → tsc → … 자동 검증"을 선언하지만, 세션 중에는 그 실행이 **모델의 기억에만 의존**했다 — husky(커밋)·pre-push(푸시)와 달리 in-session 단계가 비어 있었다. `.claude/settings.json` 의 `PostToolUse` 훅이 그 빈칸을 결정적으로 메운다(2026-08-02 배선).

| 편집 파일 | 실행 |
|---|---|
| `.ts` `.tsx` `.js` `.jsx` `.mjs` `.cjs` | `eslint --max-warnings=0 --no-warn-ignored -- <file>` (약 3.4초 — 파일 이름이 명령으로 실행되지 않도록 셸 없이 `node node_modules/eslint/bin/eslint.js` 로 부른다) |
| `.agent/**` `CLAUDE.md` `AGENTS_SHARED.md` | `npm run check:agent-docs` (약 1.2초) |
| 그 외(`.md` `.json` `.css` 등) | 생략 |

- **플래그는 lint-staged(커밋 게이트)와 같아야 한다.** 핵심 규칙(`no-explicit-any` 등)은 2026-10 `'error'` 로 올렸지만 프리셋 기본값이 `'warn'` 인 규칙(`react-hooks/exhaustive-deps` 등)이 남아 있어, `--max-warnings=0` 이 없으면 eslint 가 0 으로 끝나 **세션 중 게이트가 커밋 게이트보다 약해진다** — 결국 커밋 시점에야 알게 된다. (배선 시 레포 전체 경고 0건을 확인하고 켰다.)
- 실패 시에만 stderr 로 요약 + `exit 2` → Claude 에게 피드백되어 자동 수정을 유도한다. 성공하면 침묵한다.
- 도구 오류를 검증 실패로 보고하지 않는다: 저장소 밖 경로·**존재하지 않는 경로**는 통과시킨다(없는 파일을 넘기면 eslint 가 "No files matching the pattern" 으로 죽는다).
- **`functions/` 도 이 훅이 검사한다**(2026-08-29 배선). 그전까지는 eslint `globalIgnores` 대상이라 Cloud Functions 편집의 자동 방어선이 pre-push 의 `functions tsc + Jest` 뿐이었다. 이제 `eslint.config.js` 의 `functions/**/*.ts` 블록이 Node 전역과 브라우저 전용 규칙 해제(`no-restricted-globals` 등 — useConfirm/useToast 대안이 서버에 없다)를 적용한다. 산출물(`functions/lib`)과 prebuild 복사본(`faqData.ts`)은 계속 무시한다.
- 타입 검사는 일부러 넣지 않았다 — 전체 `tsc` 는 수십 초라 편집마다 돌릴 수 없다. 그 층은 pre-commit(`type-check`)·pre-push(`type-check:tests` 등)이 담당한다.

## 1. pre-commit — 검증 범위 (`.husky/pre-commit` 실제 내용 기준)

```
커밋 시도
   │
   ▼
1. npm run type-check        ← tsc --noEmit (전체 프론트엔드)
2. npm run check:agent-docs  ← 에이전트 문서/스킬 동기화 검사 (scripts/check-agent-docs.ts)
3. npx lint-staged           ← 스테이징된 *.{ts,tsx,js,jsx}만:
      ├── eslint --fix --max-warnings=0 --no-warn-ignored
      └── vitest related --run  (변경 파일 관련 테스트만)
```

> 빌드(`npm run build`)는 속도를 위해 커밋 훅에서는 실행하지 않는다 — pre-push가 담당한다.
> 문서 드리프트는 훅의 `check:agent-docs`가 로컬에서 먼저 잡고, `ci.yml`이 CI에서 한 번 더 돈다.

## 2. commit-msg / pre-push (`.husky/` 실제 내용 기준)

| 훅 | 실행 내용 | 의미 |
|----|----------|------|
| `commit-msg` | `npx --no -- commitlint --edit "$1"` | 커밋 메시지를 Conventional Commits 형식으로 강제 (`commitlint.config.js` — `@commitlint/config-conventional`). `feat(scope): ...`, `fix: ...` 등. 제목 첫 글자는 **소문자**여야 한다(`subject-case`) |
| `pre-push` | 타입 검사(항상) → **변경 경로별 선택 실행**: 빌드+audit / 단위 테스트 / functions tsc+Jest / Rules 에뮬레이터 | **푸시 전 마지막 로컬 테스트 게이트** — `ci.yml`이 상위집합을 CI에서 재실행하고, master 머지는 배포로 이어진다(ADR-0006). 실패 시 푸시 중단 |

### pre-push 의 경로별 선택 실행

`ci.yml`이 CI에서 상위집합을 재실행하지만, 여기서 먼저 잡아야 CI 왕복(약 8분)을 아낀다. 셋을 무조건 다 돌리면 푸시마다 6분이라 `--no-verify`로
우회하게 되므로, `ci.yml`의 `paths-ignore`처럼 변경 경로에 해당하는 것만 돌린다. **생략은 항상 로그에 남는다** — 생략분은 CI가 잡는다.

| 변경 경로 | 실행되는 검증 |
|---|---|
| (항상) | `npm run type-check` — 프론트 전용 |
| `src/` `tests/` `vitest.config` `tsconfig.test.json` `package*.json` | `npm run type-check:tests` — 테스트 코드 타입 검사(수초) |
| `src/` `public/` `scripts/` `index.html` `package*.json` `vite.config` `tsconfig` | `npm run build` + `npm run audit` |
| `src/` `tests/`(rules 제외) `scripts/` `vitest.config` `package*.json` | `npm run test:verified` — 전체 단위 테스트 + 수집된 파일이 전부 실행됐는지 확인(누락 시 실패) |
| `functions/` | `cd functions && npx tsc --noEmit` + `npm test` — 11스위트·69테스트 |
| `e2e/` | `npm run type-check:e2e` — E2E 실행은 너무 느려 제외, 타입만 검사(수초) |
| `scripts/` | `npm run type-check:scripts` — 관리 스크립트는 자동 실행이 불가능하니 타입이 유일한 방어선이다 |
| `firestore.rules` `storage.rules` `tests/firestore-rules/` | `npm run test:rules:ci` — 에뮬레이터 포함 약 90초. Java·`node_modules/.bin/firebase`가 없으면 원인을 출력하고 실패한다. 이 단계만 건너뛰려면 `PREPUSH_SKIP_RULES=1 git push` (`--no-verify` 금지 — 다른 게이트까지 전부 건너뛴다) |

- **전체 강제**: `PREPUSH_FULL=1 sh .husky/pre-push` (약 4분). master 반영(=배포, ADR-0006) 직전에 돌릴 것 — 선택 실행은 전체를 보장하지 않는다.
- upstream 브랜치가 없으면 변경 범위를 특정할 수 없어 **전체를 실행**한다(보수적 기본값).
- **단위 스위트 flakiness는 2026-08-01에 해소했다** — `vitest.config.js`의 `maxWorkers: '50%'`. 그 전에는 워커 수 무제한이라 jsdom 워커 기동이 밀려 `Timeout waiting for worker to respond` → `Failed to start threads worker`로 일부 파일이 시작조차 못 했다(16코어 실측: 4회 중 2회 실패, 62→47파일). 제한 후 5회 연속 통과하며 오히려 빨라졌다(110~162초 → 69~87초). 2026-09-25 Windows 로컬에서 재발(83→79파일)해, 이제 게이트는 `npm run test:verified`로 **누락 파일이 있으면 실패**한다(`scripts/lib/testFileCount.ts`). 2026-10-15부터는 실패한 테스트 없이 **누락만 있으면 한 번 재실행**한다(커버리지 실행은 전체, 아니면 누락 파일만) — 당시 로컬 PC가 self-hosted 러너를 겸해(2026-12-06 리포 공개와 함께 제거 — do-not-reintroduce R18), 러너의 WSL 작업과 겹칠 때 메모리 부족으로 매번 다른 파일 몇 개가 빠지고 재실행하면 통과했다. 진짜 실패는 재실행하지 않는다. `maxWorkers` 8→4는 실측상 기동 실패를 줄인다는 근거 없이 1.5~1.7배 느려져 기각했다 — 재실행 후에도 빠지면 값을 낮추기 전에 메모리 여유부터 본다.
- 2026-08-02 에 `useUserSync.test.ts` 하나가 12.4초 타임아웃으로 실패한 적이 있다(단발, 이후 재현 안 됨). **코드 경로에는 설명이 없다** — mock 이 전부 즉시 resolve 되고, 가장 긴 실제 지연 사슬(재시도 1s+2s → 강제복구)이 3초라 5초 기본 타임아웃에 닿지 않는다. 위 워커 기동 지연과 같은 계열(스레드 응답 지연이 그때 실행 중이던 테스트에 귀속)로 본다. `testTimeout` 을 올리는 것은 증상 은폐이므로 하지 않는다 — **재발하면 `maxWorkers` 를 더 낮추는 쪽으로 대응한다.** (조사 과정에서 별개의 실제 버그를 찾아 고쳤다: 언마운트 후 등록되는 좀비 재시도 타이머 — `.agent/skills/handle-firebase-auth-stability/SKILL.md` 참고.)
- ⚠️ 루트 `type-check`의 tsconfig는 `include: ["src"]` + `exclude: ["node_modules","dist","functions","src/__tests__"]`이다. 즉 **다음은 루트 타입 검사 대상이 아니다**:
  | 디렉터리 | TS 파일 | 상태 |
  |---|---|---|
  | `functions/` | — | ✅ 자체 `tsc --noEmit` (pre-push) |
  | `e2e/` | 34 | ✅ `e2e/tsconfig.json` + `npm run type-check:e2e` (2026-08-02 추가, 당시 에러 0건) |
  | `scripts/` | 31 | ✅ `scripts/tsconfig.json` + `npm run type-check:scripts` (2026-08-02 추가, 에러 32건 정리 후 0건) |
  | `tests/` | 9 | ✅ `tsconfig.test.json` + `npm run type-check:tests` (2026-08-02 추가) |
  | `src/__tests__/` | 65 | ✅ 같은 설정 — 루트 tsconfig `exclude` 에 남아 있지만 테스트 전용 프로젝트가 덮는다 |

- ⚠️ **테스트 코드도 타입 검사가 필요하다.** Vitest 는 esbuild 로 타입을 지우고 실행하므로 **전부 초록이어도 타입 오류는 그대로 남는다.** 2026-08-02 에 `tsconfig.test.json` 을 켜자 8건이 나왔고, 성격이 서로 달랐다:
  | 유형 | 실제 위험 |
  |---|---|
  | 정본 리네임 누락(`usedHours` → `totalMinutes`) | **높음** — ADR-0003 리네임 때 갱신되지 않은 픽스처. 테스트는 통과했지만 검증 대상이 더 이상 존재하지 않는 형상이었다 |
  | 픽스처가 실제 타입과 불일치(`orgId`↔`organizationId`, `gender: 'M'`↔`'남'`) | **높음** — 실데이터로는 절대 나올 수 없는 형상으로 컴포넌트를 렌더해 "통과"시키고 있었다 |
  | mock 팩토리 시그니처 불일치 | 중간 — 실제 모듈과 형상이 어긋나도 런타임까지 안 잡힌다 |
  | 타입 미제공 패키지(`jest-axe`) | 낮음 — `src/__tests__/types/*.d.ts` 에 사용 표면만 선언(`scripts/types/madge.d.ts` 선례) |

- ⚠️ **`scripts/` 의 타입 에러는 위생 문제가 아니었다.** 32건 중 25건이 firebase-admin 14 + ESM 에서 사라진 구 네임스페이스 API(`admin.firestore()`·`admin.apps`·`admin.auth()`) 사용이었고, 런타임에 전부 `undefined` 라 `db-export`·`db-seed` 등이 **실행 즉시 TypeError 로 죽고 있었다**. 관리 스크립트는 어떤 게이트에서도 실제 실행되지 않으므로 타입 검사가 사실상 유일한 방어선이다.
- `npm run audit`은 **차단 게이트**다(2026-08-02 전환). 판정은 운영/개발을 나눈다:
  - **운영 의존성(`--omit=dev`)의 Critical·High → exit 1.** 프로덕션에 실제로 나가는 코드다.
  - 개발 전용 High → 경고만. 빌드 체인이라 런타임 노출이 없고, 여기서 막으면 남의 도구 CVE 하나로 모든 푸시가 멈춘다.
  - `scripts/security-audit.ts`의 `ALLOWLIST`에 **근거와 검토일을 적은 항목**만 차단에서 빠진다. 더 이상 걸리지 않는 예외는 "제거할 것"으로 스스로 보고한다(allowlist 부패 방지).
  - 예외 추가는 "도달 불가능함"을 코드로 확인한 뒤에만 한다 — `ci.yml`도 같은 스크립트를 쓰므로 여기서 통과시킨 것은 CI에서도 통과된다.

> `--no-verify`로 우회하지 않는다. 여기서 막히지 않은 것은 어디서도 막히지 않는다.

## 3. `/git` 워크플로우와의 관계

| 검증 | 프리커밋 훅 | `/git` 워크플로우 |
|------|------------|-------------------|
| ESLint | ✅ 스테이징 파일만 | ✅ 전체 프로젝트 |
| TypeScript | ✅ 전체 type-check | ✅ (동일) |
| 관련 테스트 | ✅ `vitest related` | — |
| Build | ❌ (속도 위해 생략) | ✅ 전체 빌드 |
| Push | ❌ | ✅ |

## 3. 설치 상태

- **Husky**: `.husky/pre-commit` 파일로 관리 (`npm run prepare`로 재설치)
- **lint-staged**: `package.json`의 `lint-staged` 설정으로 관리
- **설치/재설치**: `/pre-commit` 워크플로우 참고
- `--no-verify`로 훅을 건너뛰지 않는다 (훅 실패 시 원인을 고친다)
