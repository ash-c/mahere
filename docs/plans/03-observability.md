> Approved on 2026-12-14. This plan is frozen as the approved baseline; see [docs/status.md](../status.md) for current progress and any later changes.

# Mahere: Observability (PostHog)

Add PostHog (US cloud) observability to mahere: a `/ingest` Netlify proxy, a `posthog-js` browser client with masked replay, exception capture, identify/reset on sign-in/sign-out, and a per-browser opt-out toggle; `posthog-node` exception capture in Hono `onError` for 5xx/unexpected errors; and source-map upload in the Netlify build via `@posthog/rollup-plugin`. Enabled only on the two sites' production deploys unless explicitly overridden.

## Setup and rules

- **Prerequisite:** Auth is merged to `main` and verified on `mahere-dev`. The pending `npm run promote` is Ash's manual step and does not block this PR; prod gets Auth + Observability together at the next promotion.
- Clone `ash-c/mahere` next to `ash-c/home-repo`. Read mahere's `AGENTS.md`, `docs/status.md`, `docs/architecture.md`, and `docs/adr/0009-posthog-observability.md` first.
- Use Node 24 as given in `.nvmrc` (`>= 24.15`), and npm with the committed `package-lock.json`.
- Branch: `observability`. Open one PR against `main`. Don't merge; Ash approves (CI job `check` must be green). A second, small PR in `ash-c/github-infra` adds the non-secret env vars.
- Every dependency is pinned exactly and published at least 7 days before it's added (`npm view <pkg>@<version> time --json`).
- The session can't create PostHog projects or set Netlify secrets. Those are Ash's manual steps (below). PostHog public project tokens and project IDs are **not secret** and go through github-infra; `POSTHOG_API_KEY` (personal API key) goes only in the Netlify UI.
- Observability rules (already in AGENTS.md): never send task content, user emails, or secrets to PostHog; replay keeps all inputs and text masked and stays off auth and billing routes; server reporting covers only 5xx and unexpected throws; flush with `await posthog.flush()` before responding.
- No DB changes and no migration in this plan.

## Decisions (Ash, 2026-12-14)

| Topic | Decision |
| --- | --- |
| Provider | PostHog US cloud; one free organisation with two projects, `mahere-dev` and `mahere-prod` (ADR 0009). Errors, replay, analytics, feature flags |
| Browser library | `posthog-js@1.457.11` (published 2026-12-05), or the newest `1.457.x`/later that is at least 7 days old at implementation time |
| Server library | `posthog-node@6.7.0` (published 2026-12-05), or the newest `6.x` that is at least 7 days old |
| Source maps | `@posthog/rollup-plugin@1.8.0` (published 2026-12-04) as a devDependency, added to `vite.config.ts` and gated on `POSTHOG_API_KEY` + `POSTHOG_PROJECT_ID`; `releaseVersion` = `COMMIT_REF`; `deleteAfterUpload` |
| Enabled flag | `VITE_POSTHOG_ENABLED=true` exists **only** in the `production` deploy context, so it is on for `mahere-dev` (main deploy) and `mahere-prod` (release/prod), and off for deploy previews and local dev unless explicitly set in `.env` |
| Server credentials | The functions reuse the public `VITE_POSTHOG_KEY` token and `VITE_POSTHOG_ENABLED` (foundation decision: "the server reuses the same project token") |
| Opt-out | **Included now:** a per-browser opt-out toggle on `/app` using `posthog.opt_out_capturing()` / `opt_in_capturing()` / `has_opted_out_capturing()` (PostHog persists the flag in its localStorage+cookie persistence). The consent banner and privacy policy stay in the Launch plan; the EU-default-opt-out question stays an open decision |
| Replay routes | Session recording is stopped on `/sign-in` (the only auth route). The Billing plan adds its routes to the exclusion list |

## Research findings to rely on

- Netlify environment variables are visible to builds; `VITE_*` vars are inlined by Vite. A `context = "production"` value applies to each site's production deploy (`main` on `mahere-dev`, `release/prod` on `mahere-prod`) and not to deploy previews.
- `netlify.toml` `[[redirects]]` are matched top-down; the `/ingest/*` proxy rules must be listed **before** the existing SPA fallback.
- `@netlify/functions` v2 and `hono/netlify` do not expose `context.waitUntil` (verified in Auth); server events must be flushed with `await posthog.flush()` before returning.
- Hono's `onError` receives the context, so `c.get('user')` may already be set when an error is thrown after `requireSession` — use it for `distinctId` when present.
- Netlify sets `x-nf-request-id` on function requests (verify item 5); it is the request correlation id for capture properties.
- The Netlify build sets `COMMIT_REF` to the deployed commit SHA — use it as the source-map `releaseVersion`.

## github-infra PR (env vars)

Open a PR in `ash-c/github-infra` adding to `netlify.auto.tfvars`. Non-secret public values only (state is public).

- `mahere-dev`:
  - `VITE_POSTHOG_KEY    = { value = "<dev project token>", context = "all" }`
  - `VITE_POSTHOG_ENABLED = { value = "true", context = "production" }`
  - `POSTHOG_PROJECT_ID = { value = "<dev project id>", context = "production" }`
- `mahere-prod`: the same three keys with the **prod** project's token and id.
- Verify with `terraform fmt -check -recursive -diff` and `terraform validate -no-color`. The CI plan comment should show **only** 6 `netlify_environment_variable` creates.
- Follow github-infra's own `AGENTS.md`: changes go through PRs, never local apply.

## netlify.toml

Add the PostHog proxy **before** the SPA fallback (order matters):

```toml
[[redirects]]
  from = "/ingest/static/*"
  to = "https://us-assets.i.posthog.com/static/:splat"
  status = 200

[[redirects]]
  from = "/ingest/*"
  to = "https://us.i.posthog.com/:splat"
  status = 200
```

## Server

- **`src/server/observability/posthog.ts`:**
  - `export interface ExceptionReporter { captureException(err: Error, opts: { distinctId: string; properties?: Record<string, unknown> }): void; flush(): Promise<void> }`
  - `createPosthogReporter({ key?, enabled?, client? }): ExceptionReporter`. `enabled` defaults to `process.env.VITE_POSTHOG_ENABLED === 'true'` and `key` to `process.env.VITE_POSTHOG_KEY`; missing key or disabled returns a **no-op** reporter (tests and local dev inject or omit it).
  - Real implementation wraps `new PostHog(key, { host: 'https://us.i.posthog.com', flushAt: 1, flushInterval: 0 })` from `posthog-node` so no event sits in a batch queue between invocations; `flush()` awaits `posthog.shutdown()`-style drain or `flush()` (verify item 3).
- **`src/server/http/app.ts`:**
  - `CreateAppOptions` gains `observability?: { key?: string; enabled?: string } | (() => ExceptionReporter)`, mirroring the `auth` option. Build lazily/memoised so `/api/health` works without keys.
  - In `app.onError`: `DomainError` keeps the current JSON mapping and is **never** reported. Any other error → `reporter.captureException(err, { distinctId: c.get('user')?.id ?? 'anonymous', properties: { route: c.req.routePath, method: c.req.method, requestId: c.req.header('x-nf-request-id'), env: resolveEnv() } })`, then `await reporter.flush()`, then the existing `500 internal_error` JSON.
  - The `/health` catch → 503 path is an expected response, not a throw — it is not reported.
- **`netlify/functions/api.ts`:** pass `key: process.env.VITE_POSTHOG_KEY` and `enabled: process.env.VITE_POSTHOG_ENABLED` into `createApp`.

## Web

- **`src/web/observability/posthog.ts`:**
  - `buildPosthogConfig(key: string)`: pure function returning the `posthog.init` options — `api_host: '/ingest'` (verify item 1; fall back to `${location.origin}/ingest` if a full URL is required), `ui_host: 'https://us.posthog.com'`, `persistence: 'localStorage+cookie'`, `session_recording: { maskAllInputs: true, maskTextSelector: '*' }`, exception autocapture and SPA-history pageviews enabled (verify the exact option names at 1.457.x), `person_profiles: 'identified_only'` if available.
  - `initPosthog(env = import.meta.env, factory = posthog.init)`: no-op unless `VITE_POSTHOG_ENABLED === 'true'` and `VITE_POSTHOG_KEY` is set; returns the client or `null`. Injectable factory so tests never touch the network.
  - `isRecordingPausedRoute(pathname)`: `true` for `/sign-in`. A subscriber in `App.tsx` (TanStack `router.subscribe`, verify item 6) calls `posthog.stopSessionRecording()` on paused routes and `startSessionRecording()` elsewhere. The exclusion list lives in one exported constant so the Billing plan can extend it.
  - `identifyUser(id, plan)` → `posthog.identify(id, { plan })` — never the email. `resetPosthog()` → `posthog.reset()`. `captureClientException(err)` → `posthog.captureException(err)` (verify the method exists at 1.457.x; fallback `posthog.capture('$exception', { $exception_list: [...] })`).
  - `setCaptureOptOut(optedOut)` → `opt_out_capturing()` / `opt_in_capturing()`; `hasOptedOutOfCapture()` → `posthog.has_opted_out_capturing()`. When opted out PostHog captures nothing, including replay.
- **`src/web/observability/ErrorBoundary.tsx`:** a class error boundary that calls `captureClientException(error)` in `componentDidCatch` and renders a Chakra "Something went wrong" panel with a reload button. Wrap `RouterProvider` in `App.tsx` (inside the providers).
- **`src/web/main.tsx`:** call `initPosthog()` before `createRoot`.
- **`src/web/routes/_authed/app.tsx`:**
  - On `useMe` success, `identifyUser(user.id, plan)` (an effect keyed on the loaded data).
  - Sign-out handler: `resetPosthog()` before navigating.
  - A "Privacy" section with a Chakra `Switch`: "Share anonymous error reports and usage analytics", initialised from `hasOptedOutOfCapture()`, calling `setCaptureOptOut` on change, with copy noting the setting applies to this browser only and that no task content or email is ever sent.

## Build / source maps

- **`vite.config.ts`:** build the plugin conditionally so local, CI and preview builds without credentials are untouched:
  ```ts
  const posthogPlugin =
    process.env.POSTHOG_API_KEY && process.env.POSTHOG_PROJECT_ID
      ? posthog({
          personalApiKey: process.env.POSTHOG_API_KEY,
          projectId: process.env.POSTHOG_PROJECT_ID,
          sourcemaps: {
            enabled: true,
            releaseName: 'mahere',
            releaseVersion: process.env.COMMIT_REF,
            deleteAfterUpload: true,
          },
        })
      : undefined;
  ```
  Append it to `plugins` when defined, and enable `build.sourcemap` only when the plugin is active (verify whether the plugin forces it itself, item 2).
- **Behaviour:** on Netlify production deploys both env vars exist → maps are injected, uploaded, and deleted from `dist`. On previews, CI and local builds the vars are absent → no upload and no `.map` files shipped.

## Tests (Vitest, 80% per file; server tests on `@netlify/database-dev`)

- **`src/server/observability/posthog.test.ts`:** disabled/missing key returns a no-op reporter; enabled reporter calls the injected/mocked `posthog-node` client; `flush()` resolves.
- **`src/server/http/app.test.ts`** (extend): a route throwing a non-`DomainError` → the injected reporter spy is called once with `distinctId: 'anonymous'` and `flush()` is awaited before the 500 JSON returns; a `DomainError` (e.g. `signups_closed`) is **not** reported.
- **`src/web/observability/posthog.test.ts(x)`** (mock `posthog-js`): `buildPosthogConfig` asserts `session_recording.maskAllInputs === true`, `maskTextSelector === '*'`, `api_host === '/ingest'` — the masking-config guard required by ADR 0009; `initPosthog` no-ops when disabled or keyless; recording pauses on `/sign-in` and resumes elsewhere; opt-in/opt-out helpers call the right posthog functions.
- **`src/web/observability/ErrorBoundary` test:** a throwing child calls `captureException` and shows the fallback.
- **`_authed/app` tests (extend existing):** identify called with the user id and `plan` only (assert the email is absent); sign-out calls `reset`; the opt-out switch reflects and calls `opt_out_capturing`/`opt_in_capturing`.

## Docs (same PR)

- `docs/plans/03-observability.md`: this plan verbatim, prefixed with `> Approved on <date>. This plan is frozen as the approved baseline; see [docs/status.md](../status.md) for current progress and any later changes.`
- `docs/architecture.md`: update the Observability section to describe what exists — the `/ingest` proxy, enabled flag semantics, masking and paused routes, the opt-out toggle, `onError` capture rules and flush, and source-map upload; mark the roadmap item in progress or done.
- `README.md`: local dev — PostHog is off by default; opt in by setting `VITE_POSTHOG_ENABLED=true` and `VITE_POSTHOG_KEY` in `.env`; source-map upload only happens on Netlify production builds.
- `AGENTS.md` (observability rules, append): PostHog config lives in `src/web/observability/posthog.ts` and `src/server/observability/posthog.ts`; the opt-out is per-browser via `posthog.opt_out_capturing()`; replay route exclusions live in one exported list in `src/web/observability/posthog.ts`.
- `docs/status.md`:
  - Current phase: Observability.
  - Done / Next (Next becomes the pending promote, the email provider decision, the `neon-serverless` switch in Core, and the Personal plan upgrade).
  - "Changes from plan": `@posthog/rollup-plugin` chosen over the `hog` CLI named in the foundation plan; opt-out implemented per-browser on `/app` (account-settings wording aside) rather than a persisted cross-device account preference; enabled flag implemented as a production-context env var.
  - Open decisions keep: EU-default opt-out, and everything still open.
  - Note which PostHog manual steps remain pending until done.

## Manual steps (Ash, before merging)

1. Create a PostHog **US** organisation with two projects, `mahere-dev` and `mahere-prod`; record each project's **public API token** and **project ID**.
2. Create a PostHog **personal API key** with the `error_tracking:write` scope.
3. Review and merge the github-infra env-var PR (values in it need the tokens/IDs from step 1 — either fill them before opening or paste them into the PR).
4. In the Netlify UI on `mahere-dev` and `mahere-prod`, set `POSTHOG_API_KEY` to the personal API key. Prefer the `production` deploy context if the UI offers it so preview builds skip the upload; `all` contexts is acceptable (verify item 7).

## Rollout

1. Deploy preview on `mahere-dev`:
   - `curl -si https://<preview>/ingest/e/ -X POST` (or `/ingest/decide`) is proxied to PostHog and does not return the SPA HTML.
   - Browser devtools shows **no** PostHog init or network calls (enabled is unset on previews) and no source-map upload in the build log.
2. Merge (Ash). On `https://mahere-dev.netlify.app`:
   - Pageview/autocapture events appear in the **dev** PostHog project.
   - A session recording shows all text and inputs masked; `/sign-in` is never recorded.
   - Symbol sets appear in PostHog error tracking after the build.
   - The opt-out toggle on `/app` stops capture (no events after opting out) and persists across reload.
3. Ash runs `npm run promote`; repeat the checks on `mahere-prod` against the **prod** project.
4. A small follow-up status PR: Done entries with links, verification notes, and Netlify credit usage.

## Verification

- [ ] `npm ci && npm run check` passes locally (lint, format:check, typecheck, test:coverage at 80% per file, build).
- [ ] CI job `check` on the PR is green.
- [ ] Every new dependency is pinned exactly and was published at least 7 days earlier; list them with publish dates in the PR body (`posthog-js`, `posthog-node`, `@posthog/rollup-plugin`).
- [ ] The github-infra plan comment shows only the 6 `netlify_environment_variable` creates; no secrets in git or Terraform state.
- [ ] No migration is generated (`npm run db:generate` produces no diff).
- [ ] Rollout step 1 passed on the deploy preview, with the evidence pasted in the PR.

## Things to verify during implementation (unconfirmed)

1. `posthog-js` at the pinned version: the exact option keys for exception autocapture and SPA history pageviews; whether `captureException()` exists (else capture `$exception` manually); the `opt_out_capturing` / `opt_in_capturing` / `has_opted_out_capturing` API names; and whether a relative `api_host: '/ingest'` is accepted.
2. `@posthog/rollup-plugin` on Vite 8: exact option names (`personalApiKey`, `projectId`, `host`, `sourcemaps.{enabled,releaseName,releaseVersion,deleteAfterUpload}`) and whether it enables `build.sourcemap` itself.
3. `posthog-node` at the pinned version: constructor options, `captureException(err, distinctId, properties)` signature, and the right drain method on serverless (`flush()` vs `shutdown()`).
4. Whether `c.get('user')` is populated in `onError` when the throw happens after `requireSession` (affects only `distinctId`).
5. Whether Netlify sets `x-nf-request-id` on function requests; drop the property if absent.
6. The TanStack Router subscription API for reacting to resolved route changes (`router.subscribe('onResolved', ...)` or history subscription).
7. Whether the Netlify UI lets the `POSTHOG_API_KEY` secret be scoped to the `production` context (or `builds` scope) on the Free plan.

## Risks

- A masking regression would leak task content into replay — the config test asserting `maskAllInputs` and `maskTextSelector` is the guard; replay also never runs on `/sign-in`.
- The opt-out is per-browser (stored in PostHog's persistence), not synced across devices — the UI copy must say so; a DB-backed account preference can come later.
- A source-map upload failure could fail the Netlify build; that is the desired default (a deploy that can't symbolicate is worth noticing), and it can be skipped by removing `POSTHOG_API_KEY` if it becomes flaky.
- `/ingest` proxying uses Netlify bandwidth — small, noted.
- Free-tier caps stop ingestion rather than billing; replay starts at default sampling and can be tuned later.
- PostHog processes data in the US — disclosed in the privacy policy at Launch; no consent banner until then (the opt-out toggle is the interim control).
