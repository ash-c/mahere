# 0008. Use account status template with live inheritance and copy-on-write overrides

- Status: Accepted
- Date: 2026-12-08

## Context

Solo developers want consistent workflow columns across projects (defaulting to Backlog, Todo, In Progress, Done, Cancelled) without repeating setup, while Pro users also want the freedom to customise statuses for a specific project.

Options considered:

- **Account template + per-project copy-on-write with live inheritance:** projects inherit the account template live until their statuses are first edited, at which point they copy into project-owned rows.
- **Eager copy on project creation:** template changes would not propagate to existing projects.
- **Global statuses only:** prevents per-project workflow customisation.

## Decision

Store both account template statuses (`project_id = null`) and project override statuses (`project_id = <id>`) in `statuses`, controlled by `projects.statuses_customized_at`.

- While `statuses_customized_at` is null, a project resolves to the user's account template and its items reference template status rows; template edits apply live.
- On the first status edit to a project, a single transaction copies the template rows into project-owned rows keeping the same `key` slugs, remaps the project's items to the new rows, sets `statuses_customized_at`, applies the edit, and emits `project.statuses_customized`.
- Because status IDs change once on customisation, each status carries a stable per-project `key` slug, items return `status: { id, key, name, category }`, and write endpoints accept `statusKey` or `statusId`.
- Deleting any status requires a `reassignTo` target in the same transaction, and at least one `unstarted` and one `done` status must remain.
- Free accounts use the fixed default template; status write operations return `403 { code: "plan_required", entitlement: "customStatuses" }`.

## Consequences

- Most projects automatically stay in sync with the user's preferred workflow while Pro users can still diverge per project.
- API and MCP clients remain resilient across copy-on-write by addressing statuses via stable `key` slugs.
- Live inheritance and transactional template deletion/reassignment are the most intricate part of the core domain and require thorough transactional tests in the Core plan.
