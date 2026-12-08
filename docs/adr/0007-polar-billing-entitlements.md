# 0007. Use Polar for billing with local entitlements as source of truth

- Status: Accepted
- Date: 2026-12-08

## Context

Mahere is a public SaaS operated from New Zealand and needs global tax (VAT/GST) handling, chargeback protection, hosted checkout, and a customer portal with three tiers: Free, Pro (monthly and annual), and Lifetime (one-off purchase granting Pro forever).

Options considered:

- **Polar (Merchant of Record):** handles worldwide VAT/GST and chargebacks, offers a Better Auth plugin, supports subscriptions and one-off products, and pays out via Stripe Connect Express.
- **Paddle:** requires manual approval and lacks a first-party Better Auth plugin.
- **Stripe direct:** requires Mahere to handle global sales tax/VAT/GST compliance directly.
- **Stripe Managed Payments:** does not onboard New Zealand sellers.
- **Lemon Squeezy:** shutting down on 2027-03-31.

## Decision

Use Polar as Merchant of Record via the Better Auth Polar plugin, while keeping Mahere's own `billing_accounts` table as the sole source of truth for entitlements.

- Polar webhooks only sync state into `billing_accounts`; all plan limits and feature gates (`maxProjects`, `customStatuses`, `maxWebhooks`, `maxApiKeys`, `apiRatePerMinute`) live in code (`src/server/entitlements/plans.ts`) and are enforced in `src/server/services/`.
- **Downgrade flow:** cancellation retains Pro until `current_period_end`; failed payment (`past_due`) retains Pro for a grace period (`grace_until`, 14 days initially). Afterward the account becomes Free with **read-only overflow**: projects beyond `maxProjects` (including archived projects, ranked by most recently updated) get `locked_at` (`403 project_locked` on writes), custom statuses become uneditable, webhooks pause (`paused_reason = plan`), and excess API keys are disabled keeping the newest. Upgrading clears all locks immediately; no user data is ever deleted.

## Consequences

- Global tax and checkout compliance are offloaded to Polar, while isolating billing-provider coupling to webhook sync and checkout routes.
- REST, MCP, and UI return identical entitlement error codes.
- Polar's fees (5% + 50c, plus 1.5% on non-US cards) take a larger share of low monthly prices, making annual and lifetime pricing important to calibrate.
- Lifetime purchases create ongoing hosting liability with no recurring revenue and should be priced or capped accordingly.
