# Mahere

Mahere (_te reo Māori_ for plan/map) is a task tracker for solo developers, built with a Vite + React 19 SPA (TanStack Router, TanStack Query, Chakra UI 3), a Hono API on Netlify Functions, and Netlify Database with Drizzle ORM.

## Local development

Requires Node 24 and npm.

```sh
npm ci
npm run dev
```

`npm run dev` runs Vite with `@netlify/vite-plugin` for local Netlify Functions and database emulation.

### Auth in local development

Set `BETTER_AUTH_SECRET` before using `/api/auth/*` or `/api/app/*` locally (`/api/health` works without it):

```sh
echo "BETTER_AUTH_SECRET=$(openssl rand -base64 32)" >> .env
```

`@netlify/vite-plugin` injects environment variables into the emulated function from your shell environment (highest precedence), `.env` (gitignored), and—when linked—the Netlify site's configured environment variables. `MAHERE_ENV` defaults to `development` locally, so sign-ups are open by default.

Until a real email provider is configured, Mahere uses a log-only console email sender (`[mahere:email] to=...`). Read OTP sign-in codes from the `npm run dev` terminal locally, or from the Netlify Functions log when deployed.

### Observability in local development

PostHog is off by default in local development and deploy previews. To opt in locally, add your dev project token and enable flag to `.env`:

```sh
VITE_POSTHOG_ENABLED=true
VITE_POSTHOG_KEY=<your-dev-project-token>
```

Source-map upload via `@posthog/rollup-plugin` runs only during Netlify production builds when both `POSTHOG_API_KEY` and `POSTHOG_PROJECT_ID` are set; local, CI, and preview builds emit no `.map` files.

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
