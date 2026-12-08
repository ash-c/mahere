# 0004. Use Better Auth with email OTP

- Status: Accepted
- Date: 2026-12-08

## Context

Mahere needs user authentication for solo developer accounts, session cookies for the web app and private API, API keys (`mahere_` prefix) for the public API and MCP, and Polar billing integration. Password auth adds credential-stuffing and password-reset overhead; social-only login excludes users without specific OAuth accounts.

## Decision

Use Better Auth with email OTP (one-time passcodes) in the upcoming Auth plan, backed by the Drizzle adapter on Netlify Database.

- The email provider and verified sending domain remain an open decision to be finalised in the Auth plan; local development logs OTP codes.
- Better Auth's API key plugin and Polar plugin will be added in the Public API and Billing plans respectively.
- Sign-up seeds the user's default account status template and a Free `billing_accounts` row, gated by a sign-up toggle in `app_meta`.

## Consequences

- Users sign in without passwords while keeping account recovery simple.
- Better Auth provides first-party plugins for API keys, Polar billing, and future MCP OAuth 2.1.
- OTP endpoints require rate limiting to prevent email abuse, and transactional email deliverability depends on the provider and DNS setup chosen in the Auth plan.
