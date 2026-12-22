# Mahere: separate sign-up / sign-in and 30-day rolling sessions

Split the single email-OTP flow into explicit `/sign-up` (email + first name) and `/sign-in` routes, and configure Better Auth sessions as 30-day rolling sessions. Expiry extends at most once a day, a 5-minute signed cookie cache sits in front, and the client re-checks the session when the window regains focus.

## Context (verified)

- `src/server/auth/auth.ts` uses `better-auth@1.7.29` `emailOTP`. Today `/sign-in` both signs people in and creates accounts: `signIn.emailOtp` auto-creates an unknown user with `name: name || ""` (routes.mjs L377-389), and the OTP is consumed *before* `createUser`.
- `sendVerificationOTP(data, ctx)` receives the endpoint `ctx`, so request headers are available. The request body schema only takes `email` and `type`.
- `signIn.emailOtp` already accepts an optional `name`, which is only used when it creates the user.
- No `session` config exists, so Better Auth defaults apply: 7-day `expiresIn`, 1-day `updateAge`, no cookie cache. `requireSession` calls `auth.api.getSession` but throws away any Set-Cookie headers, so refreshes only reach the browser through `/api/auth/get-session`, which `_authed.tsx` `beforeLoad` calls on every navigation.
- `user.name` is `text NOT NULL`, so first name fits in it with **no migration**.
- Plans 06/07 are frozen. Plan 07's e2e `globalSetup` signs in a fresh test email through `/sign-in`. After this change that email has to go through `/sign-up`, which is recorded under "Changes from plan" in status.md.

## Decisions (confirmed with Ash)

- Sessions: `expiresIn` 30 days, rolling (`updateAge` 1 day), `cookieCache` 5 min (signed `compact`), no absolute cap. Keep the default `freshAge` (1 day) for future sensitive operations.
- Sign-up collects first name only, stored in `user.name`, trimmed, 1–50 chars, no control characters.
- If sign-in is requested for an unknown email, **no code is sent** and the UI copy stays generic, so the response doesn't reveal whether an account exists.

## Design

### Telling sign-up and sign-in sends apart
Both pages call `POST /api/auth/email-otp/send-verification-otp` with `type: 'sign-in'`. This reuses Better Auth's DB rate limits and OTP storage. The client adds the header `x-mahere-auth-intent: sign-up | sign-in`. A missing or unknown value means `sign-in`, the safe default.

`sendVerificationOTP` logic:

| user exists? | intent | action |
|---|---|---|
| yes | sign-in | send "Your Mahere sign-in code" |
| yes | sign-up | send the sign-in code with "You already have a Mahere account, use this code to sign in" (no enumeration; verifying signs them in and ignores the name) |
| no | sign-in | send nothing (return success) |
| no | sign-up | `isSignupAllowed`, and if allowed send "Your Mahere sign-up code" |

### Account-creation backstop (`databaseHooks.user.create.before`)
- Existing `assertSignupAllowed` stays (403 `signups_closed`).
- New: `normalizeFirstName(userData.name)`. If invalid, throw `APIError('BAD_REQUEST', { code: 'first_name_required', ... })`. If valid, return `{ data: { ...userData, name: normalized } }`.
- This covers an unknown email that verifies a code without a name, for example someone who requested a code on `/sign-up` and then entered it on `/sign-in`. The code gets burned in that case, which is acceptable, and the error copy points them to sign-up.

### Where the helpers live (AGENTS.md: the sign-up gate lives only in `signups.ts`)
Add these to `src/server/services/signups.ts`:
- `AUTH_INTENT_HEADER = 'x-mahere-auth-intent'`, `type AuthIntent = 'sign-in' | 'sign-up'`, `parseAuthIntent(value: string | null | undefined): AuthIntent`
- `FIRST_NAME_MAX_LENGTH = 50`, `normalizeFirstName(raw: unknown): string | null` (Zod: string, trim, 1–50, reject `\p{Cc}`)

The browser can't import server code, so export `AUTH_INTENT_HEADER` and `FIRST_NAME_MAX_LENGTH` from a new `src/shared/auth.ts` and have `signups.ts` re-use them.

### Sessions (`createAuth`)
```ts
export const SESSION_EXPIRES_IN = 60 * 60 * 24 * 30; // 30 days
export const SESSION_UPDATE_AGE = 60 * 60 * 24;      // 1 day
export const SESSION_COOKIE_CACHE_MAX_AGE = 60 * 5;  // 5 minutes
session: {
  expiresIn: SESSION_EXPIRES_IN,
  updateAge: SESSION_UPDATE_AGE,
  cookieCache: { enabled: true, maxAge: SESSION_COOKIE_CACHE_MAX_AGE },
},
```
Consequence: a revoked session can stay valid for up to 5 minutes (until the cookie cache expires). This gets documented in the ADR.

### Client
- `src/web/auth/client.ts`: `createAuthClient({ ..., sessionOptions: { refetchOnWindowFocus: true } })` (explicit) and a `sendOtp(email, intent)` helper that passes `fetchOptions: { headers: { [AUTH_INTENT_HEADER]: intent } }`.
- `src/web/routes/_authed.tsx`: keep the `beforeLoad` redirect, and make `AuthedLayout` call `authClient.useSession()`. When it resolves to no session (e.g. expired or revoked, noticed when the window regains focus), navigate to `/sign-in?redirect=<current path>`. Navigation plus focus refetches keep the daily rolling refresh going.
- Shared auth UI: extract the email-or-code step layout, error alert, `getSafeRedirect` and `formatAuthError` into `src/web/auth/` (e.g. `OtpAuthForm.tsx` + `errors.ts`) so both routes reuse them. `formatAuthError` adds `first_name_required` with the copy "Please enter your first name to create an account."
- `src/web/routes/sign-in.tsx`: send with `intent: 'sign-in'`. Code-step copy: "If an account exists for {email}, we've sent a 6-digit code." Add a "New to Mahere? Create an account" link to `/sign-up` that keeps `redirect`.
- New `src/web/routes/sign-up.tsx`: First name (`autoComplete="given-name"`, `maxLength=50`, required) plus Email, then the code step. Verify calls `authClient.signIn.emailOtp({ email, otp, name: firstName.trim() })`. Add an "Already have an account? Sign in" link. Same `redirect` validation.
- `src/web/routes/index.tsx`: when signed out, show both "Sign in" and "Sign up" links.
- `src/web/observability/posthog.ts`: `RECORDING_PAUSED_ROUTES = ['/sign-in', '/sign-up']`. The first name is never sent to PostHog (`identifyUser` keeps sending only id and plan).
- Regenerate and commit `src/web/routeTree.gen.ts`.

### Existing accounts
Ash's `mahere-dev` account was created with `name = ''`. It keeps working (`/api/app/me` allows an empty string). Editing the name belongs to the Core UI `/app/settings` work and is out of scope here; this is noted in status.md.

## Implementation steps (one PR, branch `auth/signup-sessions`)
1. `src/shared/auth.ts`: shared constants.
2. `src/server/services/signups.ts`: `parseAuthIntent` and `normalizeFirstName`, with tests in `signups.test.ts`.
3. `src/server/auth/auth.ts`: session config constants, the intent-aware `sendVerificationOTP` (three email texts), and first-name validation in `user.create.before`.
4. `src/server/auth/auth.test.ts`: new server tests (below).
5. Web: client helper, shared auth form/errors, `sign-in.tsx` rewrite, new `sign-up.tsx`, `_authed.tsx` `useSession` guard, `index.tsx` links, `RECORDING_PAUSED_ROUTES`, route tree regen.
6. `src/web/auth/auth.test.tsx` (+ `posthog.test.ts`): new web tests (below).
7. Docs:
   - `docs/plans/08-auth-signup-sessions.md`: this plan, frozen once approved.
   - `docs/adr/0013-session-lifetime-and-explicit-signup.md` from the Home Repo template.
   - `docs/status.md`: Done entry, Current phase note, and "Changes from plan" covering the plan-07 e2e `globalSetup` needing `/sign-up` for a fresh email, the `first_name_required` code, and `x-mahere-auth-intent`.
   - `AGENTS.md` Auth rules: "Account creation requires `x-mahere-auth-intent: sign-up` on the OTP send and a valid first name in `user.create.before`; intent and name helpers live in `src/server/services/signups.ts`."
   - `docs/architecture.md` Roadmap:
     - Update item 1 (Auth) to mention separate sign-up and sign-in (first name only) and 30-day rolling sessions (refreshed daily, 5-min cookie cache).
     - Add a new last item: **"Passkeys (future):** add WebAuthn passkeys through Better Auth's passkey plugin as a phishing-resistant, faster sign-in method alongside email OTP. OTP stays the fallback and handles account recovery. Planned separately, after launch hardening."
   - `docs/adr/0013`: under Consequences, note that passkeys are the planned follow-up to make sign-in phishing-resistant, and that email OTP is not phishing-resistant.

## Tests

**Server (`auth.test.ts`, against `@netlify/database-dev`):**
- Sign-up intent, unknown email, gate open: one email with the sign-up subject. Verifying with `name: '  Ash  '` creates a user with name `Ash`, seeds defaults, and sets a session cookie.
- Sign-in intent and no-header cases, unknown email: `200 {success:true}`, no email captured, no user row.
- Unknown email verifies a sign-up-issued code without a name, with only whitespace, or with 51 chars: `400 first_name_required`, no user row.
- Sign-up intent, existing email: the "already have an account" email is sent. Verifying with a different name signs in and leaves the stored name unchanged.
- Sign-up intent, closed gate, not allowlisted: no email. Existing `signups_closed` 403 test still passes.
- Sessions: after sign-in, `session.expiresAt` is within ±1 min of now + 30d and a `mahere.session_data` cookie is set. Backdating `updatedAt`/`expiresAt` in the DB by more than 1 day and calling `GET /api/auth/get-session?disableCookieCache=true` extends `expiresAt` to about now + 30d and returns Set-Cookie. A session less than 1 day old is not rewritten.
- Existing rate-limit test stays green (4th send returns 429).

**Unit (`signups.test.ts`):** `parseAuthIntent` (sign-up, sign-in, null, garbage) and `normalizeFirstName` (trim, empty, 50 vs 51 chars, control characters, non-string).

**Web (`auth.test.tsx`):**
- `/sign-up` renders the first name and email fields, sends the intent header, and passes `name` to `signIn.emailOtp`.
- `/sign-in` sends the `sign-in` intent, shows the generic copy, and links to `/sign-up` keeping `redirect`.
- `formatAuthError('first_name_required')`.
- `_authed` redirects when `useSession` resolves to null.
- `RECORDING_PAUSED_ROUTES` includes `/sign-up`.

## Verification
- `npm run check` (lint, format:check, typecheck, test:coverage with 80% per-file gates, build).
- `npm run db:generate` produces no diff (no schema change).
- Deploy preview: `/api/health` 200; `/api/auth/get-session` 200 null; unauthenticated `/api/app/me` 401. Ash then does a manual end-to-end check (codes come from Netlify function logs):
  - sign up with a new email and first name, landing on `/app`
  - sign out, then sign in again
  - request a sign-in code for an unknown email and confirm no code appears in the logs
  - confirm the `mahere.session_token` cookie's Max-Age is about 30d
- Record the evidence in status.md verification notes.

## Risks / considerations
- The intent header is client-supplied. That's fine: it only decides *whether a code is sent* to unknown emails, and creating an account still has to pass the gate plus the first-name check server-side.
- Cookie cache delays revocation and sign-out-elsewhere by up to 5 minutes. Sign-out in the same browser clears it immediately.
- Plan 07's e2e flow has to sign up (not sign in) on a fresh DB. Sign-up still takes 1 OTP send, so the 3/60s rate-limit budget is unchanged.
- No absolute session cap, as chosen. Revisit if API keys or MCP OAuth later call for stricter sessions.
