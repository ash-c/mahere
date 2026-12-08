# 0009. Use PostHog (US cloud) for error tracking, session replay, and analytics

- Status: Accepted
- Date: 2026-12-08

## Context

Mahere needs frontend and backend error tracking, privacy-safe session replay, and product analytics on a free tier that cannot accidentally generate surprise bills.

Options considered:

- **PostHog only (US cloud):** generous free tier (100k exceptions, 5k web replays, 1M events/month) with hard caps where collection stops rather than billing; covers browser, Hono functions, analytics, and feature flags with one SDK family and vendor.
- **Sentry Developer:** best-in-class error tooling, but limited to 5k errors, 50 replays, and 1 user on the free tier.
- **Sentry + PostHog:** requires maintaining two SDKs and two vendors from day one.
- **LogRocket Free:** strong replay, but limited to 1k sessions/month and paid tiers start around $83/month.

## Decision

Use PostHog (US cloud) for error tracking, session replay, analytics, and feature flags across the SPA (`posthog-js`) and Netlify Functions (`posthog-node`), implemented in the Observability plan.

- **Proxy:** route browser traffic through `/ingest/*` Netlify proxy rewrites to `us.i.posthog.com` and `us-assets.i.posthog.com`.
- **Privacy and masking:** set `session_recording: { maskAllInputs: true, maskTextSelector: "*" }` so all task text and inputs are masked; capture network URLs and timings only (no bodies or headers); disable recording on auth and billing routes; identify users by `user.id` and plan only (never email) and reset on sign-out.
- **Server capture:** report only 5xx errors and unexpected throws in Hono `app.onError` (never expected 4xx domain errors), flushing with `await posthog.flush()` before responding because Netlify Functions v2 and `hono/netlify` do not expose `context.waitUntil`.
- **Source maps:** upload during Netlify builds tagged with the commit SHA and delete `.map` files from `dist` before publish.
- **Fallback:** if PostHog's error tracking proves too thin in practice, Sentry Developer (free) can be added later for error tracking only.

## Consequences

- Single vendor and single free-tier organisation shared across `mahere-dev` and `mahere-prod` with zero surprise-billing risk.
- Strict masking rules prevent private task content from leaking into replays; the Observability plan must add automated tests asserting the masking config and 4xx exclusion.
- `/ingest/*` uses Netlify bandwidth, and US data processing must be disclosed in the privacy policy alongside a cookie/consent notice and opt-out toggle.
