> Approved on 2026-12-16. This plan is frozen as the approved baseline; see [docs/status.md](../status.md) for current progress and any later changes.

# Mahere: Core — board UI

Build the authenticated React SPA for Mahere's Core workflow: typed API hooks backed by `src/shared/` Zod schemas, a projects dashboard at `/app`, a Settings page at `/app/settings` (housing the moved Privacy switch and account status-template manager), a drag-and-drop Kanban board at `/app/projects/$key`, and an item detail page at `/app/projects/$key/items/$number`.

## Setup and rules

- **Prerequisite:** Plan [05-core-api](05-core-api.md) is merged to `main` so `/api/v1/*` and `/api/app/status-template` endpoints and `src/shared/` DTO schemas exist.
- Clone `ash-c/mahere` next to `ash-c/home-repo`. Read `AGENTS.md`, `docs/status.md`, `docs/architecture.md`, and [ADR 0005](../adr/0005-chakra-ui.md) first.
- Use Node 24 as given in `.nvmrc` (`>= 24.15`), and npm with the committed `package-lock.json`.
- Branch: `core/ui`. Open one PR against `main`. Don't merge; Ash approves (CI job `check` must be green).
- UI conventions (from `AGENTS.md`):
  - Style UI strictly with Chakra UI 3 primitives, style props, and tokens in `src/web/theme.ts`. No standalone CSS files.
  - Named exports only (`import/no-default-export`).
  - Regenerate and commit `src/web/routeTree.gen.ts` whenever routes are added or moved.
- Observability rules (from `AGENTS.md`): never send task content or emails to PostHog; preserve `identifyUser(user.id, plan)` on authed load and `resetPosthog()` on sign-out.
- Every new dependency is pinned to an exact version published at least 7 days earlier (`npm view <pkg>@<version> time --json`) and listed with its publish date in the PR body.

## Decisions (Ash, 2026-12-16)

| Topic | Decision |
| --- | --- |
| Drag and drop | Use `@dnd-kit/core`, `@dnd-kit/sortable`, and `@dnd-kit/utilities` (exact pins, >= 7 days old) |
| Settings route | Create `/app/settings` and move the existing Privacy switch from `/app` into it alongside the account status-template manager |
| Free-plan UX | Disable status-template and project-status write controls on Free accounts with clear `plan_required` copy, and show copy on `/app` noting that archived projects count toward the 3-project Free limit |
| Locked projects | Display a locked badge when `lockedAt` is set and render project/board/item views read-only |
| Prod promotion | Deferred until pre-launch; merge to `main` and verify on `mahere-dev` only |

## Research findings to rely on

- `src/web/routes/_authed.tsx` already guards authenticated routes via `authClient.getSession()` and redirects unauthenticated visitors to `/sign-in?redirect=<path>`.
- `src/web/routes/_authed/app.tsx` currently holds `useMe()`, `identifyUser`, sign-out (`resetPosthog()` + query cleanup), and the PostHog Privacy switch (`hasOptedOutOfCapture` / `setCaptureOptOut`). Moving shell chrome + `identifyUser`/sign-out into `_authed.tsx` (or an app shell layout) keeps them active across `/app`, `/app/settings`, `/app/projects/$key`, and `/app/projects/$key/items/$number`.
- `src/web/api/health.ts` and `src/web/auth/client.ts` establish the pattern of Zod-parsed fetch helpers paired with TanStack Query hooks.

## Dependencies

Install exact-pinned versions (each published at least 7 days before installation):

- `@dnd-kit/core`
- `@dnd-kit/sortable`
- `@dnd-kit/utilities`

List each package's exact version and npm publish date in the PR description.

## Typed API client (`src/web/api/`)

- **`src/web/api/client.ts`:** shared JSON `fetch` helper (`credentials: 'same-origin'`, `Content-Type: application/json`), throwing a typed `ApiError` (`status`, `code`, `message`, `entitlement?`) parsed from the server's `{ error: { code, message, ... } }` shape.
- **`src/web/api/projects.ts`:** Zod-parsed fetch functions and TanStack Query hooks (`useProjects`, `useProject`, `useCreateProject`, `useUpdateProject`, `useArchiveProject`, `useUnarchiveProject`, `useDeleteProject`) hitting `/api/v1/projects`.
- **`src/web/api/statuses.ts`:** Zod-parsed hooks for project statuses (`/api/v1/projects/:project/statuses` — list, create, update, reorder, delete).
- **`src/web/api/items.ts`:** Zod-parsed hooks for items (`/api/v1/projects/:project/items` and `/api/v1/items/:item` — list, get, create, update, move, delete), invalidating affected queries cleanly on mutation.
- **`src/web/api/status-template.ts`:** Zod-parsed hooks for the private account status template (`/api/app/status-template` — list, create, update, reorder, delete).

## Routes and UI (`src/web/routes/_authed/`)

- **Authenticated shell (`src/web/routes/_authed.tsx`):**
  - Keep `beforeLoad` session redirect.
  - Render a compact Chakra navigation bar (Mahere link -> `/app`, Settings link -> `/app/settings`, plan badge, Sign out button) and run `identifyUser(me.data.user.id, me.data.plan)` once `useMe()` succeeds so all authenticated pages stay identified and sign-out always calls `resetPosthog()`.
- **`/app` — Projects dashboard:**
  - Lists the user's projects (with a filter toggle for active vs archived), showing project `key`, `name`, description excerpt, archived state, a **Locked** badge when `lockedAt` is non-null, and the account's plan badge (`Free` / `Pro`).
  - Create project form/dialog (`key`, `name`, `description`) with validation and clear `plan_required` copy when a Free account reaches 3 projects, explicitly noting that **archived projects count toward the limit**.
  - Per-project actions: open board (`/app/projects/$key`), edit (`name`, `description`), archive/unarchive, and delete (with confirmation). Write actions are disabled on locked projects.
- **`/app/settings` — Settings:**
  - **Privacy section:** moved from `/app`, keeping the Chakra `Switch` wired to `hasOptedOutOfCapture()` / `setCaptureOptOut()` and the browser-only privacy copy.
  - **Account status template section:** lists template statuses in position order with category badges. Pro accounts can add, rename/recategorise, reorder, and delete (selecting a `reassignTo` status, respecting `unstarted`/`done` invariants). On Free accounts, write controls are disabled with clear `plan_required` copy explaining custom statuses require Pro.
- **`/app/projects/$key` — Project board:**
  - Fetches the project, resolved statuses, and items.
  - Renders one vertical Chakra column per status in `position` order, with item cards ordered by `rank` displaying `ref` (`KEY-123`), title (linked to `/app/projects/$key/items/$number`), priority badge, and optional due date.
  - Uses `@dnd-kit/core` + `@dnd-kit/sortable` (with pointer and keyboard sensors) so dragging a card within or across columns fires `POST /api/v1/items/:item/move` with the target `statusKey` and neighbouring item IDs.
  - Inline item creation per column (title input + submit) calling `POST /api/v1/projects/:project/items` with that column's `statusKey`.
  - Respects `project.lockedAt` by disabling drag-and-drop, inline creation, and status edits with a locked banner.
- **`/app/projects/$key/items/$number` — Item detail:**
  - Resolves item `${key}-${number}` via `GET /api/v1/items/:item`.
  - Editable fields: title, markdown description (`Textarea`), priority select (`0`–`4`), due date (`input type="date"`), status select (bound to `statusKey` from the project's resolved statuses), and a Delete button (navigates back to `/app/projects/$key`).
  - Breadcrumb / back link to the project board; read-only when the project is locked.

Regenerate and commit `src/web/routeTree.gen.ts`.

## Tests (Vitest + Testing Library, 80% per file; stubbed `fetch`, real router and QueryClient)

- **Projects dashboard tests:** renders active/archived lists, locked and plan badges, archived-projects-count copy, create/edit/archive/delete mutations, and Free-plan `plan_required` error state.
- **Settings page tests:** Privacy switch toggles `setCaptureOptOut` (migrated from existing `app.tsx` tests); status-template manager allows CRUD on Pro and disables writes with `plan_required` copy on Free.
- **Board view tests:** renders status columns and cards in `rank` order, inline create sends the right `POST` payload, drag-end handler dispatches the expected `POST /api/v1/items/:item/move` payload (`statusKey` and neighbour IDs), and locked projects disable mutations.
- **Item detail tests:** renders item fields, submits `PATCH /api/v1/items/:item` updates (title, description, priority, due date, status), and deletes item + returns to the board.
- **API client tests:** Zod parsing and `ApiError` extraction (`code`, `entitlement`).

## Docs (same PR)

- **`docs/status.md`:** mark plan 06 done; record any verification notes and Netlify credit usage.
- **`README.md`:** brief note on using the board and settings UI in local development if helpful.

## Manual steps

None.

## Rollout

1. Check the deploy preview on `mahere-dev`:
   - Sign in, verify `/app` projects dashboard, create a project, open `/app/projects/$key`, create items inline, drag cards across columns and reload to confirm persistence, open `/app/projects/$key/items/$number` to edit/delete, and check `/app/settings` (Privacy switch + Free-plan status-template gating).
2. Merge (Ash). Repeat smoke checks on `https://mahere-dev.netlify.app`.
3. Prod promotion remains deferred until pre-launch.

## Verification

- [ ] `npm ci && npm run check` passes locally (lint, format:check, typecheck, test:coverage at 80% per file, build).
- [ ] CI job `check` on the PR is green.
- [ ] `@dnd-kit/core`, `@dnd-kit/sortable`, and `@dnd-kit/utilities` are pinned to exact versions published at least 7 days earlier and listed with publish dates in the PR body.
- [ ] `src/web/routeTree.gen.ts` is regenerated and committed.
- [ ] No standalone CSS files introduced; Chakra UI 3 primitives and tokens only.
- [ ] Deploy preview smoke checks pass (evidence pasted in the PR).

## Things to verify during implementation (unconfirmed)

1. `@dnd-kit/core`, `@dnd-kit/sortable`, and `@dnd-kit/utilities` install cleanly with React `19.3.1` with no `ERESOLVE` or `--legacy-peer-deps`.
2. TanStack Router file-based route layout for `/app`, `/app/settings`, `/app/projects/$key`, and `/app/projects/$key/items/$number` resolves cleanly without conflicting route trees (for example `_authed/app/index.tsx` vs `_authed/app.tsx`).
3. Moving the Privacy switch out of `/app` into `/app/settings` preserves all existing PostHog `identifyUser`, `resetPosthog`, and `RECORDING_PAUSED_ROUTES` behaviour and tests.
4. Interactive controls (drag handles, column inputs, dialogs, selects) have accessible names and keyboard support so plan 07's `@axe-core/playwright` checks pass cleanly.

## Risks

- React 19 peer dependency ranges on `@dnd-kit/*` could warn or conflict; verify exact versions before installing and note any peer-range findings in `docs/status.md`.
- Drag-and-drop unit tests in jsdom cannot simulate real layout geometry; test the move-payload logic and `onDragEnd` handler directly in Vitest, and leave full pointer-drag verification to Playwright in plan 07.
- Per-file 80% coverage gates apply to every new file under `src/web/`; keep pure helpers (rank/neighbour calculation, DTO mappers) cleanly factored and tested.
