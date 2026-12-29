# Mahere: transactional email + e2e (Resend + Mailosaur)

Replace the log-only console email sender with real transactional email delivery via Resend and use Mailosaur as the primary OTP retrieval inbox for Playwright end-to-end tests across local dev, CI, and deployed targets. This plan amends frozen plan [07-core-e2e](07-core-e2e.md)'s e2e-auth decision and adds deployed-target e2e coverage. Implementation is deferred until the prerequisites below are complete.

## Context (verified)

- `netlify/functions/api.ts` currently constructs `createConsoleSender()` (`src/server/email/sender.ts`) everywhere and passes it to `createApp({ auth: { sender } })`, logging OTP messages to stdout/function logs instead of sending email.
- `getSignupPolicy` (`src/server/services/signups.ts`) defaults to `'open'` in non-production environments (`env === 'production' ? 'closed' : 'open'` unless overridden in `app_meta`), so non-production environments accept fresh sign-ups without allowlist entries.
- `sendVerificationOTP` (`src/server/auth/auth.ts`) embeds the 6-digit OTP directly in `msg.text` (with separate sign-up and sign-in copy added in [08-auth-signup-sessions](08-auth-signup-sessions.md)).
- `ALLOWED_HOSTS` (`src/server/auth/auth.ts`) already covers `mahere-dev.netlify.app`, `mahere-prod.netlify.app`, `*--mahere-dev.netlify.app`, `localhost:*`, and `localhost`.
- Better Auth's database rate limiter (`rateLimit.customRules` in `src/server/auth/auth.ts`) caps `/email-otp/send-verification-otp` at **3 requests per 60 seconds per IP** (and `/sign-in/email-otp` at 5 per 60 seconds).
- Plan [07-core-e2e](07-core-e2e.md) is frozen (`Approved on 2026-12-16`). Per `AGENTS.md`, approved plans are never edited after approval; amendments are documented here and recorded in [docs/status.md](../status.md).

## Amendment to frozen plan 07

This plan supersedes the **E2e auth** decision in [07-core-e2e](07-core-e2e.md) and extends its scope:

- **Primary e2e auth channel:** real email delivery via Resend + OTP retrieval via Mailosaur replaces `MAHERE_E2E_OTP_FILE` as the primary e2e auth mechanism.
- **File hook demoted to fallback:** `MAHERE_E2E_OTP_FILE` is kept only as a non-production offline/local fallback (never reachable when `MAHERE_ENV === 'production'`).
- **Deployed-target scope added:** adds a non-required `e2e-deploy` CI job (nightly + `workflow_dispatch`) running the same Playwright suite against deployed URLs (`MAHERE_E2E_BASE_URL`).

Plan [07-core-e2e](07-core-e2e.md) itself is left untouched; the amendment is recorded under "Changes from plan" in [docs/status.md](../status.md).

## Decisions

| Topic | Decision |
| --- | --- |
| Transactional email | **Resend** — free tier (100 emails/day, 3,000/month, up to 3 domains), sending-scoped API keys, called directly via built-in `fetch` against `https://api.resend.com/emails` (no new runtime dependency) |
| E2e inbox | **Mailosaur** (~$20/mo) — dedicated catch-all test inbox via `mailosaur` devDependency. Keep isolated behind `e2e/otp.ts` so `testmail.app` or a self-hosted Cloudflare Email Worker remains a drop-in exit |
| Primary e2e auth channel | Real email (Resend + Mailosaur) across local dev, CI, and deployed targets |
| Offline fallback | Retain `MAHERE_E2E_OTP_FILE` strictly as a non-production offline fallback (`env !== 'production'`) |
| Production guard | `resolveEmailSender` **throws in production** when `MAHERE_EMAIL_API_KEY` (or `MAHERE_EMAIL_FROM`) is unset — never silently falls back to `createConsoleSender()`, never logs OTP codes, and never silently locks out users |
| E2e test identity | No shared test account — each run signs up a fresh `e2e-<run>-<rand>@<server>.mailosaur.net` address through `/sign-up` (per [08-auth-signup-sessions](08-auth-signup-sessions.md)) |
| CI required checks | `check` remains the **only** required status check; both `e2e` and `e2e-deploy` stay non-required |

## Core design

### Fresh disposable identity per run

No shared credentials or pre-seeded user accounts. Each e2e run generates a unique address `e2e-<run>-<rand>@<server>.mailosaur.net` and creates the account through `/sign-up` (first name + email), matching the explicit sign-up flow from [08-auth-signup-sessions](08-auth-signup-sessions.md).

### Shared OTP helper (`e2e/otp.ts`)

Expose a single `getOtp(email: string, options?: { receivedAfter?: Date }): Promise<string>` helper used by both `globalSetup` and `e2e/auth.spec.ts`:

- **Primary (Mailosaur):** when `MAILOSAUR_API_KEY` and `MAILOSAUR_SERVER_ID` are set, calls `mailosaur.messages.get(serverId, { sentTo: email }, { receivedAfter })` and extracts the 6-digit OTP from the message text.
- **Offline fallback:** when Mailosaur env vars are unset and `MAHERE_E2E_OTP_FILE` is set (local dev only), reads the 6-digit OTP written by `createOtpFileSender`.

Isolating Mailosaur behind `e2e/otp.ts` keeps all Playwright specs provider-agnostic so switching to `testmail.app` or a Cloudflare Email Worker is a single-file change.

### One code path across targets

Playwright specs and `globalSetup` run identically against local `npm run dev`, PR CI, deploy previews, and `mahere-dev` — only `baseURL` varies:

- When `MAHERE_E2E_BASE_URL` is set, Playwright targets that URL directly and skips starting `webServer`.
- When `MAHERE_E2E_BASE_URL` is unset, Playwright boots the local `npm run dev` stack via `webServer`.

### Email sender resolution (`src/server/email/sender.ts`)

- **`createResendSender({ apiKey, from, fetchImpl? }): EmailSender`:** POSTs `{ from, to: [msg.to], subject: msg.subject, text: msg.text }` to `https://api.resend.com/emails` with `Authorization: Bearer <apiKey>`. Throws on non-2xx responses without logging `msg.text` or OTP codes (per `AGENTS.md` Auth rules: a real email sender must never log codes).
- **`createOtpFileSender(base: EmailSender, filePath: string): EmailSender`:** delegates to `base.send(msg)` and writes the 6-digit OTP from `msg.text` to `filePath`.
- **`resolveEmailSender({ env, apiKey, from, e2eOtpFile }): EmailSender`:**
  - If `apiKey` is set: requires `from` (throws if missing) and returns `createResendSender({ apiKey, from })`.
  - If `env === 'production'` and `apiKey` is unset: throws immediately (fail closed — never falls back to console logging or the OTP file hook).
  - If `env !== 'production'` and `apiKey` is unset: returns `createConsoleSender()`, wrapped with `createOtpFileSender` only when `e2eOtpFile` is set.

## Prerequisites (Ash — blocks implementation)

Complete these before starting Phase 1:

1. **Sending domain:** pick and verify a sending domain in Resend (Resend's sandbox `resend.dev` sender cannot send to `@<server>.mailosaur.net` addresses).
2. **Resend API key:** create a sending-scoped API key restricted to the verified domain.
3. **Mailosaur inbox:** create a Mailosaur server/inbox and record `MAILOSAUR_API_KEY` and `MAILOSAUR_SERVER_ID`.
4. **Secrets and env vars:**
   - `MAHERE_EMAIL_API_KEY`: set in the Netlify UI per site (`mahere-dev`, `mahere-prod`, secret) and in GitHub Actions secrets (for CI `e2e` runs against local `npm run dev`).
   - `MAHERE_EMAIL_FROM`: configure via Terraform in `ash-c/github-infra` (`netlify.auto.tfvars`, non-secret, e.g. `Mahere <auth@<verified-domain>>`) and as a GitHub Actions variable/env value for CI `e2e`.
   - `MAILOSAUR_API_KEY` and `MAILOSAUR_SERVER_ID`: configure in GitHub Actions repository secrets (for `e2e` and `e2e-deploy`) and Devin secrets (for agent verification).

## Implementation phases (deferred)

### Phase 1 — Transactional email sender (`email/resend-sender`)

- Implement `createResendSender`, `createOtpFileSender`, and `resolveEmailSender` in `src/server/email/sender.ts`.
- Wire `resolveEmailSender` in `netlify/functions/api.ts` from `MAHERE_ENV`, `MAHERE_EMAIL_API_KEY`, `MAHERE_EMAIL_FROM`, and `MAHERE_E2E_OTP_FILE`.
- Add unit tests in `src/server/email/sender.test.ts`.
- Record [ADR 0014](../adr/0000-template.md) (`docs/adr/0014-transactional-email-and-e2e-inbox.md`) and update [docs/status.md](../status.md).

### Phase 2 — Plan-07 e2e suite with Mailosaur (`core/e2e`, after [06-core-ui](06-core-ui.md))

- Install exact-pinned `mailosaur@11.2.0` (confirming publish date >= 7 days old at install time) alongside `@playwright/test` and `@axe-core/playwright` as `devDependencies`.
- Add `e2e/otp.ts` (`getOtp(email)`), `e2e/global-setup.ts` (signs up a fresh `e2e-<run>-<rand>@<server>.mailosaur.net` account with a first name via `/sign-up` and saves `storageState`), `playwright.config.ts`, `e2e/auth.spec.ts`, and `e2e/board.spec.ts` (Core flows + zero serious/critical axe violations).
- Wire the non-required `e2e` job in `.github/workflows/ci.yml` with `MAILOSAUR_API_KEY`, `MAILOSAUR_SERVER_ID`, `MAHERE_EMAIL_API_KEY`, and `MAHERE_EMAIL_FROM` (uploading `playwright-report/` on failure).

### Phase 3 — Deployed e2e job (`ci/e2e-deploy`)

- Add a non-required `e2e-deploy` CI job triggered on a nightly `schedule` and `workflow_dispatch` (accepting an optional `base_url` input defaulting to `https://mahere-dev.netlify.app`).
- Set `MAHERE_E2E_BASE_URL` so Playwright runs the exact same suite against the deployed target without starting `webServer`, uploading `playwright-report/` on failure.

## Dependencies

- **Runtime (`dependencies`):** none (`createResendSender` uses Node 24's built-in `fetch`).
- **Dev (`devDependencies`, Phase 2):** install exact-pinned versions published at least 7 days before installation (`npm view <pkg>@<version> time --json`; pass `--before=<7 days ago>` so transitive packages also satisfy the 7-day rule):
  - `mailosaur@11.2.0` (verify publish date when installing)
  - `@playwright/test` (from [07-core-e2e](07-core-e2e.md))
  - `@axe-core/playwright` (from [07-core-e2e](07-core-e2e.md))

List exact versions and publish dates in the Phase 2 PR description.

## Tests

- **Phase 1 unit tests (`src/server/email/sender.test.ts`):**
  - `createResendSender` sends the expected POST body and `Authorization` header, succeeds on 2xx, throws on non-2xx, and never logs `msg.text` or OTP codes.
  - `resolveEmailSender` throws in production (`env === 'production'`) when `MAHERE_EMAIL_API_KEY` or `MAHERE_EMAIL_FROM` is unset, and ignores `MAHERE_E2E_OTP_FILE` in production.
  - `resolveEmailSender` uses Resend when `apiKey` and `from` are provided, and falls back to `createConsoleSender()` (optionally wrapped with `createOtpFileSender`) in non-production when `apiKey` is unset.
- **Phase 2 e2e tests (`npm run test:e2e`):**
  - Fresh `/sign-up` + Mailosaur OTP retrieval + `/app` load passes locally and in the CI `e2e` job.
  - Core board, item detail, settings, and axe checks (zero serious/critical violations) pass using saved `storageState`.
  - Offline local fallback with `MAHERE_E2E_OTP_FILE` (and no Mailosaur/Resend env vars) still passes.
- **Phase 3 deployed e2e:**
  - `e2e-deploy` passes via `workflow_dispatch` against `https://mahere-dev.netlify.app`.

## Docs (with implementation PRs)

- **Phase 1:** add `docs/adr/0014-transactional-email-and-e2e-inbox.md`; update [docs/status.md](../status.md) with completion and verification notes.
- **Phase 2:** update `README.md` with local e2e instructions (Mailosaur primary flow and `MAHERE_E2E_OTP_FILE` offline fallback); update [docs/status.md](../status.md).
- **Phase 3:** update [docs/status.md](../status.md) with deployed `e2e-deploy` verification notes.

## Manual steps

- Complete the Ash prerequisites (Resend domain verification, sending-scoped API key, Mailosaur inbox, Terraform PR in `ash-c/github-infra` for `MAHERE_EMAIL_FROM`, and secrets in Netlify UI, GitHub Actions, and Devin).
- Do **not** add `e2e` or `e2e-deploy` to required status checks in `ash-c/github-infra` — `check` stays the sole required check.

## Rollout

1. Complete the Ash prerequisites above.
2. Ship Phase 1 (`email/resend-sender`): verify real OTP delivery on deploy preview and `mahere-dev`, and confirm Netlify function logs contain no OTP codes.
3. Ship Phase 2 (`core/e2e`, after [06-core-ui](06-core-ui.md)): verify both `check` and `e2e` pass in GitHub Actions.
4. Ship Phase 3 (`ci/e2e-deploy`): run `workflow_dispatch` against `mahere-dev` and verify green.
5. Before promoting Phase 1 to `release/prod`, confirm `MAHERE_EMAIL_API_KEY` and `MAHERE_EMAIL_FROM` are set on `mahere-prod` so `resolveEmailSender` does not throw at runtime.

## Verification

- [ ] Phase 1: `npm run check` passes; unit tests cover `createResendSender`, production fail-closed guard, and offline `MAHERE_E2E_OTP_FILE` fallback.
- [ ] Phase 1: real OTP email delivered via Resend on `mahere-dev`; zero OTP codes appear in Netlify function logs.
- [ ] Phase 2: `mailosaur@11.2.0`, `@playwright/test`, and `@axe-core/playwright` exact-pinned (>= 7 days old, including transitives).
- [ ] Phase 2: `npm run test:e2e` passes locally (Mailosaur primary and `MAHERE_E2E_OTP_FILE` offline fallback) and in the CI `e2e` job with zero serious/critical axe violations.
- [ ] Phase 3: `e2e-deploy` job passes against `https://mahere-dev.netlify.app` via `workflow_dispatch` and nightly schedule (`check` remains the only required check).

## Risks

- **Cost:** Mailosaur is ~$20/mo. Keeping it behind `e2e/otp.ts` makes switching to `testmail.app` or a Cloudflare Email Worker a one-file change if cost becomes an issue.
- **Quotas:** Resend's free tier is 100 emails/day and 3,000/month. Each e2e run sends ~2 OTPs (`globalSetup` + `e2e/auth.spec.ts`), which fits comfortably within quota; developers can use the `MAHERE_E2E_OTP_FILE` fallback during tight local loops to avoid burning quota.
- **Rate limits:** Better Auth caps `/email-otp/send-verification-otp` at 3 sends per 60s per IP. Keeping OTP requests to <= 2 per run stays under the cap locally and in CI; running `e2e-deploy` nightly / on-demand rather than on every PR avoids concurrent runner IP collisions against `mahere-dev`.
- **External flakiness:** Real email delivery + inbox polling adds a few seconds of latency and depends on Resend and Mailosaur availability. Keeping `e2e` and `e2e-deploy` non-required ensures third-party hiccups never block PR merges, while retries and uploaded Playwright reports surface real regressions.
- **Test account accumulation:** Each deployed run creates a new `e2e-<run>-<rand>@<server>.mailosaur.net` user in `mahere-dev`'s database; acceptable for dev and easily identifiable by domain/prefix if periodic cleanup is needed later.
- **Production fail-closed misconfiguration:** Throwing when `MAHERE_EMAIL_API_KEY` or `MAHERE_EMAIL_FROM` is missing prevents silent log-only fallback, which means `mahere-prod` env vars must be in place before promoting Phase 1 to `release/prod`.
