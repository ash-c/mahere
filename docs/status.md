# Mahere status

## Current phase

Foundation complete; next: Auth (plan not yet written). Last updated: 2026-12-13.

## Done

- [x] Step 1: Created `ash-c/mahere` with branch protection (`check` required) and `release/*` ruleset ([ash-c/github-infra#14](https://github.com/ash-c/github-infra/pull/14)).
- [x] Step 2: Switched Netlify team `ash-c` to the credit-based Free plan and created `mahere-dev` (`main`, previews on) and `mahere-prod` (`release/prod`, previews off).
- [x] Step 3: Configured `MAHERE_ENV` and `PUBLIC_APP_URL` on `mahere-dev` and `mahere-prod` ([ash-c/github-infra#15](https://github.com/ash-c/github-infra/pull/15)).
- [x] Step 4: Scaffold PR merged ([ash-c/mahere#1](https://github.com/ash-c/mahere/pull/1)), then the DB client fix switching `src/server/db/client.ts` away from the broken `drizzle-orm/netlify-db` serverless session ([ash-c/mahere#2](https://github.com/ash-c/mahere/pull/2)).
- [x] Step 5: Promoted `main` to `release/prod` at `bb0d36b` via `npm run promote` on 2026-12-08. Both sites serve the build (see Verification notes, Step 5).
- [x] Step 5b: Foundation status PR ([ash-c/mahere#3](https://github.com/ash-c/mahere/pull/3)).
- [x] Step 6: Merged `ash-c/home-repo` PR adding `mahere` to `AGENTS.md` "Other Repos" ([ash-c/home-repo#4](https://github.com/ash-c/home-repo/pull/4)).
- **2026-12-08:** Netlify credit usage after the first deploys: 233.6 / 300 credits remaining (66.4 used, shared with `ashcrockett.netlify.app`).

## Next

1. Merge the Drizzle rc.6 PR (prerequisite for Better Auth).
2. Write and approve the Auth plan (`docs/plans/02-auth.md`). It must pick the OTP email provider.
3. In Core, switch the serverless DB driver to `drizzle-orm/neon-serverless`, because `drizzle-orm/neon-http` has no interactive transactions.
4. Upgrade to the Netlify Personal plan before opening sign-ups.

## Changes from plan

- **2026-12-13 (`drizzle-orm` / `drizzle-kit` `1.0.0-rc.6`):** Moved `drizzle-orm` and `drizzle-kit` from exact `1.0.0-beta.24` to exact `1.0.0-rc.6` (published `2026-11-20`) so `better-auth@1.7.x` can be installed without a peer-dependency `ERESOLVE` conflict; ran `drizzle-kit up` to upgrade `netlify/database/migrations/20261208070137_thick_nitro/snapshot.json` from format v8 to v10 (`migration.sql` untouched). Recorded in [ADR 0011](adr/0011-drizzle-1-0-rc-pin.md) ([ash-c/mahere#4](https://github.com/ash-c/mahere/pull/4)).
- **2026-12-08 (`src/server/db/client.ts`):** Switched from `drizzle-orm/netlify-db` to `drizzle-orm/neon-http` (when `getDatabase().driver === 'serverless'`) and `drizzle-orm/node-postgres` (when `driver === 'server'`), keeping `@netlify/database`'s `getDatabase()` for connection management. `drizzle-orm@1.0.0-beta.24`'s `netlify-db/session.js` computes `this.clientQuery = httpClient.query ?? httpClient` but invokes `this.httpClient(...)` directly, which throws under `@neondatabase/serverless@^1.1.0` (pulled in by `@netlify/database@2.0.4`) in Netlify Functions serverless mode. Note for the Core plan: `drizzle-orm/neon-http` does not support interactive transactions, so switch the serverless branch to `drizzle-orm/neon-serverless` (using `dbConnection.pool`) or return to `drizzle-orm/netlify-db` once fixed upstream.
- **2026-12-08 (Observability flush):** Neither `@netlify/functions` v2 `Context` nor `hono/netlify` exposes `context.waitUntil`. As allowed by the plan, the Observability plan will use `await posthog.flush()` before responding.

## Verification notes (Foundation Step 4)

- **Item 1 (Path-configured functions vs SPA redirect):** Verified on `mahere-dev` deploy preview — `/api/*` takes precedence over `/* -> /index.html` without an explicit `/api/*` rewrite.
- **Item 2 (`@netlify/database-dev` in GitHub Actions):** Verified — passes in the GitHub Actions `check` job; no Postgres service container fallback needed.
- **Item 4 (`hono/netlify` with Functions v2, `config.path`, and `waitUntil`):** Verified. `hono/netlify` `handle(app)` returns a Functions v2 `(req, context) => app.fetch(req, { context })` handler compatible with `export const config = { path: '/api/*' }`. `context.waitUntil` is not exposed by `@netlify/functions` v2 `Context` or `hono/netlify`, so the Observability plan will use `await posthog.flush()`.
- **Item 5 (Pinned Drizzle beta age and `netlify-db` export):** Verified `drizzle-orm@1.0.0-beta.24` and `drizzle-kit@1.0.0-beta.24` were published `2026-04-30` (> 7 days old) and export `drizzle-orm/netlify-db`, but its serverless session has a `@neondatabase/serverless` v1 incompatibility; worked around by routing `getDatabase()` through `drizzle-orm/neon-http` / `drizzle-orm/node-postgres`.

## Verification notes (Foundation Step 5)

- **`mahere-dev`:** `/api/health` returned `200 {"status":"ok","env":"development","db":"ok"}`; `/api/v1/nope` and `/api/app/nope` returned JSON `404`s; a deep link returned the SPA HTML with `200`.
- **`mahere-prod`:** `/api/health` returned `200 {"status":"ok","env":"production","db":"ok"}`; `/api/v1/nope` returned `404`; a deep link returned `200`.
- **`release/*` ruleset (2026-12-08):** Read via the GitHub API (no force push attempted). `gh api repos/ash-c/mahere/rulesets` lists ruleset `28997463` "release branches" (`target: branch`, `enforcement: active`). `gh api repos/ash-c/mahere/rules/branches/release/prod` returns `deletion` and `non_fast_forward` from that ruleset, so force pushes and deletion are blocked on `release/prod`.

## Open decisions

- [ ] OTP email provider and verified sending domain (this also delivers support reports).
- [ ] Free, Pro and Lifetime prices, and the final numeric free limits.
- [ ] Custom domain.
- [ ] Final webhook event catalogue.
- [ ] MCP OAuth timing and API key lifecycle details.
- [x] The exact Drizzle pre-release version: `1.0.0-rc.6` (published `2026-11-20`), recorded in [ADR 0011](adr/0011-drizzle-1-0-rc-pin.md) (superseding the `1.0.0-beta.24` entry in [ADR 0002](adr/0002-netlify-database-drizzle.md)).
- [ ] The final grace-period length.
- [ ] Support inbox address.
- [ ] Whether EU visitors default to opted-out of PostHog.

## Blockers / risks

- Netlify Free plan shares a 300-credit hard cap with `ashcrockett.netlify.app`; monitor credit usage after the first deploys and upgrade to Personal before opening sign-ups.
- `drizzle-orm` and `drizzle-kit` are pinned to RC `1.0.0-rc.6` ([ADR 0011](adr/0011-drizzle-1-0-rc-pin.md)); the RCs still ship `drizzle-orm/netlify-db`, but mahere does not use it; revisit at the 1.0 stable release.
- PostHog (US) and Featurebase accounts will be needed before the Observability and Launch phases.
- Node: local Node `v24.13.1` is below `jsdom@31`'s engine requirement (`^24.15.0`). Added `.nvmrc` (`24.15`) and set `package.json` `engines.node` to `>=24.15 <25`; run `nvm install && nvm use` locally.
- `npm audit` (2026-12-08): 9 vulnerabilities (8 moderate, 1 high), all in dev dependencies; `npm audit --omit=dev` reports 0. High: `tar@7.5.24` (symlink escape, PAX header and DoS advisories). Moderate: `glob@13.0.7`, `minimatch`, `readdir-glob`, `archiver`, `@netlify/zip-it-and-ship-it`, `@netlify/functions-dev`, `@netlify/dev` and `@netlify/vite-plugin` (direct dev dependency). All come in through `@netlify/vite-plugin@3.1.0`. `tar` and `glob` have non-breaking fixes; npm's only fix for the `minimatch` chain is a `@netlify/vite-plugin` downgrade to `2.7.0` (semver-major). Not fixed here; follow-up deps PR using `node ../home-repo/scripts/npm-deps.mjs security`.
