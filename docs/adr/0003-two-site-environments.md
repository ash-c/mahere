# 0003. Use separate Netlify sites for dev and prod with fast-forward promotion

- Status: Accepted
- Date: 2026-12-08

## Context

Mahere needs a development environment with PR deploy previews and a production environment isolated from dev data and test integrations (Polar sandbox, PostHog dev project). Existing `ash-c/github-infra` branch protection enforces approving reviews and up-to-date branches on `main`, and protects `release/*` from force pushes and deletion.

Options considered:

- **Two Netlify sites (`mahere-dev` on `main`, `mahere-prod` on `release/prod`) with fast-forward promotion:** clean separation of databases, env vars, secrets, and third-party sandboxes, with `npm run promote` (`git push origin main:release/prod`).
- **Single site with branch deploys:** shares site-level configuration and risks preview DBs branching from production data.
- **PR-based promotion (`main` -> `production`):** triggers merge-commit and strict up-to-date loops under current branch protection rules.

## Decision

Deploy `mahere-dev` from `main` (deploy previews enabled, branch deploys off) and `mahere-prod` from `release/prod` (deploy previews and branch deploys off), each with its own Netlify Database and environment variables.

- Promote `main` to production via `npm run promote` (`git push origin main:release/prod`).
- The existing `release/*` ruleset blocks force pushes and deletion, ensuring production only fast-forwards along reviewed, CI-passing `main` commits.

## Consequences

- Deploy previews branch from `mahere-dev`'s database and never touch production user data.
- Dev and prod cleanly separate Polar sandbox vs production and PostHog dev vs prod projects.
- Promotion is an explicit manual step, and each production deploy costs 15 credits per site (30 credits total for merge + promote) against the shared 300-credit Free plan cap until upgrading to Personal before launch.
