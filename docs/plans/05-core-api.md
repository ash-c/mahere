> Approved on 2026-12-16. This plan is frozen as the approved baseline; see [docs/status.md](../status.md) for current progress and any later changes.

# Mahere: Core — services, entitlements, and routes

Implement the Core backend domain for Mahere: plan definitions and entitlement checks, transactional services for projects, statuses (account template with live inheritance, copy-on-write customisation, and transactional reassignment), and items (per-project sequence numbers, fractional-index ordering, and atomic `item_events` logging), shared Zod DTOs, private `/api/app/status-template` routes, and interim session-authenticated `/api/v1` routes.

## Setup and rules

- **Prerequisite:** Plan [04-core-db](04-core-db.md) is merged to `main` so `projects`, `items`, `item_events`, the `statuses.project_id` FK, and the `neon-serverless` driver exist.
- Clone `ash-c/mahere` next to `ash-c/home-repo`. Read `AGENTS.md`, `docs/status.md`, `docs/architecture.md`, `docs/data-model.md`, and ADRs [0006](../adr/0006-public-api-mcp-parity.md), [0007](../adr/0007-polar-billing-entitlements.md), and [0008](../adr/0008-status-template-live-inheritance.md) first.
- Use Node 24 as given in `.nvmrc` (`>= 24.15`), and npm with the committed `package-lock.json`.
- Branch: `core/api`. Open one PR against `main`. Don't merge; Ash approves (CI job `check` must be green).
- Layering rules (from `AGENTS.md`):
  - `src/server/services/` owns all database access. HTTP routes never query the DB directly.
  - Every service query is scoped by `user_id`.
  - Entitlement and plan limit checks live in the service layer so REST, MCP, and UI share identical rules and error codes.
- Every new dependency is pinned to an exact version published at least 7 days earlier (`npm view <pkg>@<version> time --json`).
- No new DB migration is expected in this plan (schema was completed in plan 04).

## Decisions (Ash, 2026-12-16)

| Topic | Decision |
| --- | --- |
| `/api/v1` auth and routing | Plain Hono routes in `src/server/http/public.ts` under `requireSameOrigin` + `requireSession` for Core; the shared operation registry (`src/server/operations/`), API keys, and MCP move to the Public API plan |
| Account status template | Stays on private `/api/app/status-template` routes per ADR 0006 (never mounted on `/api/v1`) |
| `item_events` | Full writes from day one: every project, status, and item mutation appends an `item_events` row inside the same DB transaction |
| Pro testing | Toggle `billing_accounts.plan = 'pro'` manually in the DB during testing until the Billing plan adds Polar |
| Item ordering | Use `fractional-indexing` (exact pin, >= 7 days old) for string ranks |
| Prod promotion | Deferred until pre-launch; merge to `main` and verify on `mahere-dev` only |

## Research findings to rely on

- `src/server/errors.ts` defines `DomainError(code, message, status)`, and `src/server/http/app.ts` maps `DomainError` in `app.onError` without reporting it to PostHog. Extending `DomainError` with optional `details?: Record<string, unknown>` lets `plan_required` include `entitlement` in the error JSON without breaking existing 4xx handling.
- `src/server/http/middleware/session.ts` already exports `requireSameOrigin`, `requireSession(resolveAuth)`, and `AppVariables`, and `src/server/http/app.ts` already mounts `createPublicRoutes()` at `/api/v1`.
- Plan 04 provides `db.transaction()` on both `neon-serverless` (Functions) and `node-postgres` (local/CI tests), enabling atomic copy-on-write, template-delete reassignment, sequence allocation, and `item_events` writes.

## Entitlements and error details

- **`src/server/errors.ts` and `src/server/http/app.ts`:**
  - Add optional `readonly details?: Record<string, unknown>` as the 4th constructor parameter on `DomainError`.
  - In `app.onError`, spread `err.details` into the error payload: `{ error: { code: err.code, message: err.message, ...err.details } }`. Keep `DomainError` excluded from PostHog error reporting.
- **`src/server/entitlements/plans.ts`:**
  - Define `PLANS`:
    - `free`: `{ maxProjects: 3, customStatuses: false, maxWebhooks: 0, maxApiKeys: 1, apiRatePerMinute: 60 }`
    - `pro`: `{ maxProjects: null, customStatuses: true, maxWebhooks: 20, maxApiKeys: 10, apiRatePerMinute: 600 }`
  - `getEntitlements(db, userId)`: reads `billing_accounts.plan` (defaulting to `'free'`) and returns `{ plan, limits: PLANS[plan] }`.
  - `assertEntitled` helper(s) for boolean capabilities (e.g. `customStatuses`) and numeric limits (e.g. `maxProjects`), throwing `new DomainError('plan_required', message, 403, { entitlement })` so error JSON carries `{ error: { code: 'plan_required', message, entitlement: 'customStatuses' } }`.

## Services (`src/server/services/`)

Every mutating service method runs in `db.transaction(...)` and appends an `item_events` row (`userId`, `projectId`, `itemId`, `type`, `payload`) in the same transaction.

- **`src/server/services/projects.ts`:**
  - `listProjects(db, userId, { archived?: 'active' | 'archived' | 'all' })`: defaults to active (`archived_at IS NULL`); supports filtering archived or all.
  - `getProject(db, userId, idOrKey)`: resolves by UUID or case-insensitive project `key` (normalised uppercase); throws `404 not_found` when absent or owned by another user.
  - `createProject(db, userId, { key, name, description? })`:
    - Validates `key` (uppercase alphanumeric slug, e.g. `^[A-Z][A-Z0-9]{1,9}$`, trimmed/uppercased); `key` is immutable after creation.
    - Counts **all** projects for `userId` (including archived) against `maxProjects`; throws `403 plan_required` (`entitlement: 'maxProjects'`) if at or over limit.
    - Rejects duplicate `(user_id, key)` with `409 conflict`.
    - Appends `project.created`.
  - `updateProject(db, userId, idOrKey, { name?, description? })`: rejects if `locked_at` is set (`403 project_locked`); updates `updated_at`; appends `project.updated`.
  - `archiveProject` / `unarchiveProject`: rejects if `locked_at` is set (`403 project_locked`); sets/clears `archived_at` and updates `updated_at`; appends `project.updated` (with `{ archived: true | false }`).
  - `deleteProject(db, userId, idOrKey)`: deletes the project (cascades project `statuses` and `items`); appends `project.deleted` with `projectId` preserved in `item_events`.
- **`src/server/services/statuses.ts`:**
  - `resolveStatuses(db, userId, project)`: returns project-owned statuses (`project_id = project.id`) ordered by `position` when `project.statusesCustomizedAt !== null`, otherwise account template statuses (`project_id IS NULL`) ordered by `position`.
  - **Template CRUD** (`listTemplateStatuses`, `createTemplateStatus`, `updateTemplateStatus`, `reorderTemplateStatuses`, `deleteTemplateStatus`):
    - All writes call `assertEntitled(..., 'customStatuses')`.
    - `deleteTemplateStatus` requires `reassignTo` (status id or key, distinct from the deleted status) and reassigns matching `items` across **all** inheriting projects (`projects.user_id = userId AND projects.statuses_customized_at IS NULL`) inside the same transaction before deleting the template row.
  - **Project status CRUD** (`listProjectStatuses`, `createProjectStatus`, `updateProjectStatus`, `reorderProjectStatuses`, `deleteProjectStatus`):
    - All writes require `customStatuses` entitlement AND check `project.lockedAt === null` (`403 project_locked`).
    - **Copy-on-write transaction:** on the first status write to an inheriting project (`statuses_customized_at IS NULL`), inside the same transaction:
      1. Copy the user's account template rows into project-owned rows (`project_id = project.id`) keeping identical `key`, `name`, `category`, and `position`.
      2. Remap all `items` in that project from each template `status_id` to the corresponding new project `status_id`.
      3. Set `projects.statuses_customized_at = now()` and `updated_at = now()`.
      4. Append `project.statuses_customized` to `item_events`.
      5. Apply the requested create/update/reorder/delete and append the corresponding `status.*` event.
  - **Invariants (enforced for both template and project scopes):**
    - At least one `unstarted` and at least one `done` status must remain after any update or delete; violating this throws `400 invalid_status_invariant` (or `422`).
    - Deleting any status requires a valid `reassignTo` target in the same scope, different from the status being deleted.
    - Status `key` is a validated slug unique within `(user_id, project_id)` (`409 conflict` on duplicate).
    - Reorder accepts the complete ordered list of status IDs (or keys) in scope and rewrites `position` values `0..n-1` atomically.
- **`src/server/services/items.ts`:**
  - Add exact-pinned dependency `fractional-indexing` (published >= 7 days earlier).
  - `createItem(db, userId, projectIdOrKey, input)`:
    - Inside one transaction: verify project exists and is not locked (`403 project_locked`); increment `projects.item_seq = item_seq + 1 RETURNING item_seq`; resolve target status (provided `statusKey` or `statusId`, defaulting to the lowest-position resolved status); compute `rank` at the end of that column via `generateKeyBetween(lastRank, null)` (wrapped in a `generateKeyAfter` helper); set `completed_at = now()` if the target status category is `done`; insert item; append `item.created`.
  - `listItems(db, userId, projectIdOrKey, filters)`: supports optional filters (`statusKey` / `statusId`, `category`, `priority`, `q` substring match on `title`/`description`), ordered by `rank` ascending.
  - `getItem(db, userId, idOrRef)`: resolves by UUID or `KEY-123` (case-insensitive project key + positive integer item number), scoped to `user_id`.
  - `updateItem(db, userId, idOrRef, input)`: verifies project is not locked; updates `title`, `description`, `priority` (0–4), `dueOn`, and optional `statusKey`/`statusId` (updating `completed_at` on entering/leaving `done`); updates `updated_at`; appends `item.updated` (and `item.status_changed` if status changed).
  - `moveItem(db, userId, idOrRef, { statusKey?, statusId?, beforeItemId?, afterItemId? })`: verifies project is not locked; resolves target status and neighbouring item ranks in the target column; computes new `rank` with `generateKeyBetween(beforeRank, afterRank)`; sets `completed_at = now()` when entering category `done` and `completed_at = null` when leaving `done`; appends `item.status_changed` when status changed (or `item.updated` for same-column reorder).
  - `deleteItem(db, userId, idOrRef)`: verifies project is not locked; deletes the item; appends `item.deleted`.

## Shared DTOs (`src/shared/`)

- Add Zod schemas and exported types for projects (`src/shared/projects.ts`), statuses (`src/shared/statuses.ts`), and items (`src/shared/items.ts`).
- Every item response exposes `ref` (`${project.key}-${item.number}`, e.g. `WEB-12`) and `status: { id, key, name, category }` so clients are resilient across copy-on-write status ID changes.
- Item create/update/move inputs accept `statusKey` or `statusId` (validating that at most one is required when optional, and returning `400 validation_error` on malformed payloads).

## Routes

- **`src/server/http/public.ts` (mounted at `/api/v1`):**
  - Update `createPublicRoutes({ resolveDb, resolveAuth })` and pass `{ resolveDb, resolveAuth }` from `src/server/http/app.ts`.
  - Apply `requireSameOrigin` and `requireSession(resolveAuth)` to all `/api/v1/*` routes (interim until the Public API plan introduces the operation registry and API keys).
  - Mount:
    - Projects: `GET /projects`, `POST /projects`, `GET /projects/:project`, `PATCH /projects/:project`, `POST /projects/:project/archive`, `POST /projects/:project/unarchive`, `DELETE /projects/:project`
    - Project statuses: `GET /projects/:project/statuses`, `POST /projects/:project/statuses`, `PATCH /projects/:project/statuses/:status`, `POST /projects/:project/statuses/reorder`, `DELETE /projects/:project/statuses/:status`
    - Items: `GET /projects/:project/items`, `POST /projects/:project/items`, `GET /items/:item`, `PATCH /items/:item`, `POST /items/:item/move`, `DELETE /items/:item`
  - Keep the JSON 404 fallback.
- **`src/server/http/app-routes/index.ts` (mounted at `/api/app`):**
  - Under the existing `requireSameOrigin` + `requireSession` middleware, mount account status-template routes (or extract to `src/server/http/app-routes/status-template.ts`):
    - `GET /status-template`
    - `POST /status-template`
    - `PATCH /status-template/:status`
    - `POST /status-template/reorder`
    - `DELETE /status-template/:status`

## Tests (Vitest, 80% per file; server tests on `@netlify/database-dev`)

- **`src/server/entitlements/plans.test.ts`:** `PLANS` values, `getEntitlements` for Free vs Pro, `assertEntitled` throwing `403 plan_required` with `details.entitlement`.
- **`src/server/services/projects.test.ts`:** CRUD, `key` validation/immutability/uniqueness, `maxProjects` counting archived projects, `locked_at` returning `403 project_locked`, cascade delete + surviving `project.deleted` event, cross-user isolation.
- **`src/server/services/statuses.test.ts`:**
  - Live inheritance while `statuses_customized_at` is null.
  - Copy-on-write on first project status edit: copies rows keeping `key`s, remaps project items, sets `statuses_customized_at`, emits `project.statuses_customized`, leaves account template intact.
  - Template delete with `reassignTo` reassigns items across **all** inheriting projects in one transaction while leaving customised projects untouched.
  - Invariants: cannot remove/recategorise last `unstarted` or `done` status; delete without valid `reassignTo` fails.
  - Free-plan `customStatuses` gating (`403 plan_required` with `entitlement: 'customStatuses'`) and `project_locked` (`403`).
- **`src/server/services/items.test.ts`:** `item_seq` allocation and `KEY-123` vs UUID resolution, default lowest-position status, list filters, update, `moveItem` fractional-index ordering + `completed_at` set/clear on entering/leaving `done`, delete, and atomic `item_events` rows.
- **`src/server/http/public.test.ts` and `app-routes` tests:**
  - Unauthenticated `/api/v1/*` returns `401 unauthenticated`.
  - Non-safe `/api/v1/*` request with foreign `Origin` returns `403 csrf_failed`.
  - `DomainError` with `details` renders `{ error: { code, message, entitlement } }` and is not reported to PostHog.
  - End-to-end HTTP tests for projects, project statuses, items, and `/api/app/status-template`.

## Docs (same PR)

- **`docs/status.md`:** mark plan 05 done; note any verification findings and Netlify credit usage.
- **`docs/architecture.md`:** document the Core services, entitlements, and interim session-only `/api/v1` routes.
- **`AGENTS.md`:** note that `/api/v1` is temporarily session-only in `src/server/http/public.ts` until the Public API plan introduces the operation registry, and confirm `statuses.project_id` FK is in place.

## Manual steps

None. Pro-only flows can be verified manually on `mahere-dev` by updating `billing_accounts.plan = 'pro'` for Ash's test user if desired.

## Rollout

1. Check the deploy preview on `mahere-dev`:
   - Sign in, create a project via `/api/v1/projects`, create an item, move it across statuses, and verify `403 plan_required` on a 4th project or status write on Free.
   - Confirm `/api/health` is `200`.
2. Merge (Ash). Repeat smoke checks on `https://mahere-dev.netlify.app`.
3. Prod promotion remains deferred until pre-launch.

## Verification

- [ ] `npm ci && npm run check` passes locally (lint, format:check, typecheck, test:coverage at 80% per file, build).
- [ ] CI job `check` on the PR is green.
- [ ] `fractional-indexing` is pinned to an exact version published at least 7 days earlier and listed with its publish date in the PR body.
- [ ] No unintended migration diff (`npm run db:generate` produces no diff).
- [ ] Deploy preview smoke checks pass (evidence pasted in the PR).

## Things to verify during implementation (unconfirmed)

1. Template-delete item-reassignment query across all inheriting projects performs well and stays clean under Drizzle (`UPDATE items SET status_id = $target WHERE status_id = $deleted AND project_id IN (SELECT id FROM projects WHERE user_id = $userId AND statuses_customized_at IS NULL)` — verify Drizzle's subquery syntax and whether an index on `items(project_id, status_id)` is worth noting).
2. `KEY-123` vs UUID identifier parsing has no ambiguity (`^[0-9a-f]{8}-[0-9a-f]{4}-...$` vs `^[A-Za-z][A-Za-z0-9]*-\d+$`) and handles lowercase keys cleanly.
3. `fractional-indexing` exact version age (>= 7 days) and ESM/TypeScript import compatibility under `tsconfig.server.json`.
4. Rank rebalancing if fractional-index strings grow long after extreme repeated boundary inserts is out of scope for Core (note only).

## Risks

- Copy-on-write and template-delete reassignment are the most intricate transactional paths in Core; both must run in a single `db.transaction()` and be covered by thorough rollback and multi-project tests.
- Interim `/api/v1` routes bypass the future operation registry until the Public API plan; keeping route handlers thin wrappers over `src/server/services/` and `src/shared/` Zod schemas keeps the future registry migration mechanical.
- Free-tier entitlement error shapes (`{ error: { code: 'plan_required', message, entitlement } }`) become part of the UI contract in plan 06 — lock the exact JSON shape in `src/shared/` and tests.
