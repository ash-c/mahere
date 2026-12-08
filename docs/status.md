# Mahere status

## Current phase

Foundation — Step 4 (scaffold PR) in progress. Last updated: 2026-12-08.

## Done

- [x] Step 1: Created `ash-c/mahere` with branch protection (`check` required) and `release/*` ruleset ([ash-c/github-infra#14](https://github.com/ash-c/github-infra/pull/14)).
- [x] Step 2: Switched Netlify team `ash-c` to the credit-based Free plan and created `mahere-dev` (`main`, previews on) and `mahere-prod` (`release/prod`, previews off).
- [x] Step 3: Configured `MAHERE_ENV` and `PUBLIC_APP_URL` on `mahere-dev` and `mahere-prod` ([ash-c/github-infra#15](https://github.com/ash-c/github-infra/pull/15)).

## Next

1. Review and merge the Foundation scaffold PR (`foundation` -> `main`).
2. Promote `main` to `release/prod` via `npm run promote` and verify `mahere-prod`.
3. Open the foundation status PR updating `docs/status.md` with post-deploy results and credit usage.
4. Open the `ash-c/home-repo` PR adding `mahere` to `AGENTS.md`.
5. Plan and implement the Auth phase (`docs/plans/02-auth.md`).

## Changes from plan

- **2026-12-08 (`src/server/db/client.ts`):** `drizzle-orm@1.0.0-beta.24` removes the `schema` option from `DrizzlePgConfig` and accepts `{ client: getDatabase(...) }` from `@netlify/database`. `createDb()` passes the `@netlify/database` client directly to `drizzle({ client })` from `drizzle-orm/netlify-db`, which also selects the server (`pg`) vs serverless (`@neondatabase/serverless`) driver automatically.
- **2026-12-08 (Observability flush):** Neither `@netlify/functions` v2 `Context` nor `hono/netlify` exposes `context.waitUntil`. As allowed by the plan, the Observability plan will use `await posthog.flush()` before responding.

## Verification notes (Foundation Step 4)

- **Item 1 (Path-configured functions vs SPA redirect):** Pending deploy preview check on `mahere-dev`.
- **Item 2 (`@netlify/database-dev` in GitHub Actions):** Verified locally; pending GitHub Actions `check` run.
- **Item 4 (`hono/netlify` with Functions v2, `config.path`, and `waitUntil`):** Verified. `hono/netlify` `handle(app)` returns a Functions v2 `(req, context) => app.fetch(req, { context })` handler compatible with `export const config = { path: '/api/*' }`. `context.waitUntil` is not exposed by `@netlify/functions` v2 `Context` or `hono/netlify`, so the Observability plan will use `await posthog.flush()`.
- **Item 5 (Pinned Drizzle beta age and `netlify-db` export):** Verified. Pinned `drizzle-orm` and `drizzle-kit` to `1.0.0-beta.24`, published `2026-04-30` (over 7 days old), which exports `drizzle-orm/netlify-db`.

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
