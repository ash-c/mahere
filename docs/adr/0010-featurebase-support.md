# 0010. Use Featurebase Free plus an in-app verified "Report a problem" form for support

- Status: Accepted
- Date: 2026-12-08

## Context

Mahere needs customer support chat, a help centre, a public feedback board, roadmap, and changelog on a zero-cost tier, plus a trustworthy channel for account and billing support requests.

Options considered:

- **Featurebase Free + in-app report form:** includes Messenger chat, inbox, up to 50 help centre articles, 1 public feedback board, 1 roadmap, and public changelog (1 seat), paired with a session-authenticated report form we own.
- **Crisp Free:** capped at 100 profiles.
- **Chatwoot Hacker:** limited to 500 conversations/month and 30-day history (though self-hostable as a future option).
- **Intercom:** no free plan.
- **tawk.to:** chat-only without integrated help centre, feedback board, roadmap, and changelog.

## Decision

Use Featurebase Free (lazily loaded in `src/web/support/`) for public help, feedback, roadmap, changelog, and general chat, combined with a session-authenticated in-app **"Report a problem"** form (`POST /api/app/support/reports`), implemented in the Support + launch plan.

- Because Featurebase's automatic user identity verification is paid-only, chat users are treated as unverified; the widget may prefill name/email for convenience but is **never trusted for account or billing actions**.
- **All billing and account issues go through the in-app report form**, which attaches verified server context (user ID, email, plan, billing status, commit SHA, PostHog session/replay URL), persists the report in `support_reports`, emails the support inbox, and rate-limits per user.

## Consequences

- Provides a full support, docs, and feedback portal at zero cost while keeping account/billing support verified and independent of Featurebase's free-tier terms.
- Featurebase Free retains Featurebase branding, 1 seat, and a 15-email/month changelog limit; upgrading to Featurebase Growth or switching to Chatwoot later leaves the in-app report form intact.
- Featurebase script, frame, and API domains must be allowed in the Launch CSP and disclosed in the privacy policy.
