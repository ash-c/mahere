> Approved on 2026-12-16. This plan is frozen as the approved baseline; see [docs/status.md](../status.md) for current progress and any later changes.

# Mahere: Core — Playwright and axe end-to-end tests

Add end-to-end browser and accessibility testing to Mahere using `@playwright/test` and `@axe-core/playwright` against the local `npm run dev` stack (`@netlify/vite-plugin` + emulated Functions and DB), wire a dev-only OTP file hook for deterministic sign-in, and add a non-required `e2e` job to GitHub Actions CI.

## Setup and rules

- **Prerequisite:** Plan [06-core-ui](06-core-ui.md) is merged to `main` so the sign-in flow, `/app` dashboard, `/app/settings`, `/app/projects/$key` board, and `/app/projects/$key/items/$number` detail pages exist.
- Clone `ash-c/mahere` next to `ash-c/home-repo`. Read `AGENTS.md`, `docs/status.md`, `.github/workflows/ci.yml`, `eslint.config.js`, and `vitest.config.ts` first.
- Use Node 24 as given in `.nvmrc` (`>= 24.15`), and npm with the committed `package-lock.json`.
- Branch: `core/e2e`. Open one PR against `main`. Don't merge; Ash approves (CI job `check` must be green).
- Every new dependency (`@playwright/test`, `@axe-core/playwright`) is pinned to an exact version published at least 7 days earlier (`npm view <pkg>@<version> time --json`) and listed with its publish date in the PR body.
- Security rule: the e2e OTP file hook must be strictly dev-only and **never** reachable in production (`MAHERE_ENV === 'production'`).

## Decisions (Ash, 2026-12-16)

| Topic | Decision |
| --- | --- |
| E2e runner and a11y | `@playwright/test` + `@axe-core/playwright` (exact pins, >= 7 days old), Chromium, running against `npm run dev` locally and in CI |
| E2e auth | Env-gated dev sender: when `MAHERE_E2E_OTP_FILE` is set (and not in production), `netlify/functions/api.ts` writes the latest OTP code to that file; Playwright global setup signs in through the UI and saves `storageState` |
| Axe threshold | Zero `serious` or `critical` accessibility violations on tested pages |
| CI integration | Add a new `e2e` job in `.github/workflows/ci.yml` that uploads the Playwright report on failure; keep `check` as the **only** required status check |
| Prod promotion | Deferred until pre-launch; merge to `main` and verify on `mahere-dev` only |

## Research findings to rely on

- `npm run dev` runs Vite with `@netlify/vite-plugin`, emulating Netlify Functions and `@netlify/database-dev` on a single local origin. `@netlify/dev` injects shell `process.env` into emulated functions with highest precedence (verified in Auth), so env vars passed via Playwright's `webServer.env` reach `netlify/functions/api.ts`.
- `netlify/functions/api.ts` currently constructs `createConsoleSender()` and passes it to `createApp({ auth: { sender } })`. Wrapping that sender behind an explicit dev-only check keeps all production auth paths untouched.
- `vitest.config.ts` scopes unit tests and V8 coverage strictly to `src/**`, so files under `e2e/` will not affect Vitest's 80% per-file coverage gates. `eslint.config.js` already allows default exports in `*.config.{ts,js,mts,mjs}`.

## Dependencies

Install as exact-pinned `devDependencies` (each published at least 7 days before installation):

- `@playwright/test`
- `@axe-core/playwright`

List exact versions and publish dates in the PR description.

## E2e auth (dev-only OTP file sender)

- **`src/server/email/sender.ts`:**
  - Add `createOtpFileSender(base: EmailSender, filePath: string): EmailSender` (or similar helper) that delegates to `base.send(msg)` and extracts/writes the 6-digit OTP code from `msg.text` to `filePath` (atomically or via `writeFile`).
  - Export a helper (e.g. `resolveEmailSender({ env, e2eOtpFile })`) that returns `createConsoleSender()` unconditionally whenever `env === 'production'` or `e2eOtpFile` is unset, and wraps it with `createOtpFileSender` only when `env !== 'production'` and `e2eOtpFile` is set.
- **`netlify/functions/api.ts`:**
  - Use `resolveEmailSender({ env: process.env.MAHERE_ENV ?? 'development', e2eOtpFile: process.env.MAHERE_E2E_OTP_FILE })`.
  - This guarantees `MAHERE_E2E_OTP_FILE` has no effect in production even if accidentally set.

## Playwright configuration and specs

- **`playwright.config.ts`:**
  - `testDir: 'e2e'`
  - Chromium project (`devices['Desktop Chrome']`)
  - `webServer`: runs `npm run dev`, waits for the dev server URL, passes `BETTER_AUTH_SECRET` (test-only value when unset) and `MAHERE_E2E_OTP_FILE` (a path inside a gitignored temp/auth dir such as `e2e/.auth/otp.txt`), and sets `reuseExistingServer: !process.env.CI`.
  - `globalSetup` (e.g. `e2e/global-setup.ts`): launches Chromium, visits `/sign-in`, submits a test email, reads the OTP from `MAHERE_E2E_OTP_FILE`, completes sign-in through the UI, verifies `/app` loads, and saves `storageState` to `e2e/.auth/state.json`.
  - Reporter: `html` (`open: 'never'`, output `playwright-report/`), plus `trace: 'on-first-retry'`.
- **`e2e/auth.spec.ts`:**
  - Uses empty `storageState` (`test.use({ storageState: { cookies: [], origins: [] } })`) to test the full sign-in happy path end to end: `/sign-in` -> request OTP -> read code from `MAHERE_E2E_OTP_FILE` -> submit code -> redirected to `/app`.
- **`e2e/board.spec.ts`:**
  - Uses the saved authenticated `storageState`.
  - Creates a project on `/app`, opens `/app/projects/$key`, creates an item inline, drags the item across status columns, reloads the page to confirm the new status persisted, and opens the item detail view.
  - Runs `new AxeBuilder({ page }).analyze()` across the dashboard, board, item detail, and `/app/settings` routes, asserting zero `serious` or `critical` violations (`violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')` is empty).

## Tooling, scripts, and CI

- **`package.json`:** add `"test:e2e": "playwright test"`.
- **`eslint.config.js`:**
  - Add a Node/TypeScript block for `e2e/**/*.ts` (with Prettier and named-export or test-appropriate rules).
  - Add `playwright-report/**`, `test-results/**`, and `e2e/.auth/**` to `ignores`.
- **`.gitignore`:** add `playwright-report/`, `test-results/`, and `e2e/.auth/`.
- **`vitest.config.ts`:** confirm `e2e/` is excluded from both test discovery and coverage.
- **`.github/workflows/ci.yml`:**
  - Keep the existing `check` job unchanged (it remains the **only** required status check).
  - Add a parallel `e2e` job (`runs-on: ubuntu-latest`, `timeout-minutes: 15`):
    - Checkout (`actions/checkout`, same pinned SHA as `check`)
    - Setup Node 24 (`actions/setup-node`, same pinned SHA)
    - `npm ci`
    - `npx playwright install --with-deps chromium`
    - `npm run test:e2e`
    - On failure (`if: ${{ failure() && hashFiles('playwright-report/**') != '' }}`), upload `playwright-report/` via `actions/upload-artifact` (same pinned SHA, `retention-days: 7`).

## Tests

- **Unit tests (`src/server/email/sender.test.ts`):**
  - `resolveEmailSender` writes the OTP to the configured file when `env !== 'production'` and `e2eOtpFile` is set.
  - `resolveEmailSender` ignores `e2eOtpFile` and writes nothing when `env === 'production'` (or when `e2eOtpFile` is unset).
- **E2e tests (`npm run test:e2e`):**
  - Sign-in happy path passes.
  - Project creation -> item creation -> cross-column drag -> reload persistence -> zero serious/critical axe violations passes locally and in the CI `e2e` job.

## Docs (same PR)

- **`docs/status.md`:** mark plan 07 and the Core phase done; note any verification findings and Netlify credit usage.
- **`README.md`:** document how to run e2e tests locally (`npx playwright install chromium` and `npm run test:e2e`).

## Manual steps

None. Do **not** add `e2e` to required status checks in `ash-c/github-infra` — `check` stays the sole required check.

## Rollout

1. Verify both `check` and `e2e` jobs pass on the PR in GitHub Actions.
2. Check the deploy preview on `mahere-dev` to confirm `/api/health` and sign-in are unaffected and `MAHERE_E2E_OTP_FILE` is not set in deployed environments.
3. Merge (Ash). Prod promotion remains deferred until pre-launch.

## Verification

- [ ] `npm ci && npm run check` passes locally (lint, format:check, typecheck, test:coverage at 80% per file, build).
- [ ] `npm run test:e2e` passes locally with zero serious/critical axe violations.
- [ ] Both `check` and `e2e` jobs are green on the PR in GitHub Actions (`check` remains the only required check).
- [ ] `@playwright/test` and `@axe-core/playwright` are pinned to exact versions published at least 7 days earlier and listed with publish dates in the PR body.
- [ ] Unit tests prove `MAHERE_E2E_OTP_FILE` is ignored when `MAHERE_ENV === 'production'`.
- [ ] `e2e/`, `playwright-report/`, and `test-results/` do not interfere with Vitest coverage or ESLint.

## Things to verify during implementation (unconfirmed)

1. `npm run dev` (`@netlify/vite-plugin` + `@netlify/database-dev`) starts reliably under Playwright's `webServer` on GitHub Actions `ubuntu-latest` within `webServer.timeout`.
2. `MAHERE_E2E_OTP_FILE` set in `playwright.config.ts`'s `webServer.env` is visible inside the emulated `netlify/functions/api.ts` function.
3. Playwright's drag interaction against `@dnd-kit` (mouse move with intermediate steps or keyboard drag) reliably completes a cross-column move and persists across reload.
4. `@axe-core/playwright` reports zero serious/critical violations on Chakra UI 3 rendered pages; fix any genuine accessibility defect surfaced rather than disabling axe rules.

## Risks

- Emulated `@netlify/vite-plugin` cold start + `@netlify/database-dev` startup in CI could be slow or occasionally flaky; keeping `e2e` non-required avoids blocking PRs on runner hiccups while still surfacing regressions and uploading reports on failure.
- Better Auth's database rate limit (3 OTP sends per 60s per IP) applies to `localhost` during e2e runs — using `globalSetup` for `storageState` plus only one dedicated sign-in spec keeps total OTP requests per run to 2 (safely under the 3/60s cap).
- An accidental prod exposure of the OTP file hook would be a security issue; gating on `env !== 'production'` and unit-testing the guard eliminates that path.
