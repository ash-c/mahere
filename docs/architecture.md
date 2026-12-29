# Mahere architecture

Mahere is a public SaaS task tracker for solo developers. Each account is isolated (no teams or sharing): one user has many projects, and one project has many items.

## Surfaces

| Surface              | Path                                          | Auth                                                                                  | Contents                                                                                                                                                     |
| -------------------- | --------------------------------------------- | ------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Web UI (SPA)         | `/*`                                          | Session cookie                                                                        | Static Vite + React 19 SPA on Netlify CDN with SPA fallback. Calls both the public and private APIs.                                                         |
| Public API           | `/api/v1/*`                                   | Session cookie (interim); Bearer `mahere_...` API key or session cookie in Public API | Projects, project statuses, items. Nothing else.                                                                                                             |
| Private app API      | `/api/app/*`                                  | Session cookie only; API keys rejected (401); same-origin/CSRF check on mutations     | Account/profile, account status template, API keys, webhooks + delivery logs, billing (checkout, portal, entitlements and usage), support reports, settings. |
| Auth                 | `/api/auth/*`                                 | n/a                                                                                   | Better Auth handler, including the Polar plugin's signature-verified webhook receiver.                                                                       |
| Health               | `/api/health`                                 | none                                                                                  | Liveness and database connectivity check.                                                                                                                    |
| MCP                  | `/mcp` (POST only, stateless Streamable HTTP) | Bearer API key (Better Auth MCP/OAuth 2.1 later)                                      | Exactly the public API operations exposed as MCP tools.                                                                                                      |
| Webhook delivery     | Event-driven                                  | Signs outbound requests with HMAC-SHA256                                              | Async Workloads function (fallback: background function + scheduled retry sweep).                                                                            |
| PostHog ingest proxy | `/ingest/*`                                   | n/a                                                                                   | Netlify proxy rewrite to `us.i.posthog.com` (and `us-assets.i.posthog.com` for static assets).                                                               |

## Public API and MCP parity

Until the Public API plan introduces the shared operation registry (`src/server/operations/`), API keys, and `/mcp`, `/api/v1/*` is temporarily mounted as plain session-only Hono routes (`requireSameOrigin` + `requireSession`) in `src/server/http/public.ts` (`projects.ts`, `statuses.ts`, `items.ts`). Once the registry lands, the public surface is defined once so REST, MCP, and OpenAPI cannot drift:

- `src/server/http/public.ts` mounts every registered operation under `/api/v1`.
- `src/server/mcp/server.ts` registers every operation as an MCP tool.
- The OpenAPI specification is generated from the same registry.
- A test asserts that the set of REST operations equals the set of MCP tools.
- Private routes in `src/server/http/app-routes/` (including `/api/app/status-template`) are plain Hono routes and are never added to the registry.

Implemented Core public routes (`/api/v1`, interim session-only):

- **Projects (`src/server/http/public/projects.ts`):** `GET /projects`, `POST /projects`, `GET /projects/:project`, `PATCH /projects/:project`, `POST /projects/:project/archive`, `POST /projects/:project/unarchive`, `DELETE /projects/:project`.
- **Project statuses (`src/server/http/public/statuses.ts`):** `GET /projects/:project/statuses` (resolved from account template when uncustomised), `POST /projects/:project/statuses`, `PATCH /projects/:project/statuses/:status`, `POST /projects/:project/statuses/reorder`, `DELETE /projects/:project/statuses/:status?reassignTo=...`.
- **Items (`src/server/http/public/items.ts`):** `GET /projects/:project/items` (filter by status, category, priority, or escaped substring `q`), `POST /projects/:project/items`, `GET /items/:item` (UUID or `KEY-123`), `PATCH /items/:item`, `POST /items/:item/move` (status + fractional-index rank), `DELETE /items/:item`.

## Core services and entitlements

- **`src/server/entitlements/plans.ts`:** defines `PLANS`, `getEntitlements(db, userId)`, `assertCapability`, and `assertWithinLimit`, throwing `DomainError('plan_required', message, 403, { entitlement })`.
- **`src/server/services/locks.ts` and `events.ts`:** `lockAccount(tx, userId)` runs `ensureAccountDefaults` then locks the user's `billing_accounts` row `FOR UPDATE` to serialise per-user count and status-invariant checks. Every mutating service runs inside `db.transaction(...)` and appends an `item_events` row via `appendEvent` in the same transaction.
- **`src/server/services/projects.ts`:** user-scoped CRUD with immutable uppercase keys, `maxProjects` enforcement counting archived projects, `403 project_locked` write guards (delete remains allowed on locked projects), and cascade delete.
- **`src/server/services/statuses.ts`:** template CRUD (`/api/app/status-template`) and project status CRUD (`/api/v1/projects/:project/statuses`). Both enforce `customStatuses` entitlement, `422 invalid_status_invariant` (at least one `unstarted` and one `done` status), exact-set reorder, transactional `reassignTo` with `completed_at` transitions, and position compaction. Project status writes lock the project row, enforce `403 project_locked`, perform copy-on-write on first edit (`ensureProjectStatuses`), and translate stale template status UUIDs via `key`.
- **`src/server/services/items.ts`:** user-scoped item CRUD and `moveItem` with per-project `item_seq` allocation, `fractional-indexing` ranks, `KEY-123` refs, and `completed_at` transitions on entering/leaving `done`.

## Layering

```text
src/web/                 React SPA -> typed clients for /api/v1 and /api/app
  observability/         PostHog browser init, error boundary, replay masking config
  support/               Featurebase Messenger loader, "Report a problem" dialog
src/shared/              Zod schemas and types shared by web, API, and MCP
src/server/
  db/                    Drizzle schema and client
  services/              Domain logic; sole layer touching DB; all queries scoped by user_id
  entitlements/          Plan definitions, limit checks, usage counts
  operations/            Public operation registry (REST + MCP + OpenAPI)
  http/                  Hono app: public.ts, app-routes/, middleware (auth, errors, rate limits)
  mcp/                   MCP server built from operations
  events/                Domain events -> webhook fan-out
  observability/         posthog-node client and captureException helper used by onError
netlify/functions/       Thin entry points: api.ts, mcp.ts, webhook-deliver.ts
netlify/database/migrations/   Drizzle-generated SQL, auto-applied on deploy
```

Only the directories used by the foundation scaffold exist initially; later plans add the remaining directories when they implement them.

## Auth (Better Auth + email OTP)

- **OTP flow:** Passwordless sign-in via Better Auth's `emailOTP` plugin (`otpLength: 6`, `expiresIn: 300`, `allowedAttempts: 3`, `storeOTP: 'hashed'`, `type: 'sign-in'` only), mounted at `/api/auth/*` with `cookiePrefix: 'mahere'` and `baseURL.allowedHosts` (`mahere-dev.netlify.app`, `mahere-prod.netlify.app`, `*--mahere-dev.netlify.app`, `localhost:*`, `localhost`) with no fallback.
- **Sign-up gate and allowlist:** `src/server/services/signups.ts` checks `app_meta` key `signups` (`{ "mode": "open" | "closed" }`), defaulting to `open` when `env !== 'production'` and `closed` in production. Emails in `MAHERE_SIGNUP_ALLOWLIST` (comma-separated, case-insensitive, configured only in the Netlify UI) are always allowed. `sendVerificationOTP` silently skips delivery for disallowed unknown emails so closed production never logs codes for strangers; `databaseHooks.user.create.before` enforces the gate and returns `403 { code: 'signups_closed' }`.
- **Account seeding:** `databaseHooks.user.create.after` and `GET /api/app/me` (self-heal) call idempotent `ensureAccountDefaults` to seed the 5 default account template statuses (`project_id = null`) and a Free `billing_accounts` row.
- **Rate limits:** Stored in PostgreSQL (`rate_limit` table, `storage: 'database'`) keyed by `x-nf-client-connection-ip`: `/email-otp/send-verification-otp` allows 3 requests per 60s and `/sign-in/email-otp` allows 5 requests per 60s.
- **Private `/api/app/*` middleware:** Every `/api/app/*` route runs `requireSameOrigin` (rejects non-safe methods without a matching same-origin or allowed-host `Origin` header with `403 csrf_failed`) and `requireSession` (verifies the session cookie via `auth.api.getSession`, returning `401 unauthenticated` otherwise).
- **Email sender:** Uses the `EmailSender` interface in `src/server/email/sender.ts` with a log-only console sender (`[mahere:email] ...`) until a real transactional provider and verified sending domain are chosen.

## Statuses: account template with live inheritance

- `statuses` rows belong to a user and either have `project_id = null` (the account template) or a specific `project_id` (a project override).
- Default statuses (Backlog, Todo, In Progress, Done, Cancelled) map to fixed categories (`backlog`, `unstarted`, `started`, `done`, `cancelled`) and are seeded at sign-up.
- While `projects.statuses_customized_at` is null, the project resolves to the account template and its items reference template status rows. Template edits apply live to all inheriting projects.
- On the first status edit for a project, a single transaction copies the template rows into project-owned rows keeping the same `key`, remaps the project's items, sets `statuses_customized_at`, applies the edit, and emits `project.statuses_customized`.
- Because status IDs change once on customisation, each status has a stable per-project `key` slug, items expose `status: { id, key, name, category }`, and writes accept `statusKey` or `statusId`.
- Deleting any status requires a `reassignTo` target in the same transaction; at least one `unstarted` and one `done` status must remain.
- Free accounts use fixed defaults; status write operations return `403 { code: "plan_required", entitlement: "customStatuses" }`.

## Subscriptions and entitlements

- Polar is the Merchant of Record via the Better Auth Polar plugin (hosted checkout, customer portal, webhooks).
- Mahere's own `billing_accounts` table is the source of truth for entitlements; Polar webhooks only update `billing_accounts`.
- Plans are defined in code (`src/server/entitlements/plans.ts`):

  | Entitlement                                   | Free  | Pro / Lifetime |
  | --------------------------------------------- | ----- | -------------- |
  | `maxProjects` (incl. archived)                | 3     | unlimited      |
  | `customStatuses`                              | false | true           |
  | `maxWebhooks`                                 | 0     | 20             |
  | `maxApiKeys`                                  | 1     | 10             |
  | `apiRatePerMinute` (REST + MCP shared bucket) | 60    | 600            |

- Entitlement checks live in the service layer so REST, MCP, and UI return identical error codes.
- **Downgrade flow:** cancellation retains Pro until `current_period_end`; failed payments (`past_due`) retain Pro for a 14-day grace period (`grace_until`). Afterward, the account moves to Free with read-only overflow: excess projects (ranked by most recently updated) receive `locked_at` (`403 project_locked` on writes), custom statuses become uneditable, webhooks pause (`paused_reason = plan`), and excess API keys are disabled (keeping the newest). Upgrading clears all locks immediately; no data is ever deleted.

## Webhooks

- Events: `project.*`, `project.statuses_customized`, `status.*`, `item.created`, `item.updated`, `item.status_changed`, `item.deleted`.
- User-level hooks receive events from all projects; project-level hooks receive only that project's events. Managed strictly through `/api/app`.
- Outbound requests include `Mahere-Signature: t=...,v1=HMAC-SHA256(secret, t.body)`, `Mahere-Event`, and `Mahere-Delivery`, with exponential backoff retries and delivery logs.
- SSRF protections: HTTPS only; reject private, loopback, and link-local IPs after DNS resolution; strict timeouts and response size caps.

## Observability (PostHog US cloud)

- **Proxy (`netlify.toml`):** `/ingest/static/*` proxies to `https://us-assets.i.posthog.com/static/:splat` and `/ingest/*` proxies to `https://us.i.posthog.com/:splat` (both listed before the SPA fallback).
- **Browser (`src/web/observability/posthog.ts`, `posthog-js`):** initialised in `src/web/main.tsx` only when `VITE_POSTHOG_ENABLED === 'true'` and `VITE_POSTHOG_KEY` is set. Uses `api_host: '/ingest'`, `ui_host: 'https://us.posthog.com'`, `persistence: 'localStorage+cookie'`, `capture_pageview: 'history_change'`, `capture_exceptions: true`, and `person_profiles: 'identified_only'`. `ErrorBoundary` (`src/web/observability/ErrorBoundary.tsx`) wraps `RouterProvider` and captures render errors. `identifyUser(user.id, plan)` runs in the authed shell (`src/web/components/AppShell.tsx`, rendered by `_authed.tsx`) after `useMe` succeeds, so every signed-in page identifies the user (never sending email); `resetPosthog()` runs on sign-out.
- **Replay privacy and opt-out:** `session_recording` sets `maskAllInputs: true`, `maskTextSelector: '*'`, `recordHeaders: false`, and `recordBody: false`. `App.tsx` subscribes to TanStack Router's `onResolved` event and stops session recording on routes in `RECORDING_PAUSED_ROUTES` (`/sign-in`; Billing will add its routes later) and resumes it elsewhere. `/app/settings` includes a per-browser Privacy switch wired to `posthog.opt_out_capturing()` / `opt_in_capturing()` / `has_opted_out_capturing()`.
- **Server (`src/server/observability/posthog.ts`, `posthog-node`):** `createPosthogReporter` wraps `PostHog` (`host: 'https://us.i.posthog.com'`, `flushAt: 1`, `flushInterval: 0`) and returns a no-op reporter when disabled or missing a key. Hono `app.onError` reports non-`DomainError` unexpected throws and 5xx errors only (never `DomainError` or `/api/health` 503 responses) with `distinctId: c.get('user')?.id ?? 'anonymous'` and `route`, `method`, `env`, and `x-nf-request-id` (when present), awaiting `reporter.flush()` before responding because Netlify freezes the function once the response is sent. `c.env.context.waitUntil` is available as an alternative but is not used yet.
- **Source maps (`vite.config.ts`):** `@posthog/rollup-plugin` is enabled only when both `POSTHOG_API_KEY` and `POSTHOG_PROJECT_ID` are set, uploading hidden source maps tagged with `releaseName: 'mahere'` and `releaseVersion: process.env.COMMIT_REF`, and deleting `.map` files from `dist` after upload. A failed upload also deletes the maps and fails the build (`sourcemaps.failOnError` default). Local, CI, and deploy-preview builds omit the plugin and emit no `.map` files.
- **Enablement:** `VITE_POSTHOG_ENABLED=true` is configured only in the `production` deploy context on `mahere-dev` and `mahere-prod` (off for local dev and deploy previews unless explicitly set in `.env`).

## Customer support (Featurebase + in-app report form)

- **Featurebase Free:** lazily loaded Messenger widget, help centre (up to 50 articles), 1 public feedback board, 1 roadmap, and public changelog. Because automatic identity verification is paid-only, Featurebase chat is treated as unverified and never trusted for account or billing actions.
- **"Report a problem" form (`POST /api/app/support/reports`, session only):** accepts category (`bug` | `billing` | `account` | `other`) and a message (up to 5k chars), attaches verified server context (user ID, email, plan, billing status, commit SHA, PostHog session/replay URL), stores the report in `support_reports`, emails the support inbox, and rate-limits per user. **All billing and account issues go through this verified form.**

## Privacy and compliance

- Privacy policy (Launch plan) lists sub-processors: Netlify, Polar, PostHog (US), Featurebase, and the email provider.
- PostHog uses `persistence: "localStorage+cookie"` with a consent notice and account-level opt-out toggle.
- Launch CSP covers `/ingest`, PostHog assets, and Featurebase script, frame, and API domains.

## Roadmap

1. **Auth (done):** Better Auth + email OTP with separate sign-up (first name only) and sign-in flows, 30-day rolling sessions (refreshed daily, 5-min signed cookie cache), sign-up toggle in `app_meta`, default status template seeding, Free `billing_accounts` row.
2. **Observability (done on dev; prod project deferred):** PostHog dev project, `/ingest` proxy, browser init + masking + error boundary + opt-out toggle, `posthog-node` in `onError`, source maps.
3. **Core (plans 04–07):** `04-core-db` and `05-core-api` done (projects, statuses with live inheritance/copy-on-write/reassignment, items, entitlements enforcement, interim session-only `/api/v1` and `/api/app/status-template` routes); `06-core-ui` (board UI) and `07-core-e2e` (Playwright + axe) next.
4. **Public API + MCP:** Operation registry, `/api/v1`, API keys, rate limits, OpenAPI, `/mcp`, parity tests.
5. **Billing:** Polar plugin, checkout/portal, webhook sync, grace period and read-only overflow locking, billing UI.
6. **Webhooks:** Private management API/UI, `item_events` fan-out, signed delivery, retries, SSRF guards.
7. **Support + launch hardening:** Featurebase widget, `support_reports` + form, Personal plan, custom domain, CSP/security headers, privacy policy/terms.
8. **Passkeys (future):** add WebAuthn passkeys through Better Auth's passkey plugin as a phishing-resistant, faster sign-in method alongside email OTP. OTP stays the fallback and handles account recovery. Planned separately, after launch hardening.
