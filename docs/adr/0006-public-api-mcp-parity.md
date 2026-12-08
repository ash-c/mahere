# 0006. Enforce Public API and MCP parity with a separate private app API

- Status: Accepted
- Date: 2026-12-08

## Context

Mahere exposes both a REST API and an MCP server for developers and AI agents, alongside account-management endpoints (billing, API keys, webhooks, account status template, support). If REST and MCP are maintained separately they drift, and if account-management endpoints share the public surface they risk leaking into API keys or MCP tools.

## Decision

Split the HTTP API into two explicit surfaces and back the public surface with a single operation registry:

- **Public API (`/api/v1/*`) and MCP (`/mcp`):** strictly limited to **projects, project statuses, and items**. Defined once in `src/server/operations/` (Zod input/output, summary, entitlement, handler) so `/api/v1`, `/mcp`, and OpenAPI are generated from the same registry. Accepts Bearer API keys (`mahere_...`) or session cookies.
- **Private app API (`/api/app/*`):** plain Hono routes in `src/server/http/app-routes/`, never placed in the operation registry. Accepts session cookies only (API keys rejected with 401) and enforces same-origin/CSRF checks on mutations. Handles account/profile, account status template, API keys, webhooks, billing, support reports, and settings.
- A test asserts that the set of REST operations equals the set of MCP tools.

## Consequences

- REST, MCP, and OpenAPI cannot drift in schema, naming, or entitlement enforcement.
- Sensitive account actions cannot accidentally appear as MCP tools or API-key-accessible endpoints.
- Both `/api/v1` and `/api/app` sub-routers exist from the foundation scaffold so later phases mount routes into the right boundary immediately.
