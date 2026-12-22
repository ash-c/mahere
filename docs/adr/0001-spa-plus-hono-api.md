# 0001. Use a Vite React SPA with a Hono API on Netlify Functions

- Status: Accepted
- Date: 2026-12-08

## Context

Mahere needs a responsive web application for solo developers plus a clean HTTP API (`/api/v1`, `/api/app`, `/api/auth`, `/api/health`), an MCP server (`/mcp`), and background webhook delivery, all hosted on Netlify.

Options considered:

- **Vite + React 19 SPA with a separate Hono API on Netlify Functions:** clean boundary between static CDN frontend and API/MCP/worker functions; standard SPA routing via TanStack Router and data fetching via TanStack Query.
- **TanStack Start:** full-stack SSR framework; adds SSR/server-function complexity we do not need for an authenticated task tracker where SEO applies only to static landing/docs pages, and tightly couples frontend routing to server execution.
- **React Router 7 (framework mode):** similar SSR coupling and loader/action conventions that diverge from having one shared Hono + service layer serving REST, MCP, and the UI.

## Decision

Build the frontend as a Vite + React 19 SPA using TanStack Router (file-based) and TanStack Query, served statically from Netlify CDN with a `/* -> /index.html` SPA fallback, and build the backend API as a Hono application deployed via Netlify Functions v2 (`hono/netlify` with `config.path = "/api/*"`).

- MCP (`/mcp`) and webhook delivery run as separate Netlify Functions sharing the same `src/server/services/` layer.
- TanStack Start and React Router 7 framework mode are rejected.

## Consequences

- Static assets serve directly from Netlify CDN without SSR cold starts or hydration overhead.
- Frontend and backend share TypeScript types and Zod schemas in `src/shared/` while keeping separate DOM (`tsconfig.web.json`) and Node (`tsconfig.server.json`) compilation targets.
- Hono gives a single `app.onError` hook for uniform JSON errors and server observability, and `app.request()` makes API integration tests fast without binding a port.
- `hono/netlify` works with Functions v2 and `config.path`, though neither it nor `@netlify/functions` exposes `context.waitUntil`, so background flushes (such as PostHog) must `await` before responding.
- Note (2026-12-22): with Hono 5 (`hono@5.0.3`), the Netlify adapter moved from `hono/netlify` to `@hono/netlify` (`@hono/netlify@1.0.2`), keeping the same `handle(app)` and `config.path` behaviour.
