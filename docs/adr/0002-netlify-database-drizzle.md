# 0002. Use Netlify Database with Drizzle ORM

- Status: Accepted
- Date: 2026-12-08

## Context

Mahere needs a managed relational Postgres database that integrates cleanly with Netlify deploys, supports per-PR database branches for deploy previews, and runs locally and in CI without requiring external hosted test databases.

Options considered:

- **Netlify Database (managed Postgres) + Drizzle ORM (`drizzle-orm/netlify-db`):** native Netlify integration, automatic preview DB branching, migrations applied automatically on deploy from `netlify/database/migrations/`, and local emulation via `@netlify/database-dev`.
- **Self-managed Postgres / external Neon project:** requires manual connection string and branching wiring across environments and previews.

## Decision

Use Netlify Database with `@netlify/database` (`getDatabase()`) and Drizzle ORM (`drizzle-orm/neon-http` when `driver === 'serverless'` and `drizzle-orm/node-postgres` when `driver === 'server'`).

- Pin `drizzle-orm` and `drizzle-kit` to exact `@beta` version `1.0.0-beta.24` (published `2026-04-30`, more than 7 days old). `drizzle-orm/netlify-db` in `1.0.0-beta.24` has a serverless-mode bug with `@neondatabase/serverless@^1.1.0` (calling `httpClient(...)` instead of `httpClient.query(...)`), so `src/server/db/client.ts` dispatches `getDatabase()` directly to `drizzle-orm/neon-http` and `drizzle-orm/node-postgres`.
- Generate SQL migrations into `netlify/database/migrations/` using `npm run db:generate` and commit them so Netlify applies them automatically on deploy.
- Never run `drizzle-kit push` or `drizzle-kit migrate` against a hosted database.
- Run server tests against `@netlify/database-dev` (`NetlifyDB.start()` + `applyMigrations`).

## Consequences

- Each deploy preview gets an isolated DB branch copied from `mahere-dev`, and migrations are validated before publish.
- `drizzle-orm` `1.0.0-rc.*` builds dropped `drizzle-orm/netlify-db`, so the `1.0.0-beta.24` pin must be held (and excluded from automatic dependency updates) until a stable release restores or supersedes the adapter.
- Migrations are immutable once applied; breaking schema changes must follow expand -> migrate -> contract.
- Each Netlify Database on the Free plan has a 48 compute-unit monthly quota.
