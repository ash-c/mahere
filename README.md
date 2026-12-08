# Mahere

Mahere (_te reo Māori_ for plan/map) is a task tracker for solo developers, built with a Vite + React 19 SPA (TanStack Router, TanStack Query, Chakra UI 3), a Hono API on Netlify Functions, and Netlify Database with Drizzle ORM.

## Local development

Requires Node 24 and npm.

```sh
npm ci
npm run dev
```

`npm run dev` runs Vite with `@netlify/vite-plugin` for local Netlify Functions and database emulation.

### Quality checks

```sh
npm run check
```

Runs `lint`, `format:check`, `typecheck`, `test:coverage` (80% per production file), and `build`.

### Database migrations

Generate a migration into `netlify/database/migrations/` after editing `src/server/db/schema.ts`:

```sh
npm run db:generate
```

Commit the generated migration. Netlify Database applies migrations automatically on deploy. Never run `drizzle-kit push` or `migrate` against a hosted database.

## Environments and promotion

- **Dev (`mahere-dev`):** deploys from `main` with deploy previews enabled for PRs (each preview gets its own DB branch copied from dev).
- **Prod (`mahere-prod`):** deploys from `release/prod` with deploy previews and branch deploys disabled.

Promote `main` to production with a fast-forward push:

```sh
npm run promote
```

This runs `git push origin main:release/prod`. The `release/*` ruleset prevents force pushes and branch deletion so production only moves forward along reviewed `main` history.

## Documentation

- [Project status](docs/status.md)
- [Approved plans](docs/plans/)
- [Architecture](docs/architecture.md)
- [Data model](docs/data-model.md)
- [Architecture Decision Records](docs/adr/)
