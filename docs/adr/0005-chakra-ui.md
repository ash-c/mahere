# 0005. Use Chakra UI 3 for components and styling

- Status: Accepted
- Date: 2026-12-08

## Context

Mahere is maintained by one developer and AI agents and needs accessible, composable UI primitives and consistent design tokens without maintaining a bespoke component library or separate CSS build pipeline. `ash-c/portfolio` already uses Chakra UI 3 (see its ADR 0001).

## Decision

Build all web UI with Chakra UI 3 (`@chakra-ui/react` with `@emotion/react`), styled through style props and tokens defined in `src/web/theme.ts` using `createSystem(defaultConfig, defineConfig(...))`.

- Wrap the application in `ChakraProvider value={system}`.
- Do not add standalone CSS files or CSS modules.

## Consequences

- Conventions, mental model, and testing patterns match `ash-c/portfolio`.
- Accessible primitives accelerate building forms, dialogs, and the Kanban board.
- Chakra UI 3 and Emotion add client bundle size and require using Chakra v3 APIs (`gap` instead of `spacing`, `createSystem` instead of `extendTheme`).
