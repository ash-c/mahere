# Mahere status

## Current phase

Core in progress: plan [04-core-db](plans/04-core-db.md) complete (`core/db-driver` in [ash-c/mahere#11](https://github.com/ash-c/mahere/pull/11) and `core/db-schema` in [ash-c/mahere#13](https://github.com/ash-c/mahere/pull/13)) and plan [05-core-api](plans/05-core-api.md) complete (`core/api-foundation` in [ash-c/mahere#14](https://github.com/ash-c/mahere/pull/14), `core/api-projects` in [ash-c/mahere#22](https://github.com/ash-c/mahere/pull/22), `core/api-items` in [ash-c/mahere#24](https://github.com/ash-c/mahere/pull/24), `core/api-status-template` in [ash-c/mahere#25](https://github.com/ash-c/mahere/pull/25), and `core/api-project-statuses` in [ash-c/mahere#26](https://github.com/ash-c/mahere/pull/26)). Plan [06-core-ui](plans/06-core-ui.md) is in progress as 4 sequential PRs (PR 1, `core/ui-foundation`, in [ash-c/mahere#28](https://github.com/ash-c/mahere/pull/28); PR 2, `core/ui-projects`, in [ash-c/mahere#29](https://github.com/ash-c/mahere/pull/29)), followed by [07-core-e2e](plans/07-core-e2e.md) (amended by [09-email-e2e](plans/09-email-e2e.md)). Plan [08-auth-signup-sessions](plans/08-auth-signup-sessions.md) (explicit `/sign-up` + `/sign-in` and 30-day rolling sessions) implemented on `auth/signup-sessions`. Observability remains live on `mahere-dev`, with production promotion deferred until pre-launch. Last updated: 2026-12-30.

## Done

- [x] Step 1: Created `ash-c/mahere` with branch protection (`check` required) and `release/*` ruleset ([ash-c/github-infra#14](https://github.com/ash-c/github-infra/pull/14)).
- [x] Step 2: Switched Netlify team `ash-c` to the credit-based Free plan and created `mahere-dev` (`main`, previews on) and `mahere-prod` (`release/prod`, previews off).
- [x] Step 3: Configured `MAHERE_ENV` and `PUBLIC_APP_URL` on `mahere-dev` and `mahere-prod` ([ash-c/github-infra#15](https://github.com/ash-c/github-infra/pull/15)).
- [x] Step 4: Scaffold PR merged ([ash-c/mahere#1](https://github.com/ash-c/mahere/pull/1)), then the DB client fix switching `src/server/db/client.ts` away from the broken `drizzle-orm/netlify-db` serverless session ([ash-c/mahere#2](https://github.com/ash-c/mahere/pull/2)).
- [x] Step 5: Promoted `main` to `release/prod` at `bb0d36b` via `npm run promote` on 2026-12-08. Both sites serve the build (see Verification notes, Step 5).
- [x] Step 5b: Foundation status PR ([ash-c/mahere#3](https://github.com/ash-c/mahere/pull/3)).
- [x] Step 6: Merged `ash-c/home-repo` PR adding `mahere` to `AGENTS.md` "Other Repos" ([ash-c/home-repo#4](https://github.com/ash-c/home-repo/pull/4)).
- [x] Step 7: Pinned `drizzle-orm` and `drizzle-kit` to exact `1.0.0-rc.6` and added [ADR 0011](adr/0011-drizzle-1-0-rc-pin.md) ([ash-c/mahere#4](https://github.com/ash-c/mahere/pull/4)).
- [x] Auth implementation PR merged ([ash-c/mahere#5](https://github.com/ash-c/mahere/pull/5)): Better Auth `1.7.29` + `emailOTP`, database rate limiting, log-only `EmailSender`, env-aware sign-up gate + `MAHERE_SIGNUP_ALLOWLIST`, idempotent status template & Free `billing_accounts` seeding, `/api/app/me` with `requireSession` + `requireSameOrigin`, sign-in and `/app` UI, and generated migration.
- [x] Auth secrets configured in the Netlify UI (2026-12-14): `BETTER_AUTH_SECRET` on `mahere-dev` and `mahere-prod` and `MAHERE_SIGNUP_ALLOWLIST` on `mahere-prod`.
- [x] Auth rollout verified on deploy preview and `mahere-dev` (2026-12-14), including end-to-end OTP login by Ash using a code from Netlify function logs.
- [x] Observability implementation PR merged ([ash-c/mahere#8](https://github.com/ash-c/mahere/pull/8)): `/ingest` Netlify proxy, `posthog-js@1.457.12` browser client with full replay masking, `/sign-in` replay exclusion, `ErrorBoundary`, per-browser Privacy opt-out switch on `/app`, `posthog-node@6.7.0` in Hono `onError` (5xx/unexpected only, awaited flush), and `@posthog/rollup-plugin@1.8.0` source-map upload.
- [x] PostHog US project created for `mahere-dev` (project ID `816162`); non-secret env vars configured via Terraform ([ash-c/github-infra#16](https://github.com/ash-c/github-infra/pull/16)) and `POSTHOG_API_KEY` personal API key (`error_tracking:write`) configured in the Netlify UI on `mahere-dev` (2026-12-14).
- [x] Observability rollout verified on deploy preview and `mahere-dev` (2026-12-14): `/ingest/e/` proxies to PostHog and live Web Analytics (active users and pages) verified in PostHog by Ash.
- [x] Core DB driver (`core/db-driver`, [ash-c/mahere#11](https://github.com/ash-c/mahere/pull/11)): switched `src/server/db/client.ts` serverless branch from `drizzle-orm/neon-http` to `drizzle-orm/neon-serverless` over `dbConnection.pool`, attached pool `'error'` listener in both branches, added transaction commit/rollback and pool listener tests, recorded [ADR 0012](adr/0012-neon-serverless-driver.md), and verified on `deploy-preview-11` (first hit and post-idle).
- [x] Core DB schema (`core/db-schema`, [ash-c/mahere#13](https://github.com/ash-c/mahere/pull/13), companion to [ash-c/mahere#11](https://github.com/ash-c/mahere/pull/11), completing plan [04-core-db](plans/04-core-db.md)): added `projects`, `items`, and `item_events` tables, wired the deferred `statuses.project_id -> projects.id` cascade FK, added `statuses_project_idx`, `items_status_idx`, `item_events_user_created_idx`, and `item_events_item_created_idx` in migration `20261221211251_fancy_stone_men`, and added metadata, `information_schema`, and cascade tests.
- [x] Upgraded Netlify team `ash-c` to the Personal plan (2026-12-22).
- [x] Core API PR 1 of 5 — foundation (`core/api-foundation`, [ash-c/mahere#14](https://github.com/ash-c/mahere/pull/14)): extended `DomainError` with `details` and spread them in `app.onError`, wired `/api/v1` (`src/server/http/public.ts`) with `requireSameOrigin` + `requireSession`, added `DbExecutor` (`src/server/db/executor.ts`) and widened `account-defaults` helpers, added `isUniqueViolation` (`src/server/db/errors.ts`), `lockAccount` (`src/server/services/locks.ts`), `PLANS` + entitlement helpers (`src/server/entitlements/plans.ts`), `appendEvent` + `ITEM_EVENT_TYPES` (`src/server/services/events.ts`), identifier parsers (`src/server/services/identifiers.ts`), Zod `parseBody`/`parseQuery` helpers (`src/server/http/validation.ts`), and `apiErrorSchema` (`src/shared/errors.ts`).
- [x] Core API PR 2 of 5 — projects (`core/api-projects`, [ash-c/mahere#22](https://github.com/ash-c/mahere/pull/22)): added shared project Zod schemas (`src/shared/projects.ts`), transactional projects service with `lockAccount`, `maxProjects` entitlement enforcement, locked-project write guards, allowed delete on locked projects, and `item_events` logging (`src/server/services/projects.ts`), mounted all 7 `/api/v1/projects` routes (`src/server/http/public/projects.ts`), extracted shared `createSignedInCookie` test helper (`src/server/testing/auth.ts`), and added service and HTTP test suites.
- [x] Core API PR 3 of 5 — items and read-only statuses (`core/api-items`, [ash-c/mahere#24](https://github.com/ash-c/mahere/pull/24)): pinned `fractional-indexing@4.0.0` (published `2026-06-25`), added shared status and item Zod schemas (`src/shared/statuses.ts`, `src/shared/items.ts`), read-only statuses service (`resolveStatuses`, `resolveStatusTarget`, `listProjectStatuses` in `src/server/services/statuses.ts`), transactional items service with per-project row locking, `item_seq` allocation, fractional-index ordering, `completed_at` transitions, escaped `ILIKE` search, and atomic `item_events` logging (`src/server/services/items.ts`), mounted `GET /api/v1/projects/:project/statuses` and all 6 `/api/v1` item routes (`src/server/http/public/statuses.ts`, `src/server/http/public/items.ts`), and added service and HTTP test suites.
- [x] Core API PR 4 of 5 — account status template (`core/api-status-template`, [ash-c/mahere#25](https://github.com/ash-c/mahere/pull/25)): added template CRUD Zod schemas (`createStatusInputSchema`, `updateStatusInputSchema`, `reorderStatusesInputSchema`, `deleteStatusInputSchema`) and `STATUS_KEY_RE` to `src/shared/statuses.ts`, exported `assertStatusInvariants`, `matchStatus`, `nextCompletedAt` (reused by `items.ts`), and transactional template CRUD (`listTemplateStatuses`, `createTemplateStatus`, `updateTemplateStatus`, `reorderTemplateStatuses`, `deleteTemplateStatus` with `customStatuses` gating, `lockAccount`, inheriting/locked project item reassignment, `completed_at` transitions, position compaction, and `status.*` events) in `src/server/services/statuses.ts`, guarded `ensureAccountDefaults` against resurrecting deleted default template statuses, mounted all 5 `/api/app/status-template` routes (`src/server/http/app-routes/status-template.ts`), and added service and HTTP test suites.
- [x] Core API PR 5 of 5 — project statuses with copy-on-write (`core/api-project-statuses`, [ash-c/mahere#26](https://github.com/ash-c/mahere/pull/26), completing plan [05-core-api](plans/05-core-api.md) alongside [ash-c/mahere#14](https://github.com/ash-c/mahere/pull/14), [ash-c/mahere#22](https://github.com/ash-c/mahere/pull/22), [ash-c/mahere#24](https://github.com/ash-c/mahere/pull/24), and [ash-c/mahere#25](https://github.com/ash-c/mahere/pull/25)): added `ensureProjectStatuses` copy-on-write, project row locking (`403 project_locked`), stale template ID translation via `key`, and transactional `createProjectStatus`, `updateProjectStatus`, `reorderProjectStatuses`, and `deleteProjectStatus` in `src/server/services/statuses.ts`, mounted all 4 project-status write routes (`POST`, `PATCH`, `POST /reorder`, `DELETE ?reassignTo=`) in `src/server/http/public/statuses.ts`, updated `docs/architecture.md`, and added service (copy-on-write, isolation, stale template IDs, rollback) and HTTP test suites.
- [x] Auth sign-up/sign-in split and 30-day rolling sessions (`auth/signup-sessions`, plan [08-auth-signup-sessions](plans/08-auth-signup-sessions.md)): added `src/shared/auth.ts`, `parseAuthIntent` + `normalizeFirstName` in `src/server/services/signups.ts`, 30-day rolling Better Auth sessions (`updateAge: 1d`, 5-min `cookieCache`), intent-aware `sendVerificationOTP` (no-enumeration drop for unknown sign-in emails, existing-account copy on sign-up), `400 first_name_required` backstop in `user.create.before`, shared `OtpAuthForm` + `errors.ts`, `/sign-up` route (first name + email), updated `/sign-in` + `/` links, `_authed.tsx` `useSession` guard + `refetchOnWindowFocus: true`, `/sign-up` in `RECORDING_PAUSED_ROUTES`, and [ADR 0013](adr/0013-session-lifetime-and-explicit-signup.md).
- [x] Upgraded `@netlify/functions` from `6.2.0` to exact `7.0.0` (published `2026-12-10`), the major deferred from [ash-c/mahere#12](https://github.com/ash-c/mahere/pull/12) ([ash-c/mahere#16](https://github.com/ash-c/mahere/pull/16)): types-only, no source changes. `7.1.1` (published `2026-12-18`) was skipped under the 7-day rule. `@netlify/functions-dev@2.0.22` keeps its own nested `6.2.0` for the `npm run dev` emulator.
- [x] Upgraded `hono` from `4.13.23` to `5.0.3` (published `2026-12-14`) and moved the Netlify adapter to `@hono/netlify@1.0.2` (published `2026-10-08`), the major deferred from [ash-c/mahere#12](https://github.com/ash-c/mahere/pull/12) (`deps/hono-5`, [ash-c/mahere#19](https://github.com/ash-c/mahere/pull/19)): swapped `hono/netlify` for `@hono/netlify` in `netlify/functions/api.ts`, replaced removed `c.req.routePath` with `routePath(c)` from `hono/route` in `src/server/http/app.ts`, and noted the adapter move in [ADR 0001](adr/0001-spa-plus-hono-api.md) and `AGENTS.md`.
- [x] Upgraded `@posthog/rollup-plugin` from `1.8.1` to exact `2.0.0` (published `2026-12-17`), the major deferred from [ash-c/mahere#12](https://github.com/ash-c/mahere/pull/12) (`deps/posthog-rollup-plugin-2`): no option or Netlify environment variable changes. Failed source-map uploads now fail the Netlify production build; kept this default (`sourcemaps.failOnError` unset) so no release ships without symbol sets, and it can be set to `false` if PostHog upload failures block deploys. Uploads now target `us.posthog.com` instead of `us.i.posthog.com`. `2.0.1` (published `2026-12-21`) was skipped under the 7-day rule; it only adds cleanup of web worker source maps, and mahere has no workers.
- **2026-12-08:** Netlify credit usage after the first deploys: 233.6 / 300 credits remaining (66.4 used, shared with `ashcrockett.netlify.app`).
- **2026-12-14:** Netlify credit usage after Auth and Observability deploys: 37 / 300 credits remaining (263 used, shared with `ashcrockett.netlify.app`).
- **2026-12-22:** Netlify upgraded to Personal plan.
- [x] Core UI PR 1 of 4 — foundation (`core/ui-foundation`, [ash-c/mahere#28](https://github.com/ash-c/mahere/pull/28)): added the typed `apiFetch` client and `ApiError` (`src/web/api/client.ts`), central query keys (`src/web/api/queryKeys.ts`), and TanStack Query hooks for projects, project statuses, items, and the account status template; moved navigation, plan badge, `identifyUser`, and sign-out into an authed shell (`src/web/components/AppShell.tsx`); added `/app/settings` (first name, Privacy, account status template) with a reusable `StatusManager`; and validated names on `POST /api/auth/update-user` through `databaseHooks.user.update.before`.
- [x] Core UI PR 2 of 4 — projects dashboard (`core/ui-projects`, [ash-c/mahere#29](https://github.com/ash-c/mahere/pull/29)): replaced the `/app` placeholder with `ProjectsDashboard` (`src/web/components/projects/`), adding Active/Archived filtering, Free-plan project usage copy (`N of 3 projects used (archived projects count)` from `useProjects('all')`), project cards with key, two-line description excerpt, board link, Archived/Locked badges, Create dialog (auto-uppercased key, Zod validation, inline `409 conflict` on key, `403 plan_required` Free limit copy), Edit dialog, Archive/Unarchive actions, Delete confirmation dialog requiring the project key, and read-only lock gating (edit/archive disabled, delete enabled).

## Next

1. Plan [06-core-ui](plans/06-core-ui.md) PRs 3 to 4, one at a time: each needs the previous PR merged to `main`. PR 3 adds the board and its "Customise statuses" dialog. [07-core-e2e](plans/07-core-e2e.md) (amended by [09-email-e2e](plans/09-email-e2e.md)) follows.
2. Prerequisites for plan [09-email-e2e](plans/09-email-e2e.md) and real transactional email (Ash): pick and verify a sending domain in Resend, create a sending-scoped Resend API key, create a Mailosaur inbox (API key + server ID), and install the secrets (`MAHERE_EMAIL_API_KEY` in Netlify UI per site, `MAHERE_EMAIL_FROM` in `ash-c/github-infra`, `MAILOSAUR_API_KEY` + `MAILOSAUR_SERVER_ID` in GitHub Actions and Devin secrets).
3. Pre-launch (deferred): promote `main` to `release/prod` (`npm run promote`), add a second PostHog project for `mahere-prod` (env vars in `ash-c/github-infra` + `POSTHOG_API_KEY` in Netlify UI), verify Auth on `mahere-prod`, and open production sign-ups.

## Changes from plan

- **2026-12-30 (Core UI PR 2 — board route deferred to PR 3):**
  - Successful project creation stays on `/app` and project cards link to `/app/projects/$key` with a standard link until PR 3 adds the `/app/projects/$key` board route.

- **2026-12-29 (Core UI PR 1 — plan 06 split, name editing, project-status dialog, route layout):**
  - Plan [06-core-ui](plans/06-core-ui.md) ships as 4 sequential PRs instead of one; each requires the previous one to be merged to `main`.
  - Added first-name editing to `/app/settings`, with a `400 first_name_required` check in `databaseHooks.user.update.before`. This closes the plan 08 note below that left name editing to Core UI.
  - Added a Pro-only "Customise statuses" dialog on the board to the scope (PR 3). It reuses `StatusManager` and is disabled on locked projects.
  - `src/web/routes/_authed/app.tsx` is replaced by `_authed/app/index.tsx` and `_authed/app/settings.tsx`. `/app` shows an account summary until PR 2 adds the dashboard.
  - Better Auth re-sets the session cookie on `update-user`, so `/api/app/me` returns the new name without a server change (covered in `src/server/auth/auth.test.ts`).
  - Sign-out now drops every cached query under the `app` key, not only `['app', 'me']`, so one account's projects, items, and statuses can't appear for the next.

- **2026-12-29 (Plan 09 — transactional email via Resend + Mailosaur e2e auth, amending plan 07):**
  - Added plan [09-email-e2e](plans/09-email-e2e.md); amends frozen plan [07-core-e2e](plans/07-core-e2e.md)'s e2e-auth decision so real email delivery via Resend + Mailosaur inbox retrieval is the primary auth channel across local dev, CI, and deployed targets, demotes `MAHERE_E2E_OTP_FILE` to a non-production offline fallback, and adds non-required deployed `e2e-deploy` CI job scope.
  - Implementation is deferred pending Ash's prerequisites (verified sending domain, sending-scoped Resend API key, Mailosaur inbox, and secrets).

- **2026-12-28 (Core API PR 4 — `ensureAccountDefaults` template seed guard and `DELETE ?reassignTo=` query param):**
  - Updated `ensureAccountDefaults` (`src/server/services/account-defaults.ts`) to insert `DEFAULT_ACCOUNT_STATUSES` only when a user has no template statuses (`project_id IS NULL`), so `lockAccount` and `/api/app/me` never resurrect default statuses deleted by a Pro user.
  - Accepted `reassignTo` on `DELETE /api/app/status-template/:status` as a query parameter (`?reassignTo=...`) rather than a `DELETE` request body.
  - Verified Drizzle's `inArray(items.projectId, inheritingProjectIds)` subquery compiles cleanly for template-delete reassignment across all inheriting projects (including locked inheriting projects) without needing a new index or migration.

- **2026-12-28 (Core API PR 3 — `moveItem` neighbour semantics, rank rebalancing note, PGlite serialisation test):**
  - Clarified `moveItem` neighbour semantics relative to the ambiguous mapping in frozen plan [05-core-api](plans/05-core-api.md): `afterItemId` is the item the moved item sits directly below (its lower-rank neighbour) and `beforeItemId` is the item it sits directly above (its higher-rank neighbour), computing `generateKeyBetween(afterRank, beforeRank)`.
  - Rank rebalancing if fractional-index strings grow long after extreme repeated boundary inserts remains out of scope for Core.
  - Because `@netlify/database-dev` runs single-backend PGlite without cross-connection row locking, `src/server/services/items.test.ts` verifies per-project serialisation by asserting `UPDATE projects SET item_seq = item_seq + 1` runs before reading `items.rank`, asserting `SELECT ... FROM "projects" ... FOR UPDATE` SQL emission on `moveItem`, and asserting `item_seq` rollback on locked projects (matching `src/server/services/locks.test.ts`).

- **2026-12-22 (Auth sign-up/sign-in split and 30-day rolling sessions — plan 08, ADR 0013):**
  - Split the single email-OTP flow into explicit `/sign-up` (first name + email) and `/sign-in` routes using the `x-mahere-auth-intent: sign-up | sign-in` header on `POST /api/auth/email-otp/send-verification-otp` (defaulting to `sign-in` so unknown emails on sign-in send no code) and a `400 first_name_required` backstop in `databaseHooks.user.create.before`.
  - Plan [07-core-e2e](plans/07-core-e2e.md) is frozen; its `globalSetup` must sign up a fresh test email through `/sign-up` (with a first name) rather than `/sign-in` on a fresh database.
  - Existing accounts created with `name = ''` (including Ash's `mahere-dev` account) continue to work; editing the user's name belongs to Core UI `/app/settings` ([06-core-ui](plans/06-core-ui.md)) and is out of scope here.

- **2026-12-22 (Core API split into 5 PRs; 422 status invariants; `lockAccount`, `DbExecutor`, manual Zod parsing):**
  - Split [05-core-api](plans/05-core-api.md) into 5 sequential PRs (PR 1: `core/api-foundation`, followed by projects, statuses, items/reassignment, and copy-on-write/routes), keeping the approved plan frozen.
  - Settled on **`422 invalid_status_invariant`** for status invariant violations (reserving `400` for `validation_error` and `409` for `conflict`).
  - Added `lockAccount(tx, userId)` (`ensureAccountDefaults` followed by `SELECT 1 FROM billing_accounts WHERE user_id = $1 FOR UPDATE`) to serialise per-user count and invariant checks (e.g. `maxProjects` races and concurrent status deletes).
  - Added `DbExecutor` (`AppDb | Parameters<Parameters<AppDb['transaction']>[0]>[0]`) in `src/server/db/executor.ts` so service helpers accept both `AppDb` and transaction `tx` from either driver.
  - Added manual Zod parsing helpers (`parseBody` and `parseQuery` in `src/server/http/validation.ts`) throwing `400 validation_error` with `{ issues: [{ path, message }] }` instead of adding `@hono/zod-validator`.

- **2026-12-22 (Core DB schema — index refinements and schema test FK lookup):**
  - Completed the `core/db-schema` half of the [04-core-db](plans/04-core-db.md) split (companion to `core/db-driver` in [ash-c/mahere#11](https://github.com/ash-c/mahere/pull/11)).
  - Dropped the planned `statuses_user_project_idx` (redundant prefix of `statuses_user_project_key_unique`) and added `statuses_project_idx (project_id)`, `items_status_idx (status_id)`, and `item_events_item_created_idx (item_id, created_at)` alongside `item_events_user_created_idx (user_id, created_at)`.
  - Updated `src/server/db/schema.test.ts` to look up foreign keys by column name rather than array index (`foreignKeys[0]`) now that `statuses` has two foreign keys.

- **2026-12-18 (Core DB split into two PRs; option B cached pool error listener; ADR 0012):**
  - Split [04-core-db](plans/04-core-db.md) into two independent PRs: `core/db-driver` (`drizzle-orm/neon-serverless` driver switch) and `core/db-schema` (`projects`, `items`, `item_events`, `statuses.project_id` FK, and migration).
  - Chose option B for serverless pooling: keep the module-scoped cached `dbConnection.pool` in `netlify/functions/api.ts` and attach `dbConnection.pool.on('error', ...)` in both branches so idle disconnects log instead of crashing the function (no new dependency; default 10s `idleTimeoutMillis` kept). Rejected per-request pools and hybrid HTTP + transaction-only pools. Recorded in [ADR 0012](adr/0012-neon-serverless-driver.md).

- **2026-12-16 (Core split into four plans; prod promotion deferred):**
  - Split Core into four sequential, self-contained plans — [04-core-db](plans/04-core-db.md), [05-core-api](plans/05-core-api.md), [06-core-ui](plans/06-core-ui.md), and [07-core-e2e](plans/07-core-e2e.md) — shipping one PR per area with plain session-authenticated `/api/v1` routes (deferring the operation registry to the Public API plan), full transactional `item_events` writes, and Playwright + axe e2e locally and in CI.
  - Deferred production promotion (`npm run promote`), the second PostHog project for `mahere-prod`, and opening production sign-ups until pre-launch.

- **2026-12-14 (Observability — `@posthog/rollup-plugin`, per-browser opt-out, production-context enabled flag, dev-only project on free tier):**
  - Chose `@posthog/rollup-plugin@1.8.0` in `vite.config.ts` over the standalone `hog` CLI named in the foundation plan.
  - Implemented the analytics/replay opt-out as a per-browser Privacy switch on `/app` via `posthog.opt_out_capturing()` / `opt_in_capturing()` (persisted in PostHog's `localStorage+cookie` storage) rather than a DB-persisted cross-device account preference.
  - Implemented the enabled flag as a `production`-context `VITE_POSTHOG_ENABLED=true` environment variable so deploy previews and local dev stay off unless overridden in `.env`.
  - PostHog's free plan allows only 1 project per organisation, so only `mahere-dev` is configured initially (`mahere-prod` stays disabled until a second project is available).

- **2026-12-13 (Auth — log-only sender, env-aware sign-up gate, deferred `statuses.project_id` FK):** Compared to [ADR 0004](adr/0004-better-auth-email-otp.md) and the foundation data-model draft:
  - **Email sender:** Deferred selecting a transactional email provider and verified sending domain; shipped an `EmailSender` interface with a log-only console sender (`[mahere:email] ...`) so OTP codes are read from the terminal locally and Netlify function logs when deployed.
  - **Sign-up gate:** Added an environment-aware default (`open` outside production, `closed` in production) overridable via `app_meta` key `signups` (`{ "mode": "open" | "closed" }`), plus a Netlify-UI-only `MAHERE_SIGNUP_ALLOWLIST` bypass, enforced in `databaseHooks.user.create.before` and silent-skipped in `sendVerificationOTP` for disallowed unknown emails.
  - **`statuses.project_id` FK:** Created `statuses` with nullable `project_id` and `UNIQUE NULLS NOT DISTINCT (user_id, project_id, key)` without a foreign key yet; Core will add the FK once `projects` exists. (Resolved on 2026-12-22: `statuses.project_id -> projects.id` cascade FK added in `core/db-schema`.)
- **2026-12-13 (`drizzle-orm` / `drizzle-kit` `1.0.0-rc.6`):** Moved `drizzle-orm` and `drizzle-kit` from exact `1.0.0-beta.24` to exact `1.0.0-rc.6` (published `2026-11-20`) so `better-auth@1.7.x` can be installed without a peer-dependency `ERESOLVE` conflict; ran `drizzle-kit up` to upgrade `netlify/database/migrations/20261208070137_thick_nitro/snapshot.json` from format v8 to v10 (`migration.sql` untouched). Recorded in [ADR 0011](adr/0011-drizzle-1-0-rc-pin.md) ([ash-c/mahere#4](https://github.com/ash-c/mahere/pull/4)).
- **2026-12-08 (`src/server/db/client.ts`):** Switched from `drizzle-orm/netlify-db` to `drizzle-orm/neon-http` (when `getDatabase().driver === 'serverless'`) and `drizzle-orm/node-postgres` (when `driver === 'server'`), keeping `@netlify/database`'s `getDatabase()` for connection management. `drizzle-orm@1.0.0-beta.24`'s `netlify-db/session.js` computes `this.clientQuery = httpClient.query ?? httpClient` but invokes `this.httpClient(...)` directly, which throws under `@neondatabase/serverless@^1.1.0` (pulled in by `@netlify/database@2.0.4`) in Netlify Functions serverless mode. (Resolved on 2026-12-18: serverless branch switched to `drizzle-orm/neon-serverless` over `dbConnection.pool` in [ADR 0012](adr/0012-neon-serverless-driver.md).)
- **2026-12-08 (Observability flush):** Neither `@netlify/functions` v2 `Context` nor `hono/netlify` exposes `context.waitUntil`. As allowed by the plan, the Observability plan will use `await posthog.flush()` before responding. (Corrected on 2026-12-23: `waitUntil` is exposed and works as `c.env.context.waitUntil`; see Foundation Step 4, Item 4. This also supersedes the same statement in ADRs [0001](adr/0001-spa-plus-hono-api.md) and [0009](adr/0009-posthog-observability.md). The code still awaits the flush.)

## Verification notes (Core UI PR 2)

- **Local checks (`core/ui-projects`, 2026-12-30):** `npm ci && npm run check` (`lint`, `format:check`, `typecheck`, `test:coverage` with 188 tests across 32 files and 80% per-file gates, `build`) passed, and `npm run db:generate` produced no schema diff.
- **Deploy preview (`deploy-preview-29--mahere-dev.netlify.app`, `2026-12-29 22:51 UTC`):**
  - `GET /api/health` returned `200 {"status":"ok","env":"development","db":"ok"}` (`x-nf-request-id: 01MB200QP07TXNQE8RZX8TMWQJ`).
  - Unauthenticated `GET /api/v1/projects` returned `401 {"error":{"code":"unauthenticated","message":"Authentication required"}}` (`x-nf-request-id: 01MB200RG97KYKQXZBCAAVRE7S`).
  - `GET /api/auth/get-session` returned `200 null` (`x-nf-request-id: 01MB200RZNGVYWB6HF76MPM61W`).
  - Unauthenticated `/app` redirected in Chrome to `/sign-in?redirect=%2Fapp` (`Sign in to Mahere`).
  - The signed-in check on the preview (create projects up to the Free limit, 4th showing `plan_required`, archive/unarchive, delete) is **pending Ash** (needs an OTP from the Netlify function logs).

## Verification notes (Core UI PR 1)

- **Deploy preview (`deploy-preview-28--mahere-dev.netlify.app`, 2026-12-29):** `/api/health` returned `200 {"status":"ok","env":"development","db":"ok"}`; unauthenticated `/app` redirected to `/sign-in?redirect=%2Fapp`; unauthenticated `/api/app/me` returned `401 unauthenticated`. The signed-in check on the preview is **pending Ash** (it needs an OTP from the Netlify function logs).
- **Signed-in check (local, 2026-12-29):** run in Chrome against the Hono app and a local `NetlifyDB`, using a temporary Vite config instead of `@netlify/vite-plugin`. The nav and plan badge rendered, a changed first name persisted after a reload, the Privacy switch toggled, and on Free the template controls were disabled with "Custom statuses require Pro". With the account set to Pro in the local database, reordering the template worked. Sign out returned to `/`.

## Verification notes (Core API items and read-only statuses)

- **Local checks (`core/api-items`, 2026-12-28):** `npm run check` (`lint`, `format:check`, `typecheck`, `test:coverage` with 80% per-file gates, `build`) passed (101 tests across 24 files), and `npm run db:generate` produced no schema diff.
- **Deploy preview (`deploy-preview-24--mahere-dev.netlify.app`, `2026-12-28 01:47 UTC`):**
  - `GET /api/health` returned `200 {"status":"ok","env":"development","db":"ok"}` (`x-nf-request-id: 01MAX59S1ZCST68N4S7WGGPQR5`).
  - Unauthenticated `GET /api/v1/projects/WEB/statuses` returned `401 {"error":{"code":"unauthenticated","message":"Authentication required"}}` (`x-nf-request-id: 01MAX59SZSV0VHQW2QJ2F9QS1G`).
  - Unauthenticated `GET /api/v1/projects/WEB/items` returned `401 {"error":{"code":"unauthenticated","message":"Authentication required"}}` (`x-nf-request-id: 01MAX59T9A8J46949JQD65Y8F0`).
  - Unauthenticated `GET /api/v1/items/WEB-1` returned `401 {"error":{"code":"unauthenticated","message":"Authentication required"}}` (`x-nf-request-id: 01MAX59TJMGSTK3ACJ211YQNJA`).
  - Foreign-origin `POST /api/v1/projects/WEB/items` returned `403 {"error":{"code":"csrf_failed","message":"Cross-origin request rejected"}}` (`x-nf-request-id: 01MAX59V5SCG4DDY7B2F8VMDR0`).
  - Foreign-origin `POST /api/v1/items/WEB-1/move` returned `403 {"error":{"code":"csrf_failed","message":"Cross-origin request rejected"}}` (`x-nf-request-id: 01MAX59VFTC7HYYX0EF4QBXE97`).
  - `GET /api/auth/get-session` returned `200 null` (`x-nf-request-id: 01MAX59TVNDA84K64WFGJYWE6F`).
  - Signed-in flow (create an item, move to `done` setting `completedAt`, then back to `todo` clearing `completedAt`) is verified in `src/server/http/public/items.test.ts`; signed-in preview check requires reading an OTP from Netlify function logs (pending Ash).

## Verification notes (Core API projects)

- **Local checks (`core/api-projects`, 2026-12-28):** `npm run check` (`lint`, `format:check`, `typecheck`, `test:coverage` with 80% per-file gates, `build`) passed (89 tests across 21 files), and `npm run db:generate` produced no schema diff.
- **Deploy preview (`deploy-preview-22--mahere-dev.netlify.app`, `2026-12-28 01:24 UTC`):**
  - `GET /api/health` returned `200 {"status":"ok","env":"development","db":"ok"}` (`x-nf-request-id: 01MAX3YYC3VQJERDYY9V2Q595F`).
  - Unauthenticated `GET /api/v1/projects` returned `401 {"error":{"code":"unauthenticated","message":"Authentication required"}}` (`x-nf-request-id: 01MAX3YYYDGTRR376C0M5JEV0Q`).
  - Foreign-origin `POST /api/v1/projects` returned `403 {"error":{"code":"csrf_failed","message":"Cross-origin request rejected"}}` (`x-nf-request-id: 01MAX3YZ7JA1MPZBJEA0JRMHA9`).
  - `GET /api/auth/get-session` returned `200 null` (`x-nf-request-id: 01MAX3YZHCRX4S655WZW79ZQPY`).
  - Signed-in flow (create 3 projects, 4th returns `403 plan_required` `maxProjects`) is verified in `src/server/http/public/projects.test.ts`; signed-in preview check requires reading an OTP from Netlify function logs (pending Ash).

## Verification notes (Hono 5 upgrade)

- **Local checks (`deps/hono-5`, 2026-12-22):** `npm ci` resolved cleanly (`hono@5.0.3` published `2026-12-14`, `@hono/netlify@1.0.2` published `2026-10-08`), `npm run check` (`lint`, `format:check`, `typecheck`, `test:coverage` with 80% per-file gates, `build`) passed, and `npm run db:generate` produced no schema diff.
- **Local `@netlify/vite-plugin` function emulation smoke test:** verified `GET /api/health` (`200`, `db: "ok"`), unauthenticated `GET /api/app/me` and `GET /api/v1/projects` (`401 unauthenticated`), foreign-origin `POST /api/app/me` (`403 csrf_failed`), `GET /api/auth/get-session` (`200 null`), and `/api/auth/email-otp/*` send + sign-in round trip (`200`).
- **Deploy preview (`deploy-preview-19--mahere-dev.netlify.app`, `2026-12-22 23:29 UTC`):**
  - `GET /api/health` returned `200 {"status":"ok","env":"development","db":"ok"}` (`x-nf-request-id: 01MAG1CSX59218D2CXAPCQ8QQ6`).
  - `GET /api/auth/get-session` returned `200 null` (`x-nf-request-id: 01MAG1CTHYQGE9GWV3Y82MZHB5`).
  - Unauthenticated `GET /api/app/me` returned `401 {"error":{"code":"unauthenticated","message":"Authentication required"}}` (`x-nf-request-id: 01MAG1CTX5AH7Q67C7HTR99VF4`).
  - Unauthenticated `GET /api/v1/projects` returned `401 {"error":{"code":"unauthenticated","message":"Authentication required"}}` (`x-nf-request-id: 01MAG1CV78GFEF6W6XAFPDW6SZ`).
  - Foreign-origin `POST /api/app/me` returned `403 {"error":{"code":"csrf_failed","message":"Cross-origin request rejected"}}` (`x-nf-request-id: 01MAG1CVGFT2KFX4PSGTG0TM2P`).

## Verification notes (`@posthog/rollup-plugin` 2)

- **Local checks (2026-12-25):** `npm ci` and `npm run check` passed, and the build without PostHog credentials emitted no `.map` files. The lockfile resolves `@posthog/plugin-utils@3.0.0` (published `2026-12-17`) and `hog@1.3.3` (published `2026-12-16`); `hog@1.3.4` was skipped under the 7-day rule.
- **Failed upload (2026-12-25):** a local build with an invalid `POSTHOG_API_KEY` exited 1 on PostHog's `401` and left no `.map` files in `dist/`.
- **Successful upload (2026-12-28):** after [ash-c/mahere#20](https://github.com/ash-c/mahere/pull/20) deployed to `mahere-dev`, Ash confirmed in PostHog that the release `mahere@836500dfe702199c17c4c90f62fedd9b7ca358f0` and the main bundle's symbol set (`7f6f4636-2976-509a-b989-08442d3bcfb6`) exist. In v2's default `event` release mode the release is attached to each captured error, not to the symbol set, so check the two separately.
- **Readable stack trace:** not verified yet. Confirm on the next browser error captured from `mahere-dev`.

## Verification notes (`@netlify/functions` 7)

- **Local checks (`deps/netlify-functions-7`, 2026-12-23):** `npm ci && npm run check` passed with no source edits; `Config` and `handle(app)` in `netlify/functions/api.ts` type-check under `tsconfig.server.json`.
- **Deploy preview (`deploy-preview-16--mahere-dev.netlify.app`, `2026-12-22 22:49:28 UTC`):** `GET /api/health` returned `200 {"status":"ok","env":"development","db":"ok"}` (`x-nf-request-id: 01MAFZ4254CAN2Y504S826WY94`); unauthenticated `GET /api/app/me` returned `401 unauthenticated` (`x-nf-request-id: 01MAFZ42SC884T4M2857SV0QAB`).

## Verification notes (Auth sign-up and rolling sessions)

- **Local checks (`auth/signup-sessions`, 2026-12-22):** `npm run check` (`lint`, `format:check`, `typecheck`, `test:coverage` with 80% per-file gates, `build`) passed, and `npm run db:generate` produced no schema diff.
- **Deploy preview (`deploy-preview-15--mahere-dev.netlify.app`, `2026-12-22 09:58 UTC`):**
  - `GET /api/health` returned `200 {"status":"ok","env":"development","db":"ok"}` (`x-nf-request-id: 01MAEK10SE835AYADQ435G62JG`).
  - `GET /api/auth/get-session` returned `200 null` (`x-nf-request-id: 01MAEK117N7YSF184HBHCMDXAR`).
  - Unauthenticated `GET /api/app/me` returned `401 {"error":{"code":"unauthenticated","message":"Authentication required"}}` (`x-nf-request-id: 01MAEK11Y2P7JSK8PZ5HTRFPZ4`).
- **Manual e2e (pending Ash):** sign up with a new email and first name landing on `/app`, sign out and sign in again, confirm unknown-email sign-in logs no OTP code, and confirm `mahere.session_token` `Max-Age` is ~30 days.

## Verification notes (Core API foundation)

- **`DbExecutor` typing:** Verified `AppDb | Parameters<Parameters<AppDb['transaction']>[0]>[0]` type-checks cleanly under `tsc --noEmit -p tsconfig.server.json` and runs `.select`, `.insert`, `.update`, and `.delete` on both `AppDb` and `tx` in `src/server/db/executor.test.ts`.
- **`lockAccount` (`FOR UPDATE`):** Verified `src/server/services/locks.test.ts` seeds missing defaults, emits `SELECT 1 FROM "billing_accounts" WHERE "billing_accounts"."user_id" = $1 FOR UPDATE`, and rolls back cleanly on transaction failure. Note: `@netlify/database-dev` runs single-backend PGlite, so cross-session row-lock blocking is enforced by real PostgreSQL/Neon rather than simulated in PGlite tests.
- **Deploy preview (`deploy-preview-14--mahere-dev.netlify.app`, `2026-12-21 22:59:20 UTC`):**
  - `GET /api/health` returned `200 {"status":"ok","env":"development","db":"ok"}` (`x-nf-request-id: 01MADD9CGHPEVEN8NVYGN70CMZ`).
  - Unauthenticated `GET /api/v1/projects` returned `401 {"error":{"code":"unauthenticated","message":"Authentication required"}}` (`x-nf-request-id: 01MADD9D7QFVT745RVQ30JK2KG`).
  - Foreign-origin `POST /api/v1/projects` returned `403 {"error":{"code":"csrf_failed","message":"Cross-origin request rejected"}}` (`x-nf-request-id: 01MADD9E9W8YJG3ZW292AZRAJD`).
  - Unauthenticated `GET /api/app/me` returned `401 unauthenticated` (`x-nf-request-id: 01MADD9DJQ4YGEX9MM5SXG6G98`); `GET /api/auth/get-session` returned `200 null` (`x-nf-request-id: 01MADD9DX8EVH1A225DJDKEJF4`).
  - Authenticated `/api/v1/*` -> `404 not_found` is verified in `src/server/http/app.test.ts` (signed-in preview check requires reading an OTP from Netlify function logs).

## Verification notes (Core DB schema)

- **Item 4 (generated SQL):** Verified `npm run db:generate` created `netlify/database/migrations/20261221211251_fancy_stone_men/migration.sql` with `CREATE TABLE` for `item_events`, `items`, and `projects`, `ALTER TABLE "statuses" ADD CONSTRAINT "statuses_project_id_projects_id_fkey" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE CASCADE`, all four indexes (`item_events_user_created_idx`, `item_events_item_created_idx`, `items_status_idx`, `statuses_project_idx`), no drop or recreate of `statuses_user_project_key_unique`, and no changes to earlier migrations; re-running `npm run db:generate` reported no diff.
- **Cascade note (`items.status_id` `NO ACTION`):** Verified against `@netlify/database-dev` that `DELETE FROM projects` cascades cleanly to its `items` and project `statuses` while preserving template statuses and `item_events`. Note that `DELETE FROM "user"` while the user still owns items fails with `23503` on `items_status_id_statuses_id_fkey` because PostgreSQL fires `statuses_user_id_user_id_fkey` (created in an earlier migration) before `projects_user_id_user_id_fkey`, checking non-deferrable `NO ACTION` at the end of the inner `DELETE FROM statuses` trigger statement; any future account-deletion flow should delete `projects` before `user` in a transaction.

- **Deploy preview (`deploy-preview-13--mahere-dev.netlify.app`, `2026-12-21 21:18:53 UTC`):** `GET /api/health` returned `200 {"status":"ok","env":"development","db":"ok"}` (`x-nf-request-id: 01MAD7HED4V0MCP7S16K2Y7F37`); unauthenticated `GET /api/app/me` returned `401 unauthenticated` (`x-nf-request-id: 01MAD7HEWJFZP724YT00KHPJ1W`); `GET /api/auth/get-session` returned `200 null` (`x-nf-request-id: 01MAD7HFBNE0AVZA6DEBEZ92EF`).

## Verification notes (Core DB driver)

- **Item 1 (pool type):** Verified `@netlify/database@2.0.4`'s `getDatabase()` returns `pool: new NeonPool({ connectionString })` (`@neondatabase/serverless` `Pool`, subclassing `pg.Pool`) in `serverless` mode, and `drizzle-orm/neon-serverless@1.0.0-rc.6`'s `drizzle({ client: dbConnection.pool })` accepts it directly with no new dependency.
- **Item 2 (`ws` fallback):** Verified `getDatabase()` invokes `ensureNeonWebSocket()`, which sets `neonConfig.webSocketConstructor = ws` automatically when global `WebSocket` is undefined (and uses Node 24's built-in `WebSocket` when present).
- **Item 3 (`AppDb` typing & teardown):** Verified `export type AppDb = ReturnType<typeof createDb>` (union of `NeonDatabase` and `NodePgDatabase`) type-checks cleanly under `tsc --noEmit -p tsconfig.server.json` with `db.transaction(...)`, Better Auth's `drizzleAdapter(db, ...)`, and `$client.end()` teardown (no explicit `PgAsyncDatabase` return annotation needed; only `(err: Error)` on `dbConnection.pool.on('error', ...)`).
- **Deploy preview (`deploy-preview-11--mahere-dev.netlify.app`):**
  - First hit (`2026-12-18 08:45:31 UTC`): `GET /api/health` returned `200 {"status":"ok","env":"development","db":"ok"}` (`x-nf-request-id: 01MA457V2FVC6FWFSWHDY9D1PC`); `GET /api/auth/get-session` returned `200 null`; unauthenticated `GET /api/app/me` returned `401 unauthenticated`.
  - Post-idle hit (`2026-12-21 20:39:20 UTC`, > 15 min idle): `GET /api/health` returned `200 {"status":"ok","env":"development","db":"ok"}` (`x-nf-request-id: 01MAD58XS6CDWC1T083KPM347F`); `GET /api/auth/get-session` returned `200 null`; unauthenticated `GET /api/app/me` returned `401 unauthenticated`. Function log check pending in Netlify UI.

## Verification notes (Observability implementation)

- **Item 1 (`posthog-js@1.457.12`, published `2026-12-07T08:02:03.855Z`, >= 7 days old):** Verified config keys (`capture_exceptions: true`, `capture_pageview: 'history_change'`, `person_profiles: 'identified_only'`, `session_recording: { maskAllInputs: true, maskTextSelector: '*', recordHeaders: false, recordBody: false }`), relative `api_host: '/ingest'` support, and methods (`captureException`, `opt_out_capturing`, `opt_in_capturing`, `has_opted_out_capturing`, `stopSessionRecording`, `startSessionRecording`).
- **Item 2 (`@posthog/rollup-plugin@1.8.0`, published `2026-12-04T10:46:53.815Z`, >= 7 days old):** Verified Vite 8 compatibility and option names (`personalApiKey`, `projectId`, `sourcemaps.{enabled,releaseName,releaseVersion,deleteAfterUpload}`). Confirmed the plugin's `config()` hook sets `build.sourcemap: 'hidden'` when `deleteAfterUpload: true`; `vite.config.ts` also sets `build.sourcemap: posthogPlugin ? 'hidden' : false` so builds without credentials emit no `.map` files.
- **Item 3 (`posthog-node@6.7.0`, published `2026-12-05T12:25:44.375Z`, >= 7 days old):** Verified 6.x options-object form `captureException(err, { distinctId, properties })` (the 5.x positional form logs a deprecation error) and `await client.flush()` as the documented serverless drain method for a reused client.
- **Item 4 (`c.get('user')` in `app.onError`):** Verified in `src/server/http/app.test.ts` — when an `/api/app/*` route throws after `requireSession`, `c.get('user')?.id` is populated in `app.onError` and passed as `distinctId`.
- **Item 6 (TanStack Router subscription):** Verified `router.subscribe('onResolved', (event) => ...)` exposes `event.toLocation.pathname`; `App.tsx` syncs the initial route and subscribes to `onResolved`.
- **Item 5 (`x-nf-request-id`):** Verified on both deploy preview and `mahere-dev` responses (`x-nf-request-id` header present on Netlify Functions requests).
- **Item 7 (Netlify UI `POSTHOG_API_KEY`):** Configured on `mahere-dev` using a PostHog Personal API key (`phx_...`) with `error_tracking:write`.

## Verification notes (Observability rollout)

- **Deploy preview (`deploy-preview-8--mahere-dev.netlify.app`, 2026-12-14):** `POST /ingest/e/` returned `HTTP/2 400` from PostHog (`x-envoy-upstream-service-time: 0`, body `failed to hydrate events from request: non-engage request missing event name attribute`), confirming `/ingest/*` proxies to PostHog ahead of the SPA fallback; `GET /api/health` returned `200 {"status":"ok","env":"development","db":"ok"}` with `x-nf-request-id`.
- **`mahere-dev` (`mahere-dev.netlify.app`, 2026-12-14):** After merging [ash-c/github-infra#16](https://github.com/ash-c/github-infra/pull/16) and [ash-c/mahere#8](https://github.com/ash-c/mahere/pull/8) and setting `POSTHOG_API_KEY` in the Netlify UI, `POST /ingest/e/` proxies to PostHog and Ash verified live Web Analytics (active users and pages) in PostHog.

## Verification notes (Auth implementation)

- **Item 1 (Drizzle `1.0.0-rc.6` + `AppDb` type-check):** Verified — `drizzleAdapter(db, { provider: 'pg', schema })` with hand-written snake_case Drizzle schema type-checks cleanly under `tsc --noEmit -p tsconfig.server.json`.
- **Item 2 (`npm install --save-exact better-auth@1.7.29`):** Verified — published `2026-11-28T16:30:57.817Z` (>= 7 days old; `1.7.30` was published `2026-12-07` and skipped). Installed cleanly with no `ERESOLVE` and no `--legacy-peer-deps`.
- **Item 3 (`x-nf-client-connection-ip`):** Configured in `advanced.ipAddress.ipAddressHeaders`. Netlify Functions v2 sets this header from the edge client IP and overwrites client-supplied values; database rate limiting verified end-to-end in `src/server/auth/auth.test.ts` (4th OTP send returns `429`).
- **Item 4 (`baseURL.allowedHosts` & `Host` header):** Configured `allowedHosts: ['mahere-dev.netlify.app', 'mahere-prod.netlify.app', '*--mahere-dev.netlify.app', 'localhost:*', 'localhost']` with no fallback and `protocol: env === 'production' ? 'https' : 'auto'` (`trustedProxyHeaders` left `false` so `x-forwarded-proto` is ignored). Verified on `deploy-preview-5--mahere-dev.netlify.app` and `mahere-dev.netlify.app`.
- **Item 5 (`APIError('FORBIDDEN', { code: 'signups_closed' })` in `user.create.before`):** Verified in `src/server/auth/auth.test.ts` — surfaces `403` with `{ code: 'signups_closed', message: ... }` to the client and creates no user row.
- **Item 6 (Local `npm run dev` env loading):** Verified in `@netlify/dev` (`injectEnvVariables`) — emulated functions inherit shell `process.env` (highest precedence), `.env` (now gitignored), and linked Netlify site env vars. `MAHERE_ENV` defaults to `development` when unset.

## Verification notes (Auth rollout)

- **Deploy preview (`deploy-preview-5--mahere-dev.netlify.app`, 2026-12-14):** `/api/health` returned `200 {"status":"ok","env":"development","db":"ok"}`; unauthenticated `/api/app/me` returned `401 unauthenticated`; `/api/auth/get-session` returned `200 null` (confirming `*--mahere-dev.netlify.app` host resolution); `POST /api/auth/email-otp/send-verification-otp` returned `429` after 3 requests within 60s (confirming database rate limiting and `x-nf-client-connection-ip`).
- **`mahere-dev` (`mahere-dev.netlify.app`, 2026-12-14):** After merging [ash-c/mahere#5](https://github.com/ash-c/mahere/pull/5) and setting `BETTER_AUTH_SECRET` / `MAHERE_SIGNUP_ALLOWLIST` in the Netlify UI, `/api/health` returned `200 {"status":"ok","env":"development","db":"ok"}`, unauthenticated `/api/app/me` returned `401 unauthenticated`, and Ash verified end-to-end OTP sign-in using a code from the Netlify function logs.

## Verification notes (Foundation Step 4)

- **Item 1 (Path-configured functions vs SPA redirect):** Verified on `mahere-dev` deploy preview — `/api/*` takes precedence over `/* -> /index.html` without an explicit `/api/*` rewrite.
- **Item 2 (`@netlify/database-dev` in GitHub Actions):** Verified — passes in the GitHub Actions `check` job; no Postgres service container fallback needed.
- **Item 4 (`hono/netlify` with Functions v2, `config.path`, and `waitUntil`):** Verified. `hono/netlify` `handle(app)` returns a Functions v2 `(req, context) => app.fetch(req, { context })` handler compatible with `export const config = { path: '/api/*' }`. `context.waitUntil` is not exposed by `@netlify/functions` v2 `Context` or `hono/netlify`, so the Observability plan will use `await posthog.flush()`. **Corrected on 2026-12-23:** `context.waitUntil` is exposed. A temporary probe on `deploy-preview-17` ([ash-c/mahere#17](https://github.com/ash-c/mahere/pull/17), closed unmerged) ran a 5-second background task ending in a `fetch`. With `c.env.context.waitUntil(promise)` it finished about 5s after starting in 3 of 3 runs, with responses returned in under 1s; without it, the task froze after the response in 3 of 3 runs and only advanced when a later request woke the instance.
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

- OTP codes appear in Netlify function logs on every site until a real email sender exists. Only Ash's Netlify account can read them, and a closed prod doesn't log codes for non-allowlisted emails. A real sender and verified domain must exist before prod sign-ups open.
- `statuses.project_id` has no foreign key until Core adds `projects`.
- `drizzle-orm` and `drizzle-kit` are pinned to RC `1.0.0-rc.6` ([ADR 0011](adr/0011-drizzle-1-0-rc-pin.md)); the RCs still ship `drizzle-orm/netlify-db`, but mahere does not use it; revisit at the 1.0 stable release.
- PostHog free plan supports only 1 project, so only `mahere-dev` has PostHog enabled (`mahere-prod` stays off until a second project is added). Featurebase account will be needed before Launch.
- Node: local Node `v24.13.1` is below `jsdom@31`'s engine requirement (`^24.15.0`). Added `.nvmrc` (`24.15`) and set `package.json` `engines.node` to `>=24.15 <25`; run `nvm install && nvm use` locally.
- `npm audit` (2026-12-08): 9 vulnerabilities (8 moderate, 1 high), all in dev dependencies; `npm audit --omit=dev` reports 0. High: `tar@7.5.24` (symlink escape, PAX header and DoS advisories). Moderate: `glob@13.0.7`, `minimatch`, `readdir-glob`, `archiver`, `@netlify/zip-it-and-ship-it`, `@netlify/functions-dev`, `@netlify/dev` and `@netlify/vite-plugin` (direct dev dependency). All come in through `@netlify/vite-plugin@3.1.0`. `tar` and `glob` have non-breaking fixes; npm's only fix for the `minimatch` chain is a `@netlify/vite-plugin` downgrade to `2.7.0` (semver-major). Not fixed here; follow-up deps PR using `node ../home-repo/scripts/npm-deps.mjs security`.
