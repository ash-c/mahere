> Approved on 2026-12-16. This plan is frozen as the approved baseline; see [docs/status.md](../status.md) for current progress and any later changes.

# Mahere: Core — schema and transaction-capable driver

Add the Core domain tables (`projects`, `items`, `item_events`), wire the deferred `statuses.project_id -> projects.id` foreign key, and switch the serverless database driver in `src/server/db/client.ts` from `drizzle-orm/neon-http` to `drizzle-orm/neon-serverless` so interactive `db.transaction()` calls work in Netlify Functions as well as locally and in CI.

## Setup and rules

- **Prerequisite:** Observability is merged to `main` ([ash-c/mahere#8](https://github.com/ash-c/mahere/pull/8)).
- Clone `ash-c/mahere` next to `ash-c/home-repo`. Read `AGENTS.md`, `docs/status.md`, `docs/data-model.md`, and ADRs [0002](../adr/0002-netlify-database-drizzle.md), [0008](../adr/0008-status-template-live-inheritance.md), and [0011](../adr/0011-drizzle-1-0-rc-pin.md) first.
- Use Node 24 as given in `.nvmrc` (`>= 24.15`), and npm with the committed `package-lock.json`.
- Branch: `core/db`. Open one PR against `main`. Don't merge; Ash approves (CI job `check` must be green).
- Never run `drizzle-kit push` or `drizzle-kit migrate` against a hosted database. Generate exactly one new migration with `npm run db:generate` and commit it. Existing migrations under `netlify/database/migrations/` are immutable.
- Keep `drizzle-orm` and `drizzle-kit` pinned to exact `1.0.0-rc.6` (ADR 0011). Every new dependency must be pinned to an exact version published at least 7 days earlier (`npm view <pkg>@<version> time --json`).
- Never edit approved plans in `docs/plans/`.

## Decisions (Ash, 2026-12-16)

| Topic | Decision |
| --- | --- |
| Core split | Core ships as four sequential PRs (`04-core-db` -> `05-core-api` -> `06-core-ui` -> `07-core-e2e`), one per area |
| Serverless driver | Switch `src/server/db/client.ts`'s serverless branch from `drizzle-orm/neon-http` to `drizzle-orm/neon-serverless` using `dbConnection.pool` so interactive transactions work in Netlify Functions |
| `item_events` FKs | Keep `project_id` and `item_id` as **plain nullable `uuid` columns with no foreign keys** so the append-only event log survives project and item deletes (the Webhooks plan may tighten later if needed) |
| Prod promotion | Deferred until pre-launch; merge to `main` and verify on `mahere-dev` only |

## Research findings to rely on

- `drizzle-orm/neon-http` uses Neon's stateless HTTP endpoint and does not support interactive `db.transaction()` calls needed by Core (copy-on-write status customisation, template-delete reassignment, monotonic `item_seq` allocation, and atomic `item_events` writes).
- `@netlify/database@2.0.4` returns `{ driver: 'serverless', pool, httpClient }` in Netlify Functions and `{ driver: 'server', pool }` locally and in `@netlify/database-dev` tests.
- `@neondatabase/serverless` is currently installed transitively via `@netlify/database@2.0.4`; importing types or configuring it directly warrants adding it as an exact-pinned direct dependency if needed.
- Node 24 ships a built-in global `WebSocket`, so `@neondatabase/serverless` `Pool` should not require a `ws` polyfill in Netlify Functions (verify item 2).
- Local and CI server tests only exercise the `server` (`node-postgres`) branch of `createDb()`; deployed Netlify Functions exercise the `serverless` (`neon-serverless`) branch. A serverless driver bug passes `npm run check` and only surfaces as a 503 on the deploy preview's `/api/health`.

## Database (`src/server/db/schema.ts` + one new generated migration)

Add the three Core tables and complete `statuses` using snake_case column names and `timestamp(..., { withTimezone: true })` consistent with existing tables:

- **`projects`:**
  - `id`: `uuid('id').primaryKey().defaultRandom()`
  - `userId`: `text('user_id').notNull().references(() => user.id, { onDelete: 'cascade' })`
  - `key`: `text('key').notNull()`
  - `name`: `text('name').notNull()`
  - `description`: `text('description').notNull().default('')`
  - `itemSeq`: `integer('item_seq').notNull().default(0)`
  - `statusesCustomizedAt`: `timestamp('statuses_customized_at', { withTimezone: true })` (nullable)
  - `archivedAt`: `timestamp('archived_at', { withTimezone: true })` (nullable)
  - `lockedAt`: `timestamp('locked_at', { withTimezone: true })` (nullable)
  - `createdAt`: `timestamp('created_at', { withTimezone: true }).notNull().defaultNow()`
  - `updatedAt`: `timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()`
  - Unique constraint: `unique('projects_user_key_unique').on(table.userId, table.key)`
- **`statuses` (update existing definition):**
  - Add `.references(() => projects.id, { onDelete: 'cascade' })` to `projectId` (column stays nullable; `null` = account template).
  - Add index: `index('statuses_user_project_idx').on(table.userId, table.projectId)`.
  - Preserve existing `unique('statuses_user_project_key_unique').on(table.userId, table.projectId, table.key).nullsNotDistinct()`.
- **`items`:**
  - `id`: `uuid('id').primaryKey().defaultRandom()`
  - `projectId`: `uuid('project_id').notNull().references(() => projects.id, { onDelete: 'cascade' })`
  - `number`: `integer('number').notNull()`
  - `title`: `text('title').notNull()`
  - `description`: `text('description').notNull().default('')`
  - `statusId`: `uuid('status_id').notNull().references(() => statuses.id)`
  - `priority`: `integer('priority').notNull().default(0)` (0–4)
  - `rank`: `text('rank').notNull()`
  - `dueOn`: `date('due_on')` (nullable)
  - `completedAt`: `timestamp('completed_at', { withTimezone: true })` (nullable)
  - `createdAt`: `timestamp('created_at', { withTimezone: true }).notNull().defaultNow()`
  - `updatedAt`: `timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()`
  - Unique constraint: `unique('items_project_number_unique').on(table.projectId, table.number)`
- **`item_events`:**
  - `id`: `uuid('id').primaryKey().defaultRandom()`
  - `userId`: `text('user_id').notNull().references(() => user.id, { onDelete: 'cascade' })`
  - `projectId`: `uuid('project_id')` (nullable, **no FK**)
  - `itemId`: `uuid('item_id')` (nullable, **no FK**)
  - `type`: `text('type').notNull()`
  - `payload`: `jsonb('payload').notNull().default({})`
  - `createdAt`: `timestamp('created_at', { withTimezone: true }).notNull().defaultNow()`
  - Index: `index('item_events_user_created_idx').on(table.userId, table.createdAt)`

Run `npm run db:generate` once and verify the generated SQL adds the three tables, constraints, indexes, and the `statuses.project_id` FK cleanly without modifying earlier migrations.

## Driver (`src/server/db/client.ts`)

- Replace the `drizzle-orm/neon-http` import with `drizzle-orm/neon-serverless`:
  - When `dbConnection.driver === 'serverless'`, return `drizzleNeonServerless({ client: dbConnection.pool })`.
  - When `dbConnection.driver === 'server'`, keep returning `drizzleNodePostgres({ client: dbConnection.pool })`.
- If direct typing or runtime imports from `@neondatabase/serverless` are needed, add it as an exact-pinned direct dependency (published at least 7 days earlier; align with the version used by `@netlify/database@2.0.4`).
- Keep `export type AppDb = ReturnType<typeof createDb>;` and confirm both union branches expose compatible `db.transaction(...)` and query methods so services and Better Auth's `drizzleAdapter` type-check cleanly.

## Tests (Vitest, 80% per file; server tests on `@netlify/database-dev`)

- **`src/server/db/client.test.ts`:**
  - Update the `NETLIFY_DB_DRIVER=serverless` test to assert `createDb()` returns a `neon-serverless` Drizzle instance backed by `dbConnection.pool` (rather than the HTTP client function).
  - Add integration tests against `@netlify/database-dev` (`server` / `node-postgres` branch) verifying `db.transaction()`:
    - Commit persists inserted rows.
    - Throwing inside the transaction rolls back all writes.
    - Existing `$client.end()` teardown continues to work cleanly.
- **`src/server/db/schema.test.ts`:**
  - Assert table names, FKs (`projects.user_id` cascade, `statuses.project_id` cascade, `items.project_id` cascade, `items.status_id`, `item_events.user_id` cascade, and **no** FKs on `item_events.project_id` / `item_events.item_id`), unique constraints (`projects_user_key_unique`, `items_project_number_unique`, `statuses_user_project_key_unique`), and indexes (`statuses_user_project_idx`, `item_events_user_created_idx`).
  - Verify against `@netlify/database-dev` after `applyMigrations` that `projects`, `items`, `item_events`, and the `statuses.project_id` FK exist in PostgreSQL.

## Docs (same PR)

- **`docs/status.md`:**
  - Update Done and Next to record plan 04 complete, note the `statuses.project_id` FK blocker is resolved, note the `neon-serverless` driver switch is complete, and record Netlify credit usage after deploy.
- **`docs/data-model.md`:**
  - Mark `projects`, `items`, `item_events`, and the `statuses.project_id -> projects.id` FK as created in Core DB, matching exact column types and constraints.

## Manual steps

None specific to this PR. Note that the Netlify Personal-plan upgrade (37 / 300 Free credits remaining as of 2026-12-14) should be completed before running deploy previews if credits are exhausted.

## Rollout

1. Check the deploy preview on `mahere-dev`:
   - Confirm Netlify applies the new migration to the preview DB branch cleanly in the deploy log.
   - `GET /api/health` returns `200 {"status":"ok","env":"development","db":"ok"}` — this is the critical check proving `drizzle-orm/neon-serverless` works inside Netlify Functions.
   - Confirm existing `/api/auth/get-session` and unauthenticated `/api/app/me` (`401`) continue to work.
2. Merge (Ash). Repeat the `/api/health` check on `https://mahere-dev.netlify.app`.
3. Prod promotion (`npm run promote`) is deferred until pre-launch.

## Verification

- [ ] `npm ci && npm run check` passes locally (lint, format:check, typecheck, test:coverage at 80% per file, build).
- [ ] CI job `check` on the PR is green.
- [ ] Any new direct dependency (e.g. `@neondatabase/serverless`) is pinned to an exact version published at least 7 days earlier and listed with its publish date in the PR body.
- [ ] `npm run db:generate` produces exactly one new migration; no existing migrations were modified.
- [ ] Deploy preview `/api/health` returns `200` with `db: "ok"` (evidence pasted in the PR).

## Things to verify during implementation (unconfirmed)

1. `dbConnection.pool` returned by `@netlify/database@2.0.4` in `serverless` mode is a `@neondatabase/serverless` `Pool` instance compatible with `drizzle-orm/neon-serverless` at `drizzle-orm@1.0.0-rc.6`.
2. Node 24's global `WebSocket` works inside Netlify Functions without configuring `neonConfig.webSocketConstructor` or installing `ws`.
3. `$client.end()` teardown in tests and `AppDb` union type-checking with `db.transaction()` and `better-auth`'s `drizzleAdapter` compile cleanly under `tsc --noEmit -p tsconfig.server.json`.
4. `npm run db:generate` generates clean `ALTER TABLE statuses ADD CONSTRAINT ...` SQL for the deferred `project_id` FK without dropping/recreating the existing `NULLS NOT DISTINCT` unique constraint.

## Risks

- Serverless driver incompatibilities do not fail local/CI tests (which run `node-postgres`); the deploy preview `/api/health` check is mandatory before merging.
- If `statuses` already has rows with non-null `project_id` on `mahere-dev`, adding the FK would fail — currently no code writes non-null `project_id`, so all existing rows are `NULL` account templates.
- `drizzle-orm@1.0.0-rc.6` remains a pre-release (ADR 0011).
