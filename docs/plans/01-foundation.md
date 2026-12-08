> Approved on 2026-12-08. This plan is frozen as the approved baseline; see [docs/status.md](../status.md) for current progress and any later changes.

# Mahere: project foundation (repo, Netlify, architecture, scaffold)

Set up the foundation for Mahere, a task tracker for solo devs: the GitHub repo through github-infra, separate `mahere-dev` and `mahere-prod` Netlify sites with Netlify Database, written architecture and ADRs (public/private API split, MCP parity, statuses, Polar subscriptions with entitlements, PostHog observability, Featurebase support), and a scaffold (Vite React SPA, Hono API on Netlify Functions, Drizzle) with CI and a DB-backed health check. Feature work comes in later plans.

## Decisions so far

| Topic | Decision |
| --- | --- |
| Name | **Mahere** (te reo Māori for plan/map). Repo `ash-c/mahere`, public |
| Netlify sites | `mahere-dev` (dev) and `mahere-prod` (prod); both free on 2026-12-06. A custom domain redirecting to `mahere-prod` comes later through github-infra `custom_domain` |
| Audience | Public SaaS for solo devs. Each account is isolated: no teams or sharing. 1 user has many projects, 1 project has many items |
| Architecture | Vite + React 19 SPA (TanStack Router + TanStack Query, Chakra UI 3), with a Hono API in Netlify Functions. MCP and webhook workers are separate functions sharing one service layer |
| API surfaces | **Public API** (`/api/v1`) = **MCP**, exactly, covering projects, project statuses and items only. A **private app API** (`/api/app`, session only) handles everything else: account, account status template, API keys, webhooks, billing, support |
| Statuses | Default set (Backlog, Todo, In Progress, Done, Cancelled), each mapped to a fixed category. **Account template + per-project override, live inherit:** a project uses the account template until its statuses are first edited, then it gets its own copy. Customising statuses is a paid feature. Project statuses get full CRUD in the public API and MCP; the account template is edited only through the private API |
| Subscriptions | **Polar** as merchant of record (it handles worldwide VAT/GST and chargebacks; Better Auth plugin). Tiers: **Free, Pro (monthly and annual), Lifetime** (a one-off purchase granting Pro forever). Prices are decided later |
| Free limits | Max projects (**archived projects count**); no custom statuses; no webhooks; lower API/MCP rate limits and fewer API keys. Numbers are placeholders in config |
| Downgrade | **Grace period, then read-only overflow.** No data is deleted (details below) |
| Error tracking + replay | **PostHog only, US cloud** (free tier: 100k exceptions, 5k web replays, 1M events a month; collection stops at the cap, never billed). Covers the SPA and the Hono functions. Also used for product analytics and feature flags |
| Customer support | **Featurebase Free** (Messenger chat, inbox, help centre of up to 50 articles, 1 feedback board, 1 roadmap, public changelog; 1 seat) **plus** an in-app **"Report a problem"** form in the private API that emails Ash with verified account context |
| Database | Netlify Database (managed Postgres). Migrations apply on deploy; each preview gets a DB branch |
| Netlify plan | Switch team `ash-c` to the **credit-based Free** plan now, and upgrade to **Personal** before opening sign-ups |
| DB layer | Drizzle through `drizzle-orm/netlify-db`. `drizzle-orm` and `drizzle-kit` are pinned to an **exact** `@beta` version published at least 7 days earlier |
| Auth (later plan) | Better Auth with email OTP. Email provider decided later; dev logs codes |
| UI | Chakra UI 3, matching the portfolio and its ADR 0001 |
| First scope | **Foundation only.** Features, observability and support integrations come in later plans |

### Environment model

- **`mahere-dev`:** production branch `main`. Deploy previews are on for PRs, so each preview's DB branch is copied from **dev** data and never contains production user data. Branch deploys are off. Once those integrations exist, it uses the Polar **sandbox** and a PostHog **dev** project.
- **`mahere-prod`:** production branch `release/prod`. Deploy previews and branch deploys are off. Uses Polar **production** and the PostHog **prod** project. Both PostHog projects fit in one free organisation, which shares the free allowance.
- **Promotion to prod** is a fast-forward push, `git push origin main:release/prod`, wrapped in an npm script `promote`. The existing github-infra `release branches` ruleset blocks deletion of and force pushes to `release/*`, so prod only moves forward along `main`'s history, and only with code that has passed PR review and CI. This avoids the merge-commit and strict up-to-date loop that a `main → production` PR flow would cause with the current branch protection.
- **Separate databases:** each site has its own (2 of the Free plan's 3), and each gets its own monthly quota of 48 compute units.
- **Credits:** each production deploy costs 15 credits per site, so a merge to `main` costs 15 and a promotion costs 15. Deploy previews don't count as production deploys but do use compute and bandwidth.

## Architecture (documented in the scaffold, built in later plans)

### Surfaces

| Surface | Path | Auth | Contents |
| --- | --- | --- | --- |
| Web UI (SPA) | `/*` | Session cookie | Static on CDN with SPA fallback. Calls both the public and private APIs |
| **Public API** | `/api/v1/*` | `Authorization: Bearer mahere_…` API key **or** session cookie (the UI uses it too) | Projects, project statuses, items. Nothing else |
| **Private app API** | `/api/app/*` | Session cookie **only**; API keys rejected (401); same-origin/CSRF check on mutations | Account/profile, account status template, API keys, webhooks + delivery logs, billing (checkout, portal, entitlements and usage), support reports, settings |
| Auth | `/api/auth/*` | n/a | Better Auth handler, including the Polar plugin's webhook receiver (signature-verified) |
| Health | `/api/health` | none | Liveness + DB check (foundation) |
| **MCP** | `/mcp` (POST only, stateless Streamable HTTP) | Bearer API key; Better Auth MCP/OAuth 2.1 later | **Exactly the public API operations** as tools |
| Webhook delivery | n/a (event-driven) | Signs outbound requests with HMAC-SHA256 | Async Workloads function (fallback: background function + scheduled retry sweep) |
| PostHog ingest proxy | `/ingest/*` | n/a | Netlify proxy rewrite to `us.i.posthog.com` (and `us-assets.i.posthog.com` for static assets), so ad blockers don't drop error and replay data. Uses Netlify bandwidth |

### Public API = MCP: one operation registry

The public surface is defined once, so REST, MCP and OpenAPI can't drift:

```ts
// src/server/operations/types.ts (shape, built in the Public API plan)
type Operation<I, O> = {
  name: string;                 // e.g. "items.create" → MCP tool "create_item"
  method: "GET" | "POST" | "PATCH" | "DELETE";
  path: string;                 // e.g. "/projects/:projectId/items"
  summary: string;              // OpenAPI summary + MCP tool description
  input: z.ZodType<I>;          // path + query + body merged
  output: z.ZodType<O>;
  requires?: Entitlement;       // e.g. "customStatuses"
  handler: (ctx: AuthedContext, input: I) => Promise<O>;
};
```

- `src/server/http/public.ts` mounts every registered operation under `/api/v1`. `src/server/mcp/server.ts` registers every operation as an MCP tool. The OpenAPI document is generated from the same list.
- A test asserts that the set of REST operations equals the set of MCP tools.
- Private routes in `src/server/http/app-routes/` are plain Hono routes. They're intentionally **not** in the registry, so they can never leak into MCP or OpenAPI.
- Planned public operations:
  - **Projects:** list, get, create, update, archive, unarchive, delete.
  - **Project statuses:** list (resolved, so a project still on the template returns the template statuses), create, update, reorder, delete (requires a `reassignTo` status).
  - **Items:** list (filter by status, category, priority or text), get by id or `KEY-123`, create, update, move (status + rank), delete.

### Layering

```
src/web/                 React SPA → typed clients for /api/v1 and /api/app
  observability/         PostHog browser init, error boundary, replay masking config
  support/               Featurebase Messenger loader, "Report a problem" dialog
src/shared/              zod schemas + types shared by web, API, MCP (DTOs, event payloads)
src/server/
  db/                    Drizzle schema + client
  services/              domain logic; the only layer that touches db; all queries scoped by user_id
  entitlements/          plan definitions, limit checks, usage counts
  operations/            public operation registry (REST + MCP + OpenAPI)
  http/                  Hono app: public.ts, app-routes/, middleware (auth, errors, rate limits)
  mcp/                   MCP server built from operations
  events/                domain events → webhook fan-out
  observability/         posthog-node client + captureException helper used by onError
netlify/functions/       thin entry points: api.ts, mcp.ts, webhook-deliver.ts
netlify/database/migrations/   Drizzle-generated SQL, auto-applied on deploy
```

### Statuses: account template with live inheritance

- `statuses` rows belong to a user and either have `project_id = null` (the **account template**) or a specific project (a **project override**).
- `projects.statuses_customized_at` is null until the project's statuses are first edited. While it's null, the project **resolves to the account template** and its items reference template status rows. Template edits apply to these projects live.
- **Copy-on-write:** the first status edit on a project runs in one transaction. It copies the template rows into project-owned rows that keep the same `key`, remaps the project's items to the new rows, sets `statuses_customized_at`, and then applies the edit. The status **ids change once** at this point. To keep API and MCP clients stable:
  - Each status has a stable per-project `key` slug (`backlog`, `todo`, `in_progress`, …).
  - Items expose `status: { id, key, name, category }`.
  - Write operations accept `statusKey` or `statusId`.
  - Fires a `project.statuses_customized` event.
- Deleting a status, whether a template status (which affects every non-customised project) or a project status, requires a `reassignTo` target, and all affected items move in one transaction. At least one status per category `unstarted` and `done` must remain.
- A "reset to account template" action on a project is planned (it remaps by `key`, else asks for a target).
- **Free accounts:** the account template and project statuses are fixed to the defaults. Status write operations return `403 { code: "plan_required", entitlement: "customStatuses" }`. The template is seeded at sign-up.

### Subscriptions and entitlements

- **Provider:** Polar as MoR, through the Better Auth Polar plugin (customer created at sign-up, hosted checkout and customer portal, webhooks update local state). Polar reviews accounts before payouts and pays out via Stripe Connect Express.
- **Our DB is the source of truth for entitlements.** Polar webhooks only update `billing_accounts`, so a provider switch touches only the sync and checkout code.
- **Plans** are defined in code (`src/server/entitlements/plans.ts`). The numbers are placeholders, to be tuned in the billing plan:

  | Entitlement | Free | Pro / Lifetime |
  | --- | --- | --- |
  | `maxProjects` (incl. archived) | 3 | unlimited |
  | `customStatuses` | false | true |
  | `maxWebhooks` | 0 | 20 |
  | `maxApiKeys` | 1 | 10 |
  | `apiRatePerMinute` (REST + MCP share one bucket) | 60 | 600 |

- **Enforcement** happens in the service layer. Every create or write checks entitlements and usage (`count(*)` of the user's projects, webhooks and keys), and the error codes are the same across REST, MCP and the UI.
- **Lifetime** is a Polar one-time product that sets `plan = pro`, `source = lifetime`, with no period end.
- **Downgrade flow:**
  - Cancellation keeps Pro until `current_period_end`.
  - A failed payment (`past_due`) keeps Pro until `grace_until = failure + 14 days` (the number is tunable).
  - After that, the account becomes Free with **read-only overflow**:
    - Projects beyond `maxProjects`, ranked by most recently updated at the moment of downgrade, get `locked_at`. They stay readable but reject writes (`403 project_locked`).
    - Custom statuses keep working but become uneditable.
    - Webhooks are paused (`paused_reason = plan`).
    - API keys beyond the limit are disabled, keeping the newest.
  - Upgrading clears every lock immediately. Nothing is ever deleted.

### Observability: PostHog (US cloud)

- **Browser:** `posthog-js`, initialised in `src/web/observability/` with `api_host: "/ingest"` and `ui_host: "https://us.posthog.com"`.
  - Exception autocapture is on, plus a React error boundary that calls `posthog.captureException`.
  - After sign-in, `posthog.identify(user.id)` sends the user id and plan only, never the email. `posthog.reset()` runs on sign-out.
- **Replay privacy:** a session recording would otherwise capture private task content.
  - `session_recording: { maskAllInputs: true, maskTextSelector: "*" }`, so every bit of text and every input is masked. Recordings show layout and interactions only.
  - Network capture records URLs and timings only, with no request or response bodies or headers.
  - Recording is **disabled on auth routes** (sign-in, OTP entry) and on billing pages.
  - Element ids and classes still show which control was clicked.
- **Server:** `posthog-node` in `src/server/observability/`.
  - Hono `app.onError` calls `captureException(err, distinctId = userId ?? "anonymous", { route, method, requestId, env })` and then returns the usual JSON error.
  - Delivery waits on the function's `context.waitUntil` (or an awaited `flush()`), so events aren't lost when a serverless function freezes. If `waitUntil` isn't available through the Hono adapter, fall back to `await posthog.flush()` before responding.
  - The MCP and webhook functions use the same helper.
  - Expected domain errors (4xx such as `plan_required` and `not_found`) are **not** reported. Only 5xx errors and unexpected throws are.
- **Readable stack traces:** source maps are generated at build and uploaded with the PostHog CLI during the Netlify build, tagged with the commit SHA. The source map files are removed from `dist` after upload, so they're never published.
- **Config:**
  - Non-secret per-site env vars in github-infra: `VITE_POSTHOG_KEY` (the public project token) and `VITE_POSTHOG_ENABLED`, which is off for deploy previews and local dev unless explicitly set.
  - Netlify UI only: `POSTHOG_PERSONAL_API_KEY`, used for the source map upload.
  - The server reuses the same project token. `posthog-node` only needs the public token for capture.
- **Free-tier safety:** the free plan stops ingesting at the cap. Replay sampling is configurable (start at 100%) and has a minimum duration, so very short sessions aren't recorded.

### Customer support: Featurebase + "Report a problem"

- **Featurebase Messenger widget** (Free plan), loaded lazily by `src/web/support/` for signed-in users and on the public marketing/docs pages.
  - Provides live chat into Ash's Featurebase inbox (mobile app for notifications), a help centre (up to 50 articles, starting with API/MCP docs and billing FAQs), **1 public feedback board** for feature requests and votes, **1 public roadmap**, and a **public changelog**. On Free, changelog emails are limited to 15 a month.
  - **Limitation:** identity verification ("automatic user authentication") is paid-only. Chat users are therefore unverified, and the widget may prefill name and email for convenience but is **not trusted** for account actions.
  - Featurebase branding stays on Free.
- **"Report a problem" form** (`POST /api/app/support/reports`, session only):
  - Fields: category (`bug` | `billing` | `account` | `other`) and a message of up to 5k characters.
  - The server attaches verified context: user id, email, plan, billing status, app version (commit SHA), and the current PostHog session id and replay URL.
  - Emails all of this to a support address through the email provider chosen in the Auth plan.
  - Each report is stored in `support_reports` so it isn't lost if email fails. Reports are rate-limited per user (e.g. 5 per hour).
  - Free and paid users alike can use it. **Billing and account issues go here**, and the help centre says so.
- **Later upgrade path:** Featurebase Growth adds the email channel, identity verification and integrations; alternatively, move to Chatwoot. The form is ours, so it keeps working either way.

### Privacy and compliance implications

- The privacy policy (Launch plan) lists sub-processors: Netlify (hosting, DB), Polar (billing, MoR), PostHog (US: analytics, errors, replay), Featurebase (support), and the email provider.
- A cookie/consent notice is needed for PostHog. Use `persistence: "localStorage+cookie"` with an opt-out toggle in account settings. Consider `opt_out_capturing_by_default` for EU visitors if required; final legal review happens at launch.
- The Content Security Policy (Launch plan) must allow the `/ingest` proxy, PostHog assets, and Featurebase script, frame and API domains.

### Data model (draft, `docs/data-model.md`; tables created in later plans)

- `user`, `session`, `account`, `verification`: Better Auth core tables. `apikey` comes from the Better Auth API key plugin.
- `billing_accounts`: `user_id` pk, `plan` (`free`|`pro`), `source` (`none`|`subscription`|`lifetime`), `status` (`active`|`past_due`|`canceled`), `current_period_end`, `grace_until`, `polar_customer_id`, `polar_subscription_id`, `updated_at`.
- `projects`: `id` uuid, `user_id`, `key` (e.g. `WEB`, unique per user), `name`, `description`, `item_seq`, `statuses_customized_at`, `archived_at`, `locked_at`, timestamps.
- `statuses`: `id`, `user_id`, `project_id` (null = account template), `key` (slug, unique per `(user_id, project_id)`), `name`, `category` (enum: `backlog`, `unstarted`, `started`, `done`, `cancelled`), `position`.
- `items`: `id` uuid, `project_id`, `number` (per-project sequence, shown as `WEB-12`), `title`, `description` (markdown), `status_id` (a template or project status), `priority` (0–4), `rank` (fractional-index string), `due_on`, `completed_at`, timestamps.
- `item_events`: append-only activity log feeding item history and webhooks.
- `webhooks`: `id`, `user_id`, `project_id` (null = user-level), `url`, `secret` (encrypted at rest), `events[]`, `active`, `paused_reason`.
- `webhook_deliveries`: `webhook_id`, `event_id`, `status`, `attempts`, `last_response_code`, `next_attempt_at`.
- `support_reports`: `id`, `user_id`, `category`, `message`, `context` jsonb (plan, app version, PostHog session/replay URL), `emailed_at`, `created_at`.
- `app_meta`: key/value settings (e.g. sign-up open). **Created in the foundation migration.**

### Webhook design notes (for the later plan)

- Events: `project.*`, `project.statuses_customized`, `status.*`, `item.created`, `item.updated`, `item.status_changed`, `item.deleted`. User-level hooks receive events from all of the user's projects; project-level hooks receive that project's events only. Webhooks are **managed only through the private API and UI**.
- Each delivery sends `Mahere-Signature: t=…,v1=HMAC-SHA256(secret, t.body)`, `Mahere-Event`, and `Mahere-Delivery` (an idempotency id), with exponential backoff and a delivery log.
- SSRF guards: HTTPS only; reject private, loopback and link-local addresses after DNS resolution; enforce timeouts and response size limits.

## Implementation steps (this plan)

Every code change goes through a PR. Branch protection requires an approving review from someone other than the author and enforces it for admins, so Ash approves PRs written by the agent.

### Step 1: github-infra PR A (create the repo)

- `repos.auto.tfvars`: add
  ```hcl
  "mahere" = {
    description = "Mahere: a task tracker for solo devs, with an API, MCP server, and webhooks."
    topics      = ["task-tracker", "kanban", "netlify", "react", "typescript"]
    branch_protection = {
      required_checks = ["check"]
    }
  }
  ```
- Verify with `terraform fmt -check -recursive -diff` and `terraform validate -no-color`. The CI plan comment should show **only** creates for `github_repository.this["mahere"]`, `github_branch_default.this["mahere"]`, `github_branch_protection.default["mahere"]` and `github_repository_ruleset.release_branches["mahere"]`: no other changes and no destroys.
- `required_checks = ["check"]` blocks merges until a CI job named `check` passes. The scaffold PR adds it and reports on its own PR.

### Step 2: Manual Netlify steps (Ash, in the UI)

1. **Switch team `ash-c` to the credit-based Free plan** (Usage & billing → Plan details → Change team plan). This is **irreversible**. The portfolio shares the 300-credit hard cap, and if credits run out every site pauses.
2. Create **`mahere-dev`** from `ash-c/mahere`: production branch `main`, deploy previews on, branch deploys off, build settings empty (`netlify.toml` provides them).
3. Create **`mahere-prod`** from `ash-c/mahere`: production branch `release/prod`, deploy previews off, branch deploys off.
4. No secrets are needed for the foundation. `BETTER_AUTH_SECRET`, the email provider key, the Polar tokens and `POSTHOG_PERSONAL_API_KEY` come in later plans and are set in the Netlify UI per site, never in github-infra.

Ash can create the PostHog (US) and Featurebase accounts at any time; they're needed by the Observability and Launch plans, not by the foundation.

### Step 3: github-infra PR B (Netlify sites)

Open this after both sites exist.
- `netlify.auto.tfvars`: add
  ```hcl
  # Hosts the mahere repository's main branch (dev environment).
  "mahere-dev" = {
    env_vars = {
      MAHERE_ENV     = { value = "development" }
      PUBLIC_APP_URL = { value = "https://mahere-dev.netlify.app" }
    }
  }
  # Hosts the mahere repository's release/prod branch (production).
  "mahere-prod" = {
    env_vars = {
      MAHERE_ENV     = { value = "production" }
      PUBLIC_APP_URL = { value = "https://mahere-prod.netlify.app" }
    }
  }
  ```
- The plan comment should show only creates for the 4 `netlify_environment_variable` resources.
- The PostHog public env vars are added in a later github-infra PR, as part of the Observability plan.

### Step 4: mahere scaffold PR (branch `foundation`)

**Tooling** (portfolio conventions unless noted)
- `package.json`:
  - `"name": "mahere"`, `"type": "module"`, npm with a committed lockfile, `engines.node: 24`.
  - Scripts: `dev` (`vite` + `@netlify/vite-plugin` for function and DB emulation), `build`, `lint`, `lint:fix`, `format`, `format:check`, `typecheck`, `test`, `test:watch`, `test:coverage`, `db:generate` (`drizzle-kit generate`), `promote` (`git push origin main:release/prod`), and `check` (lint → format:check → typecheck → test:coverage → build).
- Dependencies at current stable versions, each published at least 7 days earlier and none floating: `react`, `react-dom`, `@chakra-ui/react`, `@emotion/react`, `@tanstack/react-router` (+ `@tanstack/router-plugin`, file-based), `@tanstack/react-query`, `hono`, `zod`, `@netlify/database`, `drizzle-orm` (**exact beta**). Dev: `vite`, `@vitejs/plugin-react`, `@netlify/vite-plugin`, `@netlify/functions`, `drizzle-kit` (**exact beta**), `@netlify/database-dev`, `typescript`, `@types/node`, `vitest`, `@vitest/coverage-v8`, `jsdom`, Testing Library, ESLint 9 + typescript-eslint, react, react-hooks, jsx-a11y and import plugins, `prettier`, `eslint-config-prettier`. **No PostHog or Featurebase packages yet.**
- ESLint: no default exports, except in `netlify/functions/**` and root config files. Netlify Functions need a default export. Ignore the generated `routeTree.gen.ts` in lint, Prettier and coverage.
- TypeScript strict, with separate web (DOM) and server (Node) configs, both run by `typecheck`.

**App skeleton**
- `src/web/`: bootstrap, Chakra provider + `theme.ts`, TanStack Router root layout, an index route showing "Mahere" and live API health from `GET /api/health` via TanStack Query, and a not-found route.
- `src/server/http/app.ts`:
  - A Hono app built by `createApp({ db })` with `basePath('/api')` and a JSON error handler (`{ error: { code, message } }`). The error handler is a single `onError`, so the Observability plan can add `captureException` in one place.
  - `GET /health` → `200 { status: "ok", env: MAHERE_ENV, db: "ok" }`, after running `select count(*) from app_meta` through Drizzle. If the check fails it returns **503** `{ status: "error", env, db: "error" }`.
  - Empty sub-routers mounted at `/v1` (`http/public.ts`) and `/app` (`http/app-routes/index.ts`), each returning a JSON 404 for unknown paths, so the public/private split exists from day one.
- `netlify/functions/api.ts`: `export default handle(app)` (`hono/netlify`), with `export const config = { path: "/api/*" }`.
- `src/server/db/schema.ts`: `app_meta` (`key text pk`, `value jsonb not null`, `updated_at timestamptz not null default now()`).
- `src/server/db/client.ts`: `drizzle({ schema })` from `drizzle-orm/netlify-db`.
- `drizzle.config.ts` with `out: "netlify/database/migrations"`. Generate and commit the first migration. **Never** run `drizzle-kit push` or `migrate` against a hosted DB.
- Empty `src/server/{services,entitlements,operations,mcp,events,observability}/` directories are **not** created now. The architecture doc describes them, and they're added in the plans that fill them.
- `netlify.toml`: `npm run build`, publish `dist`, `NODE_VERSION = "24"`, SPA redirect `/* → /index.html 200`.
- `.gitignore`: `node_modules`, `dist`, `coverage`, `.netlify`.

**Tests** (80% per production file; Playwright with axe comes in the Core plan)
- `src/server/http/app.test.ts`:
  - `app.request()` against `@netlify/database-dev` (`NetlifyDB.start()` + `applyMigrations`): `/api/health` returns 200 with `db: "ok"`.
  - With an injected db that throws: 503 with `db: "error"`.
  - `/api/v1/nope` and `/api/app/nope` return JSON 404s.
- `src/web/**/*.test.tsx`: render the index route with a real router and QueryClient and a stubbed `fetch`. Assert the visible healthy and unhealthy text, and cover the not-found route.
- Fallback if `@netlify/database-dev` doesn't work in Actions: a `postgres:17` service container. Record whichever is used in AGENTS.md.

**CI:** `.github/workflows/ci.yml` with a job **`check`** (`ubuntu-latest`, 10-minute timeout, `contents: read`, checkout with `persist-credentials: false`, setup-node pinned to the portfolio's SHAs, Node 24, npm cache, `npm ci`, `npm run check`, coverage artifact kept 7 days). Runs on `pull_request` and `push` to `main`.

**Docs**
- `README.md`: what Mahere is, local dev, environments and promotion. Links to `docs/plans/` and `docs/status.md`.
- **`docs/plans/01-foundation.md`:** this approved plan, copied verbatim with a header recording the approval date and pointing to `status.md` for later changes. It's frozen as the baseline: deviations go in `status.md`, never into the plan. Each later phase's approved plan is added alongside it (`02-auth.md`, `03-observability.md`, …).
- **`docs/status.md`:** a living status report, updated in every PR that changes scope or progress. Sections:
  - **Current phase**, with a one-line summary and the last-updated date.
  - **Done:** a checklist of completed steps with PR links, e.g. github-infra PR A and B, and the scaffold PR.
  - **Next:** the next 3–5 concrete steps, starting with the rest of the foundation and then the roadmap's next phase (Auth).
  - **Changes from plan:** each deviation from a plan, with the date, what changed, why, and a link to the ADR or PR. For example, using a Postgres service container if `@netlify/database-dev` doesn't work in CI, or pinning a different Drizzle beta. Starts with "None yet", plus any deviations found while building the foundation.
  - **Open decisions:** copied from the plan's list. Each is ticked off with the decision and its ADR when resolved.
  - **Blockers / risks:** anything waiting on Ash, such as the manual Netlify steps, account sign-ups or secrets.
- `AGENTS.md`:
  - Commands and conventions.
  - Layering rules: services own the DB; every query is scoped by `user_id`; entitlement checks live in services.
  - **API rules:** public operations go only through the operation registry and must stay limited to projects, statuses and items. Account, keys, webhooks, billing and support go in `/api/app`. Every public operation is also an MCP tool.
  - **Observability rules:** never send task content, emails or secrets to PostHog; replay keeps all text masked; report only 5xx and unexpected errors.
  - DB and migration rules, environments and `promote`, the dependency script, the Drizzle beta pin caveat.
  - **Status rule:** every PR that completes a step, changes scope or departs from a plan updates `docs/status.md` in the same PR. Approved plans in `docs/plans/` are never edited.
- `docs/architecture.md`: surfaces, the operation registry, layering, the status inheritance model, entitlements and the downgrade flow, webhooks, observability, support, privacy, the roadmap.
- `docs/data-model.md`: the draft model above.
- `docs/adr/` (from `../home-repo/docs/adr/0000-template.md`):
  - `0001-spa-plus-hono-api.md`: SPA + Hono; TanStack Start and React Router 7 rejected.
  - `0002-netlify-database-drizzle.md`
  - `0003-two-site-environments.md`
  - `0004-better-auth-email-otp.md` (email provider open)
  - `0005-chakra-ui.md`
  - `0006-public-api-mcp-parity.md`: one operation registry for REST, MCP and OpenAPI; projects, statuses and items only; a private session-only app API for everything else.
  - `0007-polar-billing-entitlements.md`: Polar as MoR (alternatives: Paddle, which has approval and no plugin; Stripe direct, which means owning global tax; Stripe Managed Payments, which doesn't onboard NZ sellers; Lemon Squeezy, which is shutting down on 2027-03-31). Local entitlements as the source of truth; Free, Pro and Lifetime; the grace and read-only downgrade.
  - `0008-status-template-live-inheritance.md`: live inheritance with copy-on-write, stable `key`s, and reassign-on-delete.
  - `0009-posthog-observability.md`: PostHog for errors, replay and analytics, on US cloud. Alternatives considered:
    - Sentry Developer: best error tooling, but 5k errors, 50 replays and 1 user.
    - Sentry + PostHog: two SDKs and two vendors.
    - LogRocket Free: best replay, but only 1k sessions, and the paid tier starts at around $83/month.

    Also records the masking and privacy rules, and that Sentry's free plan can be added later for errors if PostHog's error tracking proves too thin.
  - `0010-featurebase-support.md`: Featurebase Free plus our own report form. Alternatives considered:
    - Crisp Free: capped at 100 profiles.
    - Chatwoot Hacker: 500 conversations a month and 30-day history, but can be self-hosted.
    - Intercom: no free plan.
    - tawk.to

    Also records why billing and account issues go through the verified form.

### Step 5: First deploys and promotion

1. Merge the scaffold PR. `mahere-dev` builds `main`, provisions its database and applies the migration before publishing.
2. Run `npm run promote` (this creates `release/prod`). `mahere-prod` builds, provisions its own DB and applies the migration.

### Step 5b: mahere status PR

- After both sites are serving, a small PR updates `docs/status.md`: foundation steps marked done with links, actual deviations recorded, Next set to the Auth plan, and credit usage noted.

### Step 6: home-repo PR

- `AGENTS.md` "Other Repos": add `mahere` ("task tracker for solo devs: React SPA + Hono API on Netlify with Netlify Database", path `/home/ash/projects/mahere`, clone `git@github.com:ash-c/mahere.git`, "read its AGENTS.md and docs/adr/ first").

## Files to create or modify

- `github-infra/repos.auto.tfvars`: `mahere` entry (PR A).
- `github-infra/netlify.auto.tfvars`: `mahere-dev`, `mahere-prod` entries (PR B).
- `mahere/*`: new scaffold (configs, `netlify.toml`, `src/**`, `netlify/functions/api.ts`, `netlify/database/migrations/*`, `.github/workflows/ci.yml`, `README.md`, `AGENTS.md`, `docs/plans/01-foundation.md`, `docs/status.md`, `docs/**` including 10 ADRs).
- `home-repo/AGENTS.md`: Other Repos entry.

## Verification / acceptance criteria

- [ ] PR A plan shows only the 4 `mahere` repo creates. After apply, `main` is protected and requires `check`, and the `release/*` ruleset exists.
- [ ] `ash-c` is on the credit-based Free plan, and `https://ashcrockett.netlify.app` still serves.
- [ ] Both sites exist with the branches and preview settings above. PR B plan shows only the 4 env var creates.
- [ ] `npm ci && npm run check` passes locally (Node 24) and in CI as `check`.
- [ ] On the scaffold PR's deploy preview on `mahere-dev`:
  - `curl -si …/api/health` returns `200`, `application/json`, `{"status":"ok","env":"development","db":"ok"}`.
  - `…/api/v1/nope` and `…/api/app/nope` return JSON 404s.
  - `/some/deep/link` returns the SPA not-found route (HTML 200).
- [ ] The deploy log shows the migration applied, and `https://mahere-dev.netlify.app/api/health` is OK after merge.
- [ ] After `npm run promote`, `https://mahere-prod.netlify.app/api/health` returns `env: "production"`, `db: "ok"`. A force push to `release/prod` is rejected.
- [ ] ADRs 0009 and 0010 and the architecture doc reflect the PostHog and Featurebase decisions, including the masking rules and the verified-form rule for billing issues.
- [ ] `docs/plans/01-foundation.md` matches the approved plan.
- [ ] After the first deploys and promotion, `docs/status.md` is updated in a final small PR:
  - **Done** lists every foundation step with its PR link.
  - **Next** points to the Auth plan.
  - **Changes from plan** lists every deviation found during the foundation.
  - **Open decisions** matches the plan.
- [ ] Netlify credit usage checked after the first deploys and noted in `status.md`.

## Things to verify during implementation (unconfirmed)

1. Path-configured functions (`/api/*`) take precedence over the SPA redirect. If not, add an explicit `/api/*` rewrite before it.
2. `@netlify/database-dev` runs in GitHub Actions. If not, use the Postgres service container.
3. DB provisioning on the first production deploy of `mahere-prod`, which has no previews. If it 401s on `createSiteDatabase`, stop and report rather than work around it.
4. `hono/netlify` works with Functions v2 and `config.path`, and whether it exposes `context.waitUntil`. This matters for the PostHog server flush in the Observability plan.
5. The pinned Drizzle beta is at least 7 days old and includes `netlify-db`.
6. Pushing `release/prod` isn't blocked by `main`'s protection (only the `release/*` ruleset applies).

## Risks and considerations

- **Free plan limits:** 300 credits shared with the portfolio, with a hard cap that pauses every site, and 48 compute units per DB per month. Upgrade to Personal before launch. The plan switch is irreversible. The `/ingest` proxy adds Netlify bandwidth, which is small but worth watching.
- **Netlify Database and the Drizzle adapter are new.** The adapter is beta-only, so pin exact versions.
- **Live status inheritance** is the most complex part of the domain. Status ids change once on customisation, so the API must lead with stable `key`s. Template deletes affect many projects and must be transactional with reassignment.
- **"Archived projects count"** means free users must delete a project to free a slot. Make the UI clear about this.
- **Polar fees** (5% + 50¢, +1.5% on non-US cards) take a large share of a cheap monthly plan. Consider annual and lifetime pricing. A Polar rate or terms change is contained by the local entitlements layer.
- **Lifetime** purchases mean ongoing hosting costs with no recurring revenue. Price accordingly or cap the number sold.
- **Session replay and private data:** masking must stay on. A config regression could leak task content to PostHog, so the Observability plan adds a test that asserts the masking config.
- **PostHog error tracking** is less mature than Sentry's. The fallback is to add Sentry Developer (free) for errors only.
- **Featurebase Free** has 1 seat, branding, no email channel and no verified identity. Its free-tier terms could change; the in-house form is the safety net.
- **Data in the US** (PostHog and Polar): disclose it in the privacy policy, and review it if EU users become significant.
- Migrations are immutable once applied, so breaking changes use expand → migrate → contract.
- Promotion is a manual fast-forward push.
- Use the te reo Māori name respectfully.

## Roadmap (later plans, each planned separately)

1. **Auth:** Better Auth (Drizzle adapter, migrations), email OTP with a pluggable sender (logs in dev), the email provider choice and DNS, OTP rate limits, the sign-up toggle in `app_meta`, account status template seeded at sign-up, `billing_accounts` row defaulting to Free.
2. **Observability:**
   - PostHog dev and prod projects (US).
   - A github-infra PR adding `VITE_POSTHOG_KEY` and `VITE_POSTHOG_ENABLED` per site.
   - The `/ingest` proxy rewrite, browser init with replay masking and auth-route exclusion, and an error boundary.
   - `posthog-node` in Hono `onError` (5xx only) with flush handling.
   - Source map upload and removal in the Netlify build.
   - Identify on sign-in and reset on sign-out.
   - Tests for the masking config, the "4xx not reported" rule, and capture on 5xx.
3. **Core:** services for projects, statuses (live inheritance, copy-on-write, reassign) and items. Entitlements module with plan config and enforcement (Pro set manually in the DB for testing). Board UI (Chakra + dnd-kit, fractional ranks), item detail, account template settings in `/api/app`, Playwright with axe.
4. **Public API + MCP:** operation registry, `/api/v1` from the registry, API keys (Better Auth plugin, `mahere_` prefix, `maxApiKeys`), rate limits per entitlement, OpenAPI + docs page, `/mcp` built from the registry with an API-key bearer, and the REST and MCP parity test. MCP OAuth after that.
5. **Billing:** Polar via the Better Auth plugin (sandbox on dev, production on prod), Pro monthly and annual plus a Lifetime product, checkout and portal in `/api/app`, webhook sync into `billing_accounts`, the grace period, read-only overflow locking and unlock, billing UI, prices.
6. **Webhooks:** private management API and UI, user- and project-level subscriptions, the `maxWebhooks` entitlement and pause on downgrade, `item_events` fan-out, signed delivery via Async Workloads (check availability), retries, delivery log, SSRF guards.
7. **Support + launch hardening:**
   - Support:
     - Featurebase workspace with Messenger, help centre articles, feedback board, roadmap and changelog.
     - The lazy widget loader.
     - `support_reports` table + `POST /api/app/support/reports` + the "Report a problem" dialog, attaching the PostHog replay URL.
   - Launch hardening:
     - Personal plan.
     - Custom domain redirecting to `mahere-prod`.
     - Security headers and a CSP covering PostHog and Featurebase.
     - Privacy policy (listing sub-processors), terms and cookie notice.
     - Backups review and credit monitoring.

## Open decisions (not blocking the foundation)

- OTP email provider and verified sending domain (this also delivers support reports).
- Free, Pro and Lifetime prices, and the final numeric free limits.
- Custom domain.
- Final webhook event catalogue.
- MCP OAuth timing and API key lifecycle details.
- The exact Drizzle beta version.
- The final grace-period length.
- Support inbox address.
- Whether EU visitors default to opted-out of PostHog.
