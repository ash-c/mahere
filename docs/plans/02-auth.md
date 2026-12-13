> Approved on 2026-12-13. This plan is frozen as the approved baseline; see [docs/status.md](../status.md) for current progress and any later changes.

# Mahere: Auth (Better Auth + email OTP)

Add passwordless email OTP authentication to mahere's existing Hono API on Netlify Functions using Better Auth. It includes a pluggable log-only email sender, an environment-aware sign-up gate, Free-account seeding (account status template and billing row), a session-only `/api/app` foundation, and sign-in UI.

## Setup and rules

- **Prerequisite:** the Drizzle PR (`deps/drizzle-rc6`) is merged, so `main` has `drizzle-orm` and `drizzle-kit` pinned to exact `1.0.0-rc.6` and `docs/adr/0011-drizzle-1-0-rc-pin.md` exists. If `main` still has `1.0.0-beta.24`, **stop and report**.
- Clone `ash-c/mahere` next to `ash-c/home-repo`. Read mahere's `AGENTS.md`, `docs/status.md`, `docs/architecture.md`, `docs/data-model.md` and `docs/adr/0004-better-auth-email-otp.md` first.
- Use Node 24 as given in `.nvmrc` (`>= 24.15`), and npm with the committed `package-lock.json`.
- Branch: `auth`. Open one PR against `main`. Don't merge; Ash approves (CI job `check` must be green).
- Never run `drizzle-kit push` or `migrate` against a hosted database. Generate migrations with `npm run db:generate` and commit them. Never edit existing migrations or `docs/plans/01-foundation.md`.
- Every dependency is pinned exactly and published at least 7 days before it's added (`npm view <pkg>@<version> time --json`).
- The session can't set Netlify secrets. Those are Ash's manual steps (below). If the deploy preview fails only because `BETTER_AUTH_SECRET` is missing, report it rather than working around it.

## Decisions (Ash, 2026-12-08)

| Topic | Decision |
| --- | --- |
| Library | Better Auth `1.7.x` with the Drizzle adapter (pg) and the `emailOTP` plugin. Use `better-auth@1.7.29` (published 2026-11-28), or the newest `1.7.x` that is at least 7 days old at implementation time. Never use 1.8 beta |
| Email provider | **Left open.** Ship an `EmailSender` interface and a console (log-only) sender only. The real provider is a follow-up |
| Sending domain | **Deferred.** All sites use the console sender, and OTP codes are read from the terminal or Netlify function logs |
| Sign-up default | **Open on dev (including deploy previews), closed on prod**, except an allowlist |
| Seeding | Account status template and Free `billing_accounts` row created at sign-up (from the roadmap and ADR 0004) |

## Research findings to rely on

- The `@better-auth/drizzle-adapter` pg provider does not use interactive transactions by default (`transaction ?? false`), so the current `neon-http` serverless driver in `src/server/db/client.ts` works. Switching to `neon-serverless` stays in the Core plan.
- Better Auth supports `baseURL: { allowedHosts, protocol, fallback }` with wildcards (for example `*--mahere-dev.netlify.app` for deploy previews). Without a fallback, unknown hosts throw.
- Rate limiting must use `rateLimit.storage = "database"` (in-memory storage doesn't survive serverless invocations). Rate limits apply only to client HTTP requests, not to `auth.api.*` server calls.
- With `basePath('/api')` on the Hono app, mount Better Auth at `/auth/*`: `app.on(['GET','POST'], '/auth/*', c => auth.handler(c.req.raw))`.
- Email OTP auto-registers unknown emails on `signIn.emailOtp`. `databaseHooks.user.create.before` is therefore the only reliable sign-up gate.
- `@netlify/database` `getDatabase()` returns `{ driver: 'serverless', pool, httpClient }` or `{ driver: 'server', pool }`. `AppDb` is the union of the `neon-http` and `node-postgres` Drizzle types.

## Database (`src/server/db/schema.ts` + one new generated migration)

- **Better Auth core tables:** `user`, `session`, `account`, `verification`, plus `rate_limit` (for database rate-limit storage).
  - Use snake_case column names, consistent with `app_meta.updated_at`.
  - Use Better Auth's default text ids.
  - FKs to `user` use `on delete cascade`.
  - Generate the schema with the Better Auth CLI (`npx auth@<version at least 7 days old> generate`, not added as a dependency), or hand-write it from the docs if the output doesn't fit `drizzle-orm@1.0.0-rc.6`.
- **`status_category` pg enum:** `backlog | unstarted | started | done | cancelled`.
- **`statuses`:**
  - `id uuid pk default gen_random_uuid()`
  - `user_id text not null`, FK to `user.id` with `on delete cascade`
  - `project_id uuid null`, with **no FK yet**. The Core plan adds the FK once `projects` exists.
  - `key text not null`, `name text not null`, `category status_category not null`, `position integer not null`
  - Unique `(user_id, project_id, key)` **NULLS NOT DISTINCT**.
- **`billing_accounts`:** as in `docs/data-model.md`.
  - `user_id text pk`, FK to `user.id` with `on delete cascade`
  - pg enums: `billing_plan` (`free|pro`, default `free`), `billing_source` (`none|subscription|lifetime`, default `none`), `billing_status` (`active|past_due|canceled`, default `active`)
  - Nullable `current_period_end`, `grace_until`, `polar_customer_id`, `polar_subscription_id`
  - `updated_at timestamptz not null default now()`

## Server

- **`src/server/email/sender.ts`:**
  - `export interface EmailSender { send(msg: { to: string; subject: string; text: string }): Promise<void> }`
  - `createConsoleSender(log = console.info)`, which logs `[mahere:email] to=<to> subject=<subject>` and the text (the text includes the code).
- **`src/server/services/signups.ts`:**
  - `getSignupPolicy(db, env)`: the policy is the `app_meta` row `signups` (`{ "mode": "open" | "closed" }`) if present. Otherwise the default is `open` when `env !== "production"` and `closed` in production.
  - `isSignupAllowed(db, email, { env, allowlist })` and `assertSignupAllowed(...)`, which throws `403 { code: "signups_closed" }` when blocked.
  - `allowlist` is parsed from the env var `MAHERE_SIGNUP_ALLOWLIST` (comma-separated, trimmed, compared case-insensitively). It's set in the Netlify UI and never in github-infra, so emails stay out of public repos.
- **`src/server/services/account-defaults.ts`:** `ensureAccountDefaults(db, userId)`, which is idempotent and needs no interactive transaction.
  - Inserts the 5 template statuses (`project_id = null`) with `on conflict do nothing`:
    - `backlog` / Backlog / backlog / 0
    - `todo` / Todo / unstarted / 1
    - `in_progress` / In Progress / started / 2
    - `done` / Done / done / 3
    - `cancelled` / Cancelled / cancelled / 4
  - Inserts the Free `billing_accounts` row with `on conflict do nothing`.
- **`src/server/auth/auth.ts`:** `createAuth({ db, env, secret, sender, allowlist })` returns `betterAuth({...})`.
  - `database: drizzleAdapter(db, { provider: 'pg', schema })`, `basePath: '/api/auth'`, `secret` required.
  - `baseURL`:
    - `allowedHosts`: `mahere-dev.netlify.app`, `mahere-prod.netlify.app`, `*--mahere-dev.netlify.app` and `localhost:*`.
    - `protocol`: `https` for the Netlify hosts and `http` for localhost. Choose this per environment, or use `"auto"` only if verified safe.
    - No fallback.
  - `advanced.cookiePrefix: 'mahere'`. Secure cookies on https.
  - `advanced.ipAddress.ipAddressHeaders: ['x-nf-client-connection-ip']` (verify item 3).
  - `rateLimit`: `{ enabled: true, storage: 'database', customRules: { '/email-otp/send-verification-otp': { window: 60, max: 3 }, '/sign-in/email-otp': { window: 60, max: 5 } } }`.
  - `emailOTP` plugin: `{ otpLength: 6, expiresIn: 300, allowedAttempts: 3, storeOTP: 'hashed', sendVerificationOTP }`.
    - Only `type: 'sign-in'` is used.
    - Skip delivery silently (same API response) when no user exists for the email and `isSignupAllowed` is false. A closed prod therefore never logs codes for strangers.
  - `databaseHooks.user.create.before` calls `assertSignupAllowed`. `databaseHooks.user.create.after` calls `ensureAccountDefaults`.
- **`src/server/http/middleware/session.ts`:**
  - `requireSession`: calls `auth.api.getSession({ headers: c.req.raw.headers })`. Without a session it returns `401 { error: { code: 'unauthenticated', message } }`. With one, it sets `c.var.user` and `c.var.session`.
  - `requireSameOrigin`: on methods other than GET, HEAD and OPTIONS, the `Origin` header must match the request host's origin or an allowed host. Otherwise it returns `403 { error: { code: 'csrf_failed', message } }`.
- **`src/server/http/app.ts`:**
  - `CreateAppOptions` gains `auth?` options (secret, sender, allowlist) or an auth factory.
  - The auth instance is built lazily and memoised from `resolveDb()`, so `/api/health` works without the secret.
  - Mount the Better Auth handler at `/auth/*` before the `/v1` and `/app` routers.
  - Keep the single `onError`. Map domain errors (such as `signups_closed`) to `{ error: { code, message } }` with their status. Pass Better Auth's own responses through unchanged.
- **`src/server/http/app-routes/index.ts`:**
  - Apply `requireSession` and `requireSameOrigin` to all `/api/app/*` routes.
  - `GET /api/app/me` calls `ensureAccountDefaults` (self-heal) and returns `{ user: { id, email, name }, plan }` from `billing_accounts`.
  - Keep the JSON 404 fallback.
- **`netlify/functions/api.ts`:** pass `process.env.BETTER_AUTH_SECRET`, `process.env.MAHERE_SIGNUP_ALLOWLIST` and `createConsoleSender()`. A missing secret causes `/api/auth/*` and `/api/app/*` to return 500, while `/api/health` keeps working.

## Web

- **`src/web/auth/client.ts`:** `createAuthClient({ plugins: [emailOTPClient()] })` from `better-auth/react` (same origin), plus a TanStack Query hook for `GET /api/app/me`.
- **`src/web/routes/sign-in.tsx`:** a two-step Chakra UI form.
  1. Email → `authClient.emailOtp.sendVerificationOtp({ email, type: 'sign-in' })`.
  2. Code → `authClient.signIn.emailOtp({ email, otp })`.
  - Readable errors for `signups_closed`, an invalid code, `TOO_MANY_ATTEMPTS` and 429.
  - Labelled inputs; the code input uses `autocomplete="one-time-code"` and `inputMode="numeric"`.
  - Honours `?redirect=`.
- **`src/web/routes/_authed.tsx`:** a layout whose `beforeLoad` checks the session and redirects to `/sign-in?redirect=<path>` when there isn't one.
- **`src/web/routes/_authed/app.tsx`:** shows "Signed in as {email} · {plan}" and a Sign out button (`authClient.signOut()` → `/`).
- **`/`** stays public with the health indicator, plus a "Sign in" or "Open app" link.
- Regenerate and commit `src/web/routeTree.gen.ts`. Use named exports only, and Chakra primitives and tokens only (no CSS files).

## Tests (Vitest, 80% per file; server tests on `@netlify/database-dev` with `NetlifyDB.start()` + `applyMigrations`)

- **`src/server/auth/auth.test.ts`**, through `createApp(...).request()` with a capturing `EmailSender`:
  - Full flow: send an OTP → capture the code → `POST /api/auth/sign-in/email-otp` → session cookie → `GET /api/app/me` returns 200 with `plan: 'free'`. The DB has exactly 5 template statuses (correct keys, categories and positions) and 1 `billing_accounts` row.
  - With `env: 'production'`:
    - A new non-allowlisted email: sign-in returns 403 `signups_closed`, and the sender captured nothing.
    - An allowlisted email succeeds.
    - An existing user can still sign in.
  - An `app_meta` `signups` row overrides the default in both directions.
  - Rate limit: the 4th send within 60s returns 429.
  - Three wrong codes return `TOO_MANY_ATTEMPTS`.
  - A request with an unlisted `Host` is rejected.
- **`src/server/services/*.test.ts`:** `ensureAccountDefaults` called twice still leaves 5 statuses and 1 billing row; signup policy and allowlist parsing branches.
- **`src/server/http/app-routes` / middleware tests:**
  - `/api/app/me` without a cookie returns 401.
  - A POST with a foreign `Origin` returns 403 `csrf_failed`.
  - Unknown `/api/app/*` paths return a JSON 404.
  - `/api/health` works with no secret configured.
- **`src/server/email/sender.test.ts`:** console sender output.
- **Web** (stubbed `fetch`, real router and QueryClient):
  - Sign-in happy path and each error state.
  - `_authed` redirects to `/sign-in` without a session.
  - The app page shows the email and plan.
  - Sign out returns to `/`.

## Docs (same PR)

- `docs/plans/02-auth.md`: this plan verbatim, prefixed with `> Approved on <date>. This plan is frozen as the approved baseline; see [docs/status.md](../status.md) for current progress and any later changes.`
- `docs/architecture.md`:
  - An Auth section: OTP flow, sign-up gate and allowlist, rate limits, `/api/app` session and same-origin middleware, and the log-only sender.
  - Mark the roadmap's Auth item as in progress or done, as appropriate.
- `docs/data-model.md`: the auth tables, `rate_limit`, `statuses` (project FK deferred to Core) and the `billing_accounts` enums. Note which tables now exist.
- `README.md`:
  - Local dev setup for `BETTER_AUTH_SECRET`. Verify whether `@netlify/vite-plugin` reads `.env` (gitignored) or the linked site's env for emulated functions.
  - Where OTP codes appear (the terminal locally, Netlify function logs when deployed).
- `AGENTS.md`, auth rules:
  - The sign-up gate lives only in `src/server/services/signups.ts`.
  - Every `/api/app` route uses `requireSession` and `requireSameOrigin`.
  - A real email sender must never log codes.
  - `MAHERE_SIGNUP_ALLOWLIST` lives only in the Netlify UI.
- `docs/status.md`:
  - Current phase: Auth.
  - Done / Next.
  - "Changes from plan": the sign-up gate design, the log-only sender, and the `statuses` FK deferral if they depart from ADR 0004 or the foundation plan.
  - The email provider and domain stay in Open decisions.
  - Risk: OTP codes in function logs until a real sender exists.

## Manual steps (Ash, before merging)

1. In the Netlify UI on `mahere-dev` and `mahere-prod`, set `BETTER_AUTH_SECRET` (`openssl rand -base64 32`, a different value per site), scoped to Functions and all deploy contexts.
2. In the Netlify UI on `mahere-prod`, set `MAHERE_SIGNUP_ALLOWLIST=<Ash's email>`.

## Rollout

1. Check the deploy preview:
   - Sign in using a code from the function log.
   - `GET /api/app/me` returns 200 with `plan: 'free'`.
   - A 4th OTP request within a minute returns 429.
   - `/api/health` is OK.
2. Merge (Ash). Repeat the checks on `https://mahere-dev.netlify.app`.
3. Ash runs `npm run promote`. On `https://mahere-prod.netlify.app`:
   - A non-allowlisted email gets `signups_closed`, and no code appears in the logs.
   - The allowlisted email signs in.
4. A small follow-up status PR: Done entries with links, verification notes, and Netlify credit usage (about 15 credits per production deploy per site).

## Verification

- [ ] `npm ci && npm run check` passes locally (lint, format:check, typecheck, test:coverage at 80% per file, build).
- [ ] CI job `check` on the PR is green.
- [ ] Every new dependency version is pinned exactly and was published at least 7 days earlier. List them with publish dates in the PR body.
- [ ] One new migration is generated by `npm run db:generate`, and no existing migration changed.
- [ ] Rollout step 1 passed on the deploy preview, with the evidence pasted in the PR (after Ash has set the secret).

## Things to verify during implementation (unconfirmed)

1. The Better Auth CLI output or adapter schema type-checks with `drizzle-orm@1.0.0-rc.6` and the `AppDb` union type.
2. `npm install better-auth` succeeds with no ERESOLVE and no `--legacy-peer-deps`.
3. Netlify sets `x-nf-client-connection-ip` on function requests and overwrites client-supplied values. If not, choose the correct header or `trustedProxies`, and record the choice in status.md.
4. Netlify forwards the original `Host` header to the function, so `baseURL.allowedHosts` resolves on deploy previews.
5. Throwing `APIError('FORBIDDEN', { code: 'signups_closed' })` (or equivalent) from `user.create.before` surfaces that code to the client.
6. How local `npm run dev` provides `BETTER_AUTH_SECRET` and `MAHERE_ENV` to the emulated function.

## Risks

- OTP codes appear in Netlify function logs on every site until a real email sender exists. Only Ash's Netlify account can read them, and a closed prod doesn't log codes for non-allowlisted emails. A real sender and verified domain must exist before prod sign-ups open.
- Dev is open to sign-ups but unusable for strangers, since they can't see their codes. Rate limits bound DB writes.
- Rate limiting is per IP only. Per-email throttling comes with the real email provider.
- `drizzle-orm@1.0.0-rc.6` is still a pre-release (ADR 0011).
- `statuses.project_id` has no FK until Core adds `projects`.
