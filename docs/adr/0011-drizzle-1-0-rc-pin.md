# 0011. Pin Drizzle ORM and Drizzle Kit to 1.0.0-rc.6

- Status: Accepted
- Date: 2026-12-13

## Context

The next roadmap phase (Auth) uses `better-auth@1.7.x`. Both `better-auth` and `@better-auth/drizzle-adapter` declare a peer dependency of `drizzle-orm ^0.45.2 || >=1.0.0-rc.1 <2.0.0`, so installing `better-auth` against the previous `drizzle-orm@1.0.0-beta.24` pin fails with `ERESOLVE`.

Earlier docs stated that the `1.0.0-beta.24` pin was required because the `1.0.0-rc.*` builds dropped `drizzle-orm/netlify-db`. That finding was incorrect: the `1.0.0-rc.1`, `1.0.0-rc.4`, `1.0.0-rc.5`, and `1.0.0-rc.6` tarballs all still ship `drizzle-orm/netlify-db` (with the same serverless `this.httpClient(...)` bug noted in `docs/status.md`). Mahere does not import `drizzle-orm/netlify-db` anyway — `src/server/db/client.ts` dispatches `@netlify/database`'s `getDatabase()` directly to `drizzle-orm/neon-http` (serverless) and `drizzle-orm/node-postgres` (server), and `1.0.0-rc.6` ships both plus `drizzle-orm/neon-serverless` for Core.

## Decision

Pin `drizzle-orm` (in `dependencies`) and `drizzle-kit` (in `devDependencies`) to exact `1.0.0-rc.6` (published `2026-11-20`, passing the 7-day minimum package age rule).

- Keep the exact-pin rule: no floating ranges, and any future version must have been published at least 7 days earlier.
- Keep both `drizzle-orm` and `drizzle-kit` excluded from automated dependency updates.
- Upgrading `drizzle-kit` from `1.0.0-beta.24` to `1.0.0-rc.6` required running `drizzle-kit up` to upgrade `netlify/database/migrations/20261208070137_thick_nitro/snapshot.json` from snapshot format v8 to v10 (`migration.sql` remained untouched).
- This decision partly supersedes [ADR 0002](0002-netlify-database-drizzle.md)'s `1.0.0-beta.24` pin while keeping the rest of ADR 0002 (Netlify Database, `getDatabase()`, `neon-http` / `node-postgres`, committed migrations, `@netlify/database-dev` tests) unchanged.

## Consequences

- `better-auth@1.7.x` and `@better-auth/drizzle-adapter` can now be installed without peer dependency conflicts.
- `1.0.0-rc.6` is still a pre-release; revisit the pin at the Drizzle `1.0` stable release.
- Any future Drizzle bump requires running `npm run check`, confirming `npm run db:generate` produces no diff, and verifying the Netlify deploy preview's `/api/health` endpoint.
