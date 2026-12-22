# Mahere

Task tracker for solo developers: Vite + React 19 SPA (TanStack Router, TanStack Query, Chakra UI 3) with a Hono API on Netlify Functions and Netlify Database (Drizzle ORM).

## Commands

Use Node 24 and npm with the committed `package-lock.json`.

- `npm run dev`: Vite dev server with `@netlify/vite-plugin` (emulates Netlify Functions and DB).
- `npm run build`: production SPA build into `dist/`.
- `npm run lint` / `npm run lint:fix`: ESLint 9 flat config.
- `npm run format` / `npm run format:check`: Prettier.
- `npm run typecheck`: strict TypeScript check for both `tsconfig.web.json` (DOM) and `tsconfig.server.json` (Node).
- `npm test` / `npm run test:watch` / `npm run test:coverage`: Vitest with 80% per-file coverage gates on `src/**`.
- `npm run db:generate`: generates SQL migrations into `netlify/database/migrations/`.
- `npm run promote`: fast-forward push `git push origin main:release/prod`.
- `npm run check`: runs `lint`, `format:check`, `typecheck`, `test:coverage`, and `build` in order.

## Conventions

- Named exports only (`import/no-default-export`), except in `netlify/functions/**` and root config files.
- Ignore generated `src/web/routeTree.gen.ts` in lint, Prettier, and coverage, and commit it so `npm run typecheck` succeeds from a fresh clone.
- Style UI with Chakra UI 3 primitives, style props, and tokens in `src/web/theme.ts`. No standalone CSS files.
- Keep all dependencies pinned to exact versions published at least 7 days earlier (no floating ranges).
- Server tests run against `@netlify/database-dev` (`NetlifyDB.start()` + `applyMigrations`) both locally and in GitHub Actions.

## Layering rules

- `src/server/services/` owns all database access. HTTP routes, MCP handlers, and workers never query the DB directly.
- Every service query is scoped by `user_id`. Each account is isolated; there are no teams or sharing.
- Entitlement and plan limit checks live in the service layer so REST, MCP, and UI share identical rules and error codes.

## API rules

- Public operations live only in the shared operation registry (`src/server/operations/`, added in the Public API plan) and stay strictly limited to **projects, project statuses, and items**.
- Until the Public API plan introduces the operation registry and API keys, `/api/v1` is temporarily mounted as plain session-only Hono routes (`requireSameOrigin` + `requireSession`) in `src/server/http/public.ts`.
- Every registered public operation is mounted under `/api/v1`, exposed as an MCP tool on `/mcp`, and included in the generated OpenAPI spec.
- Everything else (account, account status template, API keys, webhooks, billing, support, settings) goes in the private session-only API under `/api/app`. Private routes are plain Hono routes and are never registered in the public operation registry.

## Auth rules

- The sign-up gate lives only in `src/server/services/signups.ts`.
- Account creation requires `x-mahere-auth-intent: sign-up` on the OTP send and a valid first name in `user.create.before`; intent and name helpers live in `src/server/services/signups.ts`.
- Every `/api/app` route uses `requireSession` and `requireSameOrigin`.
- A real email sender must never log codes.
- `MAHERE_SIGNUP_ALLOWLIST` lives only in the Netlify UI (never in git or `ash-c/github-infra`).

## Observability rules

- Never send task content, user emails, or secrets to PostHog.
- Browser session replay must keep all inputs and text masked (`maskAllInputs: true`, `maskTextSelector: "*"`) and remain disabled on auth and billing routes.
- Server error reporting in Hono `onError` reports only 5xx and unexpected throws; expected 4xx domain errors are never sent to PostHog.
- Never leave a PostHog flush floating: Netlify freezes the function once the response is sent. `app.onError` uses `await reporter.flush()` before responding; `c.env.context.waitUntil(promise)` also works through `@hono/netlify` when work should finish after the response.
- PostHog config lives in `src/web/observability/posthog.ts` and `src/server/observability/posthog.ts`.
- The opt-out is per-browser via `posthog.opt_out_capturing()`.
- Replay route exclusions live in one exported list (`RECORDING_PAUSED_ROUTES`) in `src/web/observability/posthog.ts`.

## Database and migrations

- `drizzle-orm` and `drizzle-kit` are pinned to exact `1.0.0-rc.6` (published 2026-11-20; see ADR 0011). Don't float or auto-upgrade them across RC or stable releases without running `npm run check`, confirming `npm run db:generate` produces no diff, and checking the deploy preview's `/api/health`.
- Never run `drizzle-kit push` or `drizzle-kit migrate` against a hosted database. Generate migrations into `netlify/database/migrations/` and commit them so Netlify applies them on deploy.
- Migrations are immutable once applied; breaking schema changes use expand -> migrate -> contract.
- The `statuses.project_id -> projects.id` (`ON DELETE CASCADE`) foreign key is in place (added in `core/db-schema`).

## Environments and promotion

- `mahere-dev` deploys from `main` (deploy previews on, branch deploys off).
- `mahere-prod` deploys from `release/prod` (deploy previews off, branch deploys off).
- Promote via `npm run promote`. Never force-push `release/prod`.
- Never commit secrets. Non-secret site env vars are managed in `ash-c/github-infra`; secrets live in the Netlify UI per site.

## Dependency maintenance

Run the shared script from the sibling Home Repo:

```sh
node ../home-repo/scripts/npm-deps.mjs <report|security|update>
```

Exclude `drizzle-orm` and `drizzle-kit` from automatic updates (pinned per ADR 0011), and run `npm run check` after any update.

## Status and plans

- Approved plans live in `docs/plans/` and are never edited after approval.
- Every PR that completes a step, changes scope, or departs from an approved plan must update `docs/status.md` in the same PR.
- Record significant architecture decisions in `docs/adr/` using `docs/adr/0000-template.md`.
