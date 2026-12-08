# Mahere status

## Current phase

Foundation — Step 4 (scaffold PR) in progress. Last updated: 2026-12-08.

## Done

- [x] Step 1: Created `ash-c/mahere` with branch protection (`check` required) and `release/*` ruleset ([ash-c/github-infra#14](https://github.com/ash-c/github-infra/pull/14)).
- [x] Step 2: Switched Netlify team `ash-c` to the credit-based Free plan and created `mahere-dev` (`main`, previews on) and `mahere-prod` (`release/prod`, previews off).
- [x] Step 3: Configured `MAHERE_ENV` and `PUBLIC_APP_URL` on `mahere-dev` and `mahere-prod` ([ash-c/github-infra#15](https://github.com/ash-c/github-infra/pull/15)).
- [x] Step 4: Scaffold PR merged ([ash-c/mahere#1](https://github.com/ash-c/mahere/pull/1)); follow-up PR switching `src/server/db/client.ts` away from the broken `drizzle-orm/netlify-db` serverless session in progress.

## Next

1. Review and merge the `src/server/db/client.ts` fix PR and confirm `/api/health` returns `200` on `mahere-dev`.
2. Promote `main` to `release/prod` via `npm run promote` and verify `mahere-prod`.
3. Open the foundation status PR updating `docs/status.md` with post-deploy results and credit usage.
4. Open the `ash-c/home-repo` PR adding `mahere` to `AGENTS.md`.
5. Plan and implement the Auth phase (`docs/plans/02-auth.md`).

## Changes from plan

- **2026-12-08 (`src/server/db/client.ts`):** Switched from `drizzle-orm/netlify-db` to `drizzle-orm/neon-http` (when `getDatabase().driver === 'serverless'`) and `drizzle-orm/node-postgres` (when `driver === 'server'`), keeping `@netlify/database`'s `getDatabase()` for connection management. `drizzle-orm@1.0.0-beta.24`'s `netlify-db/session.js` computes `this.clientQuery = httpClient.query ?? httpClient` but invokes `this.httpClient(...)` directly, which throws under `@neondatabase/serverless@^1.1.0` (pulled in by `@netlify/database@2.0.4`) in Netlify Functions serverless mode. Note for the Core plan: `drizzle-orm/neon-http` does not support interactive transactions, so switch the serverless branch to `drizzle-orm/neon-serverless` (using `dbConnection.pool`) or return to `drizzle-orm/netlify-db` once fixed upstream.
- **2026-12-08 (Observability flush):** Neither `@netlify/functions` v2 `Context` nor `hono/netlify` exposes `context.waitUntil`. As allowed by the plan, the Observability plan will use `await posthog.flush()` before responding.

## Verification notes (Foundation Step 4)

- **Item 1 (Path-configured functions vs SPA redirect):** Verified on `mahere-dev` deploy preview — `/api/*` takes precedence over `/* -> /index.html` without an explicit `/api/*` rewrite.
- **Item 2 (`@netlify/database-dev` in GitHub Actions):** Verified — passes in the GitHub Actions `check` job; no Postgres service container fallback needed.
- **Item 4 (`hono/netlify` with Functions v2, `config.path`, and `waitUntil`):** Verified. `hono/netlify` `handle(app)` returns a Functions v2 `(req, context) => app.fetch(req, { context })` handler compatible with `export const config = { path: '/api/*' }`. `context.waitUntil` is not exposed by `@netlify/functions` v2 `Context` or `hono/netlify`, so the Observability plan will use `await posthog.flush()`.
- **Item 5 (Pinned Drizzle beta age and `netlify-db` export):** Verified `drizzle-orm@1.0.0-beta.24` and `drizzle-kit@1.0.0-beta.24` were published `2026-04-30` (> 7 days old) and export `drizzle-orm/netlify-db`, but its serverless session has a `@neondatabase/serverless` v1 incompatibility; worked around by routing `getDatabase()` through `drizzle-orm/neon-http` / `drizzle-orm/node-postgres`.

## Open decisions

- [ ] OTP email provider and verified sending domain (this also delivers support reports).
- [ ] Free, Pro and Lifetime prices, and the final numeric free limits.
- [ ] Custom domain.
- [ ] Final webhook event catalogue.
- [ ] MCP OAuth timing and API key lifecycle details.
- [x] The exact Drizzle beta version: `1.0.0-beta.24` (published `2026-04-30`), recorded in [ADR 0002](adr/0002-netlify-database-drizzle.md).
- [ ] The final grace-period length.
- [ ] Support inbox address.
- [ ] Whether EU visitors default to opted-out of PostHog.

## Blockers / risks

- Netlify Free plan shares a 300-credit hard cap with `ashcrockett.netlify.app`; monitor credit usage after the first deploys and upgrade to Personal before opening sign-ups.
- `drizzle-orm` and `drizzle-kit` are pinned to `1.0.0-beta.24` (the `1.0.0-rc.*` builds dropped `drizzle-orm/netlify-db`); keep pinned until a stable release restores or supersedes the adapter.
- PostHog (US) and Featurebase accounts will be needed before the Observability and Launch phases.
