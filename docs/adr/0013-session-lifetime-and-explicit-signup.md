# 0013. 30-day rolling sessions and explicit sign-up

- Status: Accepted
- Date: 2026-12-22

## Context

Previously, Mahere's single `/sign-in` route both signed existing users in and auto-created accounts for unknown emails with `name = ''`, and Better Auth used its default 7-day session lifetime with no cookie cache. That created two problems:

- **Accidental account creation and missing names:** mistyping an email address on `/sign-in` silently created a blank-name account whenever sign-ups were open.
- **Short sessions and extra DB lookups:** 7-day sessions forced frequent re-authentication for a daily task tracker, and every `/api/auth/get-session` call hit PostgreSQL without a cookie cache.

Options considered for session lifetime included fixed 7-day or 30-day sessions, 30-day rolling sessions with an absolute cap, and 30-day rolling sessions with a short signed cookie cache. For separating sign-up from sign-in, we considered adding custom endpoints versus reusing Better Auth's `/api/auth/email-otp/send-verification-otp` (with its existing DB rate limiting and OTP storage) plus an intent header and server-side `user.create.before` validation.

## Decision

Split the email-OTP flow into explicit `/sign-up` (first name + email) and `/sign-in` routes, and configure Better Auth with 30-day rolling sessions backed by a 5-minute signed cookie cache.

- **Intent-aware OTP delivery:** both `/sign-in` and `/sign-up` call `POST /api/auth/email-otp/send-verification-otp` with `type: 'sign-in'` and an `x-mahere-auth-intent: sign-up | sign-in` header (missing or unknown values default to `sign-in`). Unknown emails on `sign-in` intent return `200 { success: true }` without sending a code and show generic UI copy to avoid account enumeration. Existing emails on `sign-up` intent receive a sign-in code noting they already have an account; verifying signs them in without modifying their stored name.
- **Server-side account-creation backstop:** `databaseHooks.user.create.before` enforces both the existing sign-up gate (`403 signups_closed`) and first-name validation (`400 first_name_required`: trimmed string, 1–50 characters, no Unicode control characters `\p{Cc}`), storing the normalized first name in `user.name` with no database migration. Intent and first-name helpers live in `src/server/services/signups.ts` (sharing header/length constants via `src/shared/auth.ts`).
- **30-day rolling sessions + cookie cache:** configure Better Auth `session` with `expiresIn: 30d`, `updateAge: 1d`, and `cookieCache: { enabled: true, maxAge: 300 }` (default signed `compact` strategy), with no absolute session cap and keeping the default 1-day `freshAge` for future sensitive operations.
- **Client session refresh:** configure `createAuthClient` with explicit `sessionOptions: { refetchOnWindowFocus: true }` and guard `_authed.tsx` with `authClient.useSession()` alongside `beforeLoad` so expired or revoked sessions redirect to `/sign-in?redirect=<path>`. Add `/sign-up` to `RECORDING_PAUSED_ROUTES` in `src/web/observability/posthog.ts`.

## Consequences

- Active solo developers stay signed in across weeks with at most one session write per day, and most session checks are served from the signed `mahere.session_data` cookie cache.
- Mistyped emails on `/sign-in` no longer send OTPs or create stray accounts, and new accounts always have a validated first name.
- **Cookie-cache revocation window:** a revoked session or sign-out from another browser can remain valid for up to 5 minutes until `mahere.session_data` expires (sign-out in the same browser clears the cookie immediately).
- **No absolute session cap:** sessions roll indefinitely while active; revisit if API keys or MCP OAuth later warrant stricter bounds.
- **Email OTP is not phishing-resistant:** passkeys (WebAuthn via Better Auth's passkey plugin) are the planned follow-up after launch hardening to make sign-in phishing-resistant, with email OTP retained as fallback and account recovery.
- **Existing accounts and e2e setup:** existing accounts created with `name = ''` keep working (editing the name belongs to Core UI `/app/settings`), and Plan 07's e2e `globalSetup` must use `/sign-up` for fresh test accounts.
