# 0012. Switch serverless DB driver to neon-serverless with cached pool

- Status: Accepted (partly supersedes [ADR 0002](0002-netlify-database-drizzle.md))
- Date: 2026-12-18

## Context

Core features require interactive PostgreSQL transactions (`db.transaction(...)`) for copy-on-write status customisation, template-delete reassignment, monotonic `item_seq` allocation, and atomic `item_events` writes. Previously, `src/server/db/client.ts` used `drizzle-orm/neon-http` when `@netlify/database`'s `getDatabase()` returned `driver === 'serverless'`. `neon-http` uses Neon's stateless HTTP endpoint and does not support interactive transactions.

In `serverless` mode, `@netlify/database@2.0.4`'s `getDatabase()` already constructs a `@neondatabase/serverless` `Pool` (`dbConnection.pool`, which subclasses `pg.Pool`) and sets `neonConfig.webSocketConstructor = ws` automatically when no global `WebSocket` is present. `netlify/functions/api.ts` caches `createDb()` at module scope, and `createApp` caches Better Auth with that database instance.

Options considered:

- **Option B — Cached pool with `'error'` listener (chosen):** switch the `serverless` branch to `drizzle-orm/neon-serverless` over `dbConnection.pool`, keep the module-scoped cached pool and `pg`'s default `idleTimeoutMillis` (10s), and attach an `'error'` listener to `dbConnection.pool` in both branches so an idle disconnect cannot crash the function.
- **Per-request pools:** create and tear down a `Pool` on every request. Rejected because Better Auth caching in `createApp` would need reworking and every request would pay WebSocket connection setup overhead.
- **Hybrid HTTP + transaction-only pools:** keep `neon-http` for single queries and open a pool only for transactions. Rejected because services would have to handle two database client types for little gain.

## Decision

Switch `src/server/db/client.ts`'s `serverless` branch from `drizzle-orm/neon-http` to `drizzle-orm/neon-serverless` using `dbConnection.pool`, keeping `drizzle-orm/node-postgres` for the `server` branch and keeping the module-scoped cached database instance in `netlify/functions/api.ts`.

- Attach `dbConnection.pool.on('error', (err: Error) => console.error('[mahere:db] idle client error', err))` immediately after `getDatabase(...)` in both `serverless` and `server` branches.
- Add no new dependencies (`@netlify/database@2.0.4` already supplies `NeonPool` and the `ws` fallback; `drizzle-orm` and `drizzle-kit` remain pinned to `1.0.0-rc.6` per [ADR 0011](0011-drizzle-1-0-rc-pin.md)).
- Keep `pg`'s default `idleTimeoutMillis` (10s) and `export type AppDb = ReturnType<typeof createDb>`.
- This decision partly supersedes [ADR 0002](0002-netlify-database-drizzle.md)'s `drizzle-orm/neon-http` choice while keeping the rest of ADR 0002 unchanged.

## Consequences

- Interactive `db.transaction()` works in Netlify Functions (`neon-serverless`) as well as locally and in CI (`node-postgres`).
- Dead idle connections on warm function instances are logged instead of raising an unhandled `'error'` event that crashes the process.
- **Accepted risk:** if a pooled connection drops mid-query, that single request fails with HTTP `500` (no automatic retry).
- Local and CI tests only exercise `node-postgres`, so deploy preview verification — including an idle gap of at least 15 minutes to test warm-instance pool reuse — is mandatory for driver changes.
- Plan 05 (`05-core-api`) will need a shared database/transaction type covering both `AppDb` and a transaction handle (`tx`).
