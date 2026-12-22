# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

> **First, read [AGENTS_SHARED.md](AGENTS_SHARED.md)** — cross-agent shared rules (prohibitions S1–S8, tech stack, data patterns) that apply to both Antigravity and Claude Code.
> **Then, read [.agent/agents.md](.agent/agents.md)** — the project's agent constitution (D1~D20 prohibitions and conflict-resolution priority). It is the authoritative entry point; this file is a quick orientation that links into it.
> **Before restoring "missing" code or re-adding a library, check [.agent/rules/do-not-reintroduce.md](.agent/rules/do-not-reintroduce.md)** — things deliberately removed after real incidents (R1~R19).

## Project

장애인 통합돌봄 프로그램 관리 PWA — multi-tenant web app for social welfare organizations to manage disability activity support records, weekly/monthly plans, OCR-driven org verification, and Kakao alimtalk/FCM notifications. Frontend is Vite + React 19 + TS; backend is Firebase (Firestore, Auth, Cloud Functions ESM on Node 24, Storage, Hosting).

## Commands

Run from repo root unless noted. Node 24 is required (`fnm use 24`).

| Command | Purpose |
|---|---|
| `npm run dev` | Vite dev server at localhost:5173 |
| `npm run build` | Production web build (pre: `generate-sw-config.ts`; post: `check-bundle-size.ts`). Web PWA only — Capacitor is no longer copied here |
| `npm run cap:sync` | Build, then `cap sync` into `android/`·`ios/` — only when reviving the native wrappers (no app-store release is planned; the web PWA is the product) |
| `npm run lint` | ESLint (flat config in `eslint.config.js`) with `--max-warnings=0`, so warnings fail it too (this is what CI runs); enforces `no-explicit-any` and `no-restricted-globals` for `alert`/`confirm`/`prompt` |
| `npm run type-check` | `tsc --noEmit` (root — `src` only) |
| `npm run type-check:tests` | `tsc --noEmit -p tsconfig.test.json` — `src/__tests__` + `tests/` (outside the root project) |
| `npm test` | Vitest unit tests (jsdom) |
| `npm run test:verified` | Full unit run that also fails if any collected test file did not run (what pre-push and CI use; append `-- --coverage` for the CI gate) |
| `npm run test:e2e` | Playwright (mock 인증, 비로그인 화면 위주) |
| `npm run test:e2e:emulator` | Playwright + Firebase Auth/Firestore 에뮬레이터 — 실제 인증·rules·실데이터 플로우 (`e2e/emulator/README.md` 참고) |
| `npm run test:rules` | Firestore security rules unit tests (`npm run test:rules:ci` wraps in emulator) |
| `npm run check:agent-docs` | Agent docs/skills sync check (also runs in CI + pre-commit) — keeps `.agent/`·CLAUDE.md·skill tables aligned with disk |
| `npm run validate:deploy-env` | Pre-deploy env validation — reads `.env`/`.env.local` **and `functions/.env`** (the local split that `ENV_FILE` is the union of) and `exit 1`s on missing/malformed values, mismatch with the committed `firebase-messaging-sw.js`, or the same key differing between files. Needs filled env files, so it fails by design in cloud sessions |
| `npm run verify:invoker-bindings` | Post-`--only functions` check that Cloud Run `allUsers`/`run.invoker` bindings match policy, both directions (needs GCP credentials — unavailable in cloud sessions) |
| `npm run audit` / `health` / `db-export` / `db-seed` | Custom `tsx scripts/*.ts` utilities |
| `cd functions && npm test` | Jest (ts-jest) for Cloud Functions; emulator tests (`*.emulator.test.ts`) run separately via `npm run test:emulator` under auth+firestore emulators — `npx firebase-tools emulators:exec --only auth,firestore --project demo-vehicle-log "npm --prefix functions run test:emulator"`. CI runs them (`ci.yml` "Functions emulator tests"); pre-push does not |
| `cd functions && npm run build` | Compile Functions TS → `functions/lib/` (also copies `src/lib/faqData.ts` into functions tree) |
| `firebase deploy` / `--only functions` / `--only firestore:rules,storage` | Deploy |

Single test: `npx vitest run path/to/file.test.ts` (frontend) or `cd functions && npx jest path/to/file.test.ts` (backend).

## Verification gates

Verification runs in **three layers**: post-edit → commit → push. `ci.yml` then re-runs a superset in CI, and a `master` merge deploys (see **Deploy & CI/CD** below).

### Layer 1 — post-edit (`PostToolUse` hook)

A `PostToolUse` hook in `.claude/settings.json` runs `scripts/agent-hooks/post-edit-check.mjs` after every Edit/Write — `npx eslint --max-warnings=0 --no-warn-ignored <file>` for JS/TS, `npm run check:agent-docs` for `.agent/**`/`CLAUDE.md`/`AGENTS_SHARED.md`, silent on success and `exit 2` with the output on failure.

- The flags must match lint-staged: the key rules (`no-explicit-any`, `no-unused-vars`, and the two `jsx-a11y` click/interaction rules) were promoted to `'error'` in 2026-10, but preset rules such as `react-hooks/exhaustive-deps` are still `'warn'`, so without `--max-warnings=0` the in-session gate would be weaker than the commit gate.
- `functions/` is covered too (wired 2026-08-29): `eslint.config.js` has a `functions/**/*.ts` block that adds Node globals and turns off the browser-only rules (`no-restricted-globals` and friends — there is no `useConfirm`/`useToast` on the server), while still ignoring build output (`functions/lib`) and the prebuild copy of `faqData.ts`.

### Layer 2 — commit (`.husky/pre-commit`, `.husky/commit-msg`)

Three gates: `npm run type-check` → `npm run check:agent-docs` → lint-staged (ESLint --fix + `vitest related --run` on staged JS/TS). Full build is NOT in the hook. `.husky/commit-msg` runs commitlint.

### Layer 3 — push (`.husky/pre-push`)

**The last local test gate before a push** (`ci.yml` re-runs a superset in CI, and a `master` merge deploys — see ADR-0006 below): it always type-checks, then runs build + audit, unit tests, `functions/` tsc + Jest, and the Firestore Rules emulator suite **selectively by changed path** (like `ci.yml`'s `paths-ignore`), logging every skip.

- Docs-only pushes finish in seconds; a full run is ~4 min. Force everything with `PREPUSH_FULL=1 sh .husky/pre-push` — worth doing before a deploy.
- The Rules step first checks for Java and `node_modules/.bin/firebase` and names what is missing (a missing tool used to fail as "command not found", read as a test failure, and got bypassed with `--no-verify`, which skips **every** gate). To skip only that step, use `PREPUSH_SKIP_RULES=1 git push`; the PR's CI Rules job still runs the suite before merge.
- Root `type-check` excludes `functions/` (tsconfig `include: ["src"]`), so functions get their own `tsc --noEmit` in the hook.

### Cloud (web) session bootstrap

**Cloud sessions need a bootstrap before any of these layers exist**: the container starts from a fresh clone with no `node_modules`, and husky wires `core.hooksPath` from `npm ci`'s `prepare` — so before install the commit/push gates are **silently absent**, which reads as a pass rather than a failure.

A `SessionStart` hook (`.claude/hooks/session-start.sh`, remote-only via `CLAUDE_CODE_REMOTE`) installs root + `functions/` deps (`package-lock` hash stamped in `node_modules`, so it no-ops on a cached container and never mutates the lockfile the way `npm install` would), asserts `core.hooksPath`, and pre-downloads the Firestore emulator JAR. It runs **synchronously** — a slower session start beats an agent running tests against a half-installed tree.

Every gate is verified to pass in that environment (2026-08-04): type-check, the full unit suite, build + audit, the Rules emulator suite, functions tsc + Jest. Java 21 was present then, but firebase-tools 16 needs Java 25 or newer to run the emulators (CI uses 25). Also, the global `firebase` CLI is **not** guaranteed — it had vanished from the cloud image by 2026-08-29, which silently disarmed the Rules gate ("command not found", not a test failure). `firebase-tools` is therefore pinned as a root devDependency; `test:rules:ci` resolves it from `node_modules/.bin`, so local, cloud, and CI all run the same pinned CLI.

### Test-suite and type-check traps

- The unit suite pins `maxWorkers: '50%'` in `vitest.config.js` — unbounded workers made jsdom worker startup time out on a 16-core machine, silently dropping 15 of the test files (fixed 2026-08-01; it also got faster). It recurred on a Windows machine on 2026-09-25 (83→79 files), so the gates (pre-push and `ci.yml`) now run `npm run test:verified`: it collects the expected files with `vitest list --filesOnly` and **fails when any of them did not run** (`scripts/lib/testFileCount.ts`). Since 2026-10-15 it first **retries once** when files are missing but no test failed (coverage runs retry the whole suite, otherwise just the missing files) — the local PC then doubled as the self-hosted CI runner (removed 2026-12-06 when the repo went public — do-not-reintroduce R18), and while the runner's WSL jobs ran, memory pressure kept dropping a few different files per run that passed on rerun. A real test failure is never retried. Lowering `maxWorkers` 8→4 was measured and rejected: no fewer startup failures, every run 1.5–1.7× slower. If a run still fails after its retry, check free memory before touching `maxWorkers`.
- `scripts/`, `e2e/`, and test code have their own tsconfigs (`npm run type-check:scripts` / `:e2e` / `:tests`) since the root one only covers `src` and explicitly excludes `src/__tests__`.
- **Vitest strips types with esbuild, so a green suite proves nothing about test-code types** — `tsconfig.test.json` (added 2026-08-02) covers `src/__tests__` + `tests/`; enabling it surfaced fixtures that no longer matched the real schema (`orgId` where the type wants `organizationId`, a field renamed out from under a fixture) yet still passed.

### Admin scripts (`scripts/`)

- Admin scripts must initialize firebase-admin through `scripts/lib/adminApp.ts` — it pins `projectId` and aborts when `GOOGLE_APPLICATION_CREDENTIALS` points at a different project. This is enforced by a test (`scripts/lib/__tests__/adminApp.test.ts` — "초기화 경로 위생"): any `scripts/*.ts` importing `firebase-admin/app` must call `initAdminApp()` or pin `FIRESTORE_EMULATOR_HOST` itself (as `seed-db.ts` does). Taking `projectId` from `FIREBASE_PROJECT_ID` alone is **not** sufficient — it proves a name was typed, not that the credential belongs to that project.
- Scripts that dump production docs to disk must have their output directory in `.gitignore` (`seeds/`, `backups/`).
- They must also use the **modular** admin API (`firebase-admin/app`, `/firestore`, `/auth`); the legacy namespace (`admin.firestore()`, `admin.apps`) does not exist at runtime under firebase-admin 14 + ESM.

## Deploy & CI/CD

### `master` merges ship to production (ADR-0006)

**`master` merges now deploy to production through GitHub Actions — "pushed ≠ deployed" is no longer true** (ADR-0006 completed 2026-08-08; the earlier "backup remote, Actions disabled" description is obsolete).

- `ci.yml` runs on every PR and master push and is a superset of the local pre-push gate (adds lint, the coverage thresholds as a real gate, E2E + authed E2E on master push, bundle size).
- `deploy.yml` then runs on CI success and ships hosting + functions + Firestore rules + indexes, plus Storage rules in a separate step (added 2026-09-26 — before that `storage.rules` was never deployed by CI, and the Rules test suite never exercised it either), with the least-privilege `github-deploy@` service account; it also supports `workflow_dispatch` with a `scope` input (`all`/`hosting`/`functions-rules-indexes`) for narrow manual deploys, gated by a typed project-ID confirmation and a check that the target commit has a green CI run.
- There is no PR preview workflow: `preview.yml` was removed on 2026-12-22 (it had only been disabled in the Actions UI). Do not re-add one that targets the production project — it publishes a publicly reachable preview channel on every PR.
- `.github/workflows/*` came from the fork but is now the live deploy path — do not describe it as dormant.
- Local `firebase deploy` still works and remains the fallback. Cloud-migration plan for enabling Actions: `docs/decisions/0006-cloud-migration-deploy-leg.md`.

Operational procedures live in `OPERATIONS.md` §0 (how a deploy goes out, how to read its status, narrow manual deploys) and `ROLLBACK.md` (rolling back).

### Deploy traps worth carrying forward

- gate's old `git diff HEAD^ HEAD` change-filter silently skipped the deploy after a **rebase** merge (green run, nothing shipped — the filter was removed).
- The functions run as the **Compute Engine** default service account (`{number}-compute@developer`, all 37 functions as measured on 2026-12-22), but the 2026-08-08 deploy failed asking for `iam.serviceAccounts.ActAs` on the **App Engine** default (`{project}@appspot`). Look at the Compute account for runtime permission problems and keep the deploy account's `iam.serviceAccountUser` binding on both. That binding is invisible on the project IAM page, so a project-IAM review cannot substitute for actually attempting a deploy.
- `upstream` (the weekly-activity repo this was forked from) and `after-school` both have push deliberately disabled (`DISABLED_PUSH_TO_...`).
- The rollback rule that matters: **a local CLI rollback is temporary**, because `master` is what CI/CD deploys from — the next `master` push re-ships the bad code, so mitigate immediately (Console/CLI) and then revert `master` to make it stick. Local `npm run build` + `npx firebase-tools deploy --only hosting,firestore:indexes --project disability-integrated-care` (and `--only functions`) still works as the emergency fallback (see `.agent/rules/deploy-guard.md`).

### Never build a deploy artifact in a cloud session

`npm run build` bakes the building machine's `VITE_FIREBASE_*` into the bundle, and the cloud environment was found carrying a *different* Firebase project's config at the environment level (2026-08-04: the sibling project this repo was forked from), which one build silently wrote into the tracked `public/firebase-messaging-sw.js`.

prebuild's `scripts/generate-sw-config.ts` now refuses to overwrite that generated-but-tracked file when the env's projectId ≠ `disability-integrated-care`, the config is empty (a fresh machine with no `.env.local` used to blank it), **or** a required value is present but malformed — see `scripts/lib/swConfigGuard.ts`. That third check was added after the first two let the same accident through in a different syntax (2026-08-04): the cloud env's `VITE_FIREBASE_API_KEY` was a 42-char *truncated* key ending in a literal `...` (the console's ellipsis got copied along with it), and since projectId matched and all six keys were non-empty the guard happily wrote it into the tracked file. So the guard also rejects any required value ending in `...`/`…` and any API key that isn't `AIza`+35 chars (39 total); a false positive there is a preserve-and-warn, never a build failure. **A skip warning in the build log means that build must not be deployed.**

Those value-hygiene checks live in `scripts/lib/firebaseEnvChecks.ts` because the **deploy** path must apply the same standard with a different policy — `npm run validate:deploy-env` (`scripts/lib/deployEnvGuard.ts`) exits 1 instead of preserving, and additionally requires `.env` to match the committed `firebase-messaging-sw.js`, which prebuild cannot catch (a CI runner regenerates that file and throws it away, so a stale committed copy still builds green and ships a bundle and an FCM service worker pointing at different configs). It replaced `deploy.yml`'s inline non-empty-only check, which the 42-char truncated key sailed through — the same class of failure as the 2026-06-10 outage in ADR-0001.

It reads **both** the root `.env` and `functions/.env`: locally those hold the frontend and backend halves separately, while in CI `ENV_FILE` builds both files from one secret, so `ENV_FILE` is their union and validating only the root gave a false "ALIMTALK_PROXY_URL 없음" on a perfectly good setup (found 2026-08-05 on the maintainer's machine). Since one secret must satisfy both files, it also fails when the two disagree on a key's value.

### Cloud Run invoker bindings

**After any `--only functions` deploy, re-verify Cloud Run invoker bindings** with `npm run verify:invoker-bindings` — gen2 functions are Cloud Run services, and browser-facing ones (callable + CORS HTTP) need `allUsers`/`roles/run.invoker` or Cloud Run 403s before the container runs, which surfaces in the browser as a **CORS error** (symptom and cause diverge, so it burns diagnosis time). `deploy.yml` runs this right after the functions deploy (ADR-0006).

The check reads Cloud Run v2 IAM and compares both directions against `PUBLIC_INVOKER_FUNCTIONS` in `scripts/lib/publicInvokerPolicy.ts` — missing binding on a public function is an outage, and a binding on a trigger/scheduler is unintended exposure. That list is explicit rather than inferred so adding a callable forces a decision about whether it should be public; a test derives the kinds from `functions/src/index.ts` and fails on drift. Deriving it surfaced three traps worth knowing: per-file grep is wrong (one file can define several functions — bind the *exported symbol* to its definition), `holidayProxy` needs one level of factory resolution (`createAuthenticatedProxy` returns `onRequest`), and gen1 (`firebase-functions/v1`) functions are not Cloud Run services at all. There are none left: gen1 does not support the `nodejs24` runtime, and the runtime is per codebase, so the 2026-12-08 Node 24 move replaced the gen1 `onUserDelete` auth trigger with the daily `anonymizeDeletedAuthUsers` scheduler (gen2 has no account-deletion trigger) — a test fails if a gen1 function comes back. Anything the deriver cannot resolve fails loudly instead of defaulting to "private".

## Architecture

### Three roles, one codebase
RBAC is the central design constraint (`.agent/rules/role-based-access.md`):
- `superAdmin` — platform owner; org approval/management
- `admin` — org manager; org's beneficiaries, staff, plans, records, settings
- `employee` (활동지원사) — works through their **class (반)** assignments: the monthly `classMatchings.staffIds` decide which beneficiaries show up, and staff in the same class see each other's records (co-assignment is the normal workflow). This is a **UI scope, not a security boundary** — `firestore.rules` lets any org member read the org's `beneficiaries`/`activityRecords`/`beneficiaryMonthlyActivities`. `beneficiaries.assignedStaffUids` is never populated in production (no UI writes it), so it cannot back a rule; per-beneficiary rules would need the class assignment denormalized onto those docs first. Admins can also delegate admin menus to employees (`employeeMenuPermissions`)

UI lives in `src/components/{superAdmin,admin,employee,common,auth}/`. Role gating is enforced **twice**: conditionally in React via `useAuth`, AND again in `firestore.rules` + every Cloud Function. Never rely on hidden UI for security.

### Multi-tenant data isolation
Every org-scoped Firestore doc carries an org-isolation field — but the **field name differs by collection**: `orgId` for most collections (`activityRecords`, `activityPlans`, `beneficiaries`, `programs`, `groups`, `voucherPayments`, …) and `organizationId` for a few (`users`, `classMatchings`, `notifications`, `feedbacks`); `organizations` itself has no such field (the doc ID *is* the org ID, and its settings subcollections are isolated by path). Check `.agent/rules/coding-conventions.md` §3.3 for the mapping before writing a query. The source of truth is `ORG_ISOLATION_FIELDS` in `scripts/lib/orgIsolationPolicy.ts`; its test fails when `firestore.rules`, the org-purge constants in `functions/src/utils/purgeOrganization.ts`, or the doc tables drift from it — so a new collection in the rules must be added there (and to the purge lists) too. A second test (`orgIsolationQuerySites.test.ts`) traces every `where('orgId' | 'organizationId', …)` in `src`, `functions/src` and `scripts` back to its collection and fails on a field mismatch — the main automated guard for Admin SDK code, which bypasses the rules and silently returns nothing on a wrong field. Pass collection names as literals or `const`s; a generic helper that takes the collection as a parameter must be registered in `UNRESOLVED_QUERY_SITES` (`scripts/lib/orgIsolationQuerySites.ts`). All CRUD helpers in `src/lib/firestore/*.ts` take the org ID as their first parameter (named `orgId`). `firestore.rules` enforces this via Custom Claims(`request.auth.token.orgId/role`) 기반 helpers — `isOrgMember(orgId)` / `isOrgAdmin(orgId)` / `isSuperAdmin()` / `canWriteMenu(orgId, menuKey)`; `orgFieldUnchanged()` keeps the org-isolation field immutable on update (see `.agent/rules/firestore-rules.md`). There is **no** superAdmin wildcard rule — include `isSuperAdmin()` explicitly where intended. When adding a collection: write the rule with these helpers, **never** put subcollection rules at the top level — nest them inside the parent `match` block and use the parent wildcard as the orgId.

### Data flow
- React components consume **custom hooks** in `src/hooks/` (domain folders for complex features: `activityRecord/`, `auth/`, `firestore/`, `monthlyActivityReport/`, `programManager/`, `serviceDashboard/`).
- Hooks call **domain CRUD functions** in `src/lib/firestore/{domain}.ts` (re-exported from `src/lib/firestore/index.ts`). Components should not call Firestore directly except for a one-shot `getDoc`.
- Real-time subscriptions use `onSnapshot`; the `useEffect` must return its `unsubscribe`.
- Denormalize across docs (e.g. names alongside IDs) to avoid client-side joins; keep denormalized fields in sync on update.

### Validation & error resilience (AI_RULES.md — strict)
- **Never** bind Firestore/API data with `as` casts or bare `schema.parse()`. Use `schema.safeParse()` or `.catch()` fallbacks on the Zod schema so render never crashes on malformed data. Schemas live in `src/schemas/`.
- **Never** auto-redirect or `signOut()` on `permission-denied` / 401 / 403. First try `auth.currentUser.getIdToken(true)` to refresh; otherwise surface a toast with an explicit user action. See `.agent/skills/handle-firebase-auth-stability/SKILL.md`.

### State management
- **Zustand v5** (`^5.0.12`) for global UI state only (theme, sidebar, toast, modal). Domain data stays in hooks + Firestore.
- Always use individual selectors or `useShallow` — never destructure the entire store (`const { a, b } = useStore()` is banned).
- `persist` middleware requires `version` + `migrate` for offline cache stores.
- Full guide: `.agent/rules/state-management.md`, optimization: `.agent/skills/zustand-store-optimization/SKILL.md`.

### UI conventions
- **Toasts**: In React components, use `useToast()` hook. Outside the React tree (`src/lib/` utilities, async callbacks), use `src/lib/toast.ts`: `import { toast } from '../lib/toast'; toast.success('msg');` — it feeds the same `useToastStore`. **Never `react-hot-toast`** (ESLint-banned): its `<Toaster />` was never mounted, so its toasts never rendered (do-not-reintroduce R17).
- **Confirms**: `useConfirm()` hook → `await confirm({ message, title, confirmColor })`. `window.alert/confirm/prompt` are ESLint-banned.
- TailwindCSS **v4** (`@tailwindcss/vite`; CSS-first config — `@import "tailwindcss"` + `@theme` in `src/index.css`, no tailwind.config file). v4 emits `oklch()` palette colors. Print/PDF output is **native browser print** (`window.print()`) via `PrintViewShell.tsx` (A4 `@page` + print-only CSS), not DOM capture — the old html2canvas/html2pdf.js PDF-download path was removed 2026-06 (do not reintroduce; see `.agent/skills/add-print-view/SKILL.md`). Dark mode is system+user toggle (`useTheme`, `useForceLightMode` for landing/auth).
- PWA: two service workers — the app SW is built by `vite-plugin-pwa` (injectManifest, `src/sw.ts`); the FCM SW (`public/firebase-messaging-sw.js`) is generated at prebuild by `scripts/generate-sw-config.ts` (never edit the generated file).
- **Accessibility**: All interactive elements need `aria-label`/`role` attributes. This is a disability service app — accessibility is non-negotiable.

### Cloud Functions (`functions/src/`)
TypeScript ESM, `firebase-functions` v7 (2nd gen). Layout: `api/` (callable/HTTP), `triggers/` (Firestore triggers), `scheduler/` (scheduled), `utils/` (shared helpers, e.g. `sendNotification.ts`, `notifyNewApplication.ts`), `caching/`, `scripts/` (one-shot ops). `index.ts` only re-exports — keep business logic in dedicated modules.

Standard config: `region: "asia-northeast3"`, `cors: true` for HTTP, `timeZone: "Asia/Seoul"` + `retryCount: 0` for schedules. Bump `memory`/`timeoutSeconds` only for OCR/AI (512MiB/120s) or backup (1GiB/540s). For triggers that may rewrite their own doc, gate with a `syncSource` flag or before/after field comparison to avoid loops. For race-prone writes (e.g. duplicate reservations, mileage counters), use `db.runTransaction` and re-read inside the transaction.

Alimtalk: Kakao messages go through a Cafe24 PHP proxy → Aligo. Requires `ALIMTALK_PROXY_URL`, `ALIMTALK_PROXY_TOKEN`, `X-API-Token` header; template body must match the registered Aligo template character-for-character (LF newlines).

### Build entry points
`src/main.tsx` is the standard entry. `src/lightEntry.tsx` and `src/appEntry.tsx` exist for split entries (lighter bundle for landing vs full app) — check `vite.config.js` before changing entry behavior.

## Key references
- `.agent/rules/` — authoritative coding conventions (`coding-conventions.md`), Cloud Functions (`cloud-functions.md`), Firestore rules (`firestore-rules.md`), RBAC (`role-based-access.md`), **do-not-reintroduce (`do-not-reintroduce.md` — removed-for-a-reason list)**, deploy guard (`deploy-guard.md`), error handling, offline-first, PWA mobile-first, design system, state management, secure coding, pre-commit, monthly-activity-report.
- `.agent/skills/` — task playbooks. **Consult the relevant SKILL.md before non-trivial changes** in its area:

| Task | Skill path |
|------|------------|
| Add React component | `.agent/skills/add-component/SKILL.md` |
| Add custom hook | `.agent/skills/add-hook/SKILL.md` |
| Add Cloud Function | `.agent/skills/add-cloud-function/SKILL.md` |
| Rate limiting (Cloud Function) | `.agent/skills/add-rate-limiting/SKILL.md` |
| Modify Firestore schema | `.agent/skills/modify-firestore-schema/SKILL.md` |
| Add Firestore subcollection | `.agent/skills/handle-firestore-subcollection/SKILL.md` |
| Zod validation & safe parsing | `.agent/skills/advanced-zod-error-handling/SKILL.md` |
| Auth stability (zombie sessions) | `.agent/skills/handle-firebase-auth-stability/SKILL.md` |
| Excel export | `.agent/skills/add-export-feature/SKILL.md` |
| Print view (A4/PDF) | `.agent/skills/add-print-view/SKILL.md` |
| Dark mode audit | `.agent/skills/dark-mode-audit/SKILL.md` |
| Settings UI pattern | `.agent/skills/settings-ui/SKILL.md` |
| Data migration script | `.agent/skills/data-migration-script/SKILL.md` |
| Firestore query optimization | `.agent/skills/firestore-query-optimization/SKILL.md` |
| Zustand store optimization | `.agent/skills/zustand-store-optimization/SKILL.md` |
| Write tests (Vitest/Playwright) | `.agent/skills/write-test/SKILL.md` |
| Security audit (CSO mode) | `.agent/skills/security-audit/SKILL.md` |
| Kakao alimtalk template | `.agent/skills/add-alimtalk-template/SKILL.md` |
| Sentry & App Check filtering | `.agent/skills/handle-sentry-and-appcheck/SKILL.md` |
| Notifications (in-app + FCM push) | `.agent/skills/add-notification/SKILL.md` |
| Storage file upload | `.agent/skills/add-storage-upload/SKILL.md` |
| Landing/FAQ/release notes content | `.agent/skills/update-service-content/SKILL.md` |
| PWA feature addition | `.agent/skills/add-pwa-feature/SKILL.md` |
| Code cleanup checklist | `.agent/skills/cleanup/SKILL.md` |
| Deployment troubleshooting | `.agent/skills/troubleshoot-deployment/SKILL.md` |

- `AI_RULES.md` — the two non-negotiable safety rules (Zod-safe parsing, safe auth error handling).
- `README.md` — feature list, env var names, Cloud Functions catalogue.
- `OPERATIONS.md`, `ROLLBACK.md` — deploy/incident playbooks.
- `docs/decisions/` — 아키텍처 결정 기록(ADR)과 알려진 부채(코드만으로는 안 보이는 배경·미완 마이그레이션·평행 경로 등).
