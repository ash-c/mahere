# Mahere data model

Tables currently created by committed migrations: `app_meta` (Foundation), `user`, `session`, `account`, `verification`, `rate_limit`, `statuses`, and `billing_accounts` (Auth), and `projects`, `items`, and `item_events` (Core DB). Remaining tables are introduced in the plans that implement them.

## Auth (Better Auth)

- `user`, `session`, `account`, `verification` **(created in Auth)**: Better Auth core tables using text IDs, snake_case column names, and `on delete cascade` foreign keys to `user.id`.
- `rate_limit` **(created in Auth)**: Better Auth database rate-limit storage (`id`, unique `key`, `count`, `last_request` bigint).
- `apikey` _(planned: Public API)_: Better Auth API key plugin table (`mahere_` prefix).

## Billing

- `billing_accounts` **(created in Auth)**:
  - `user_id` (`text` PK, FK -> `user.id` `on delete cascade`)
  - `plan` (pg enum `billing_plan`: `free` | `pro`, default `free`)
  - `source` (pg enum `billing_source`: `none` | `subscription` | `lifetime`, default `none`)
  - `status` (pg enum `billing_status`: `active` | `past_due` | `canceled`, default `active`)
  - `current_period_end` (nullable `timestamptz`)
  - `grace_until` (nullable `timestamptz`)
  - `polar_customer_id` (nullable `text`)
  - `polar_subscription_id` (nullable `text`)
  - `updated_at` (`timestamptz` not null default `now()`)

## Core domain

- `projects` **(created in Core DB)**:
  - `id` (`uuid` PK, default `gen_random_uuid()`)
  - `user_id` (`text` not null, FK -> `user.id` `on delete cascade`)
  - `key` (`text` not null; unique `(user_id, key)` as `projects_user_key_unique`, e.g. `WEB`)
  - `name` (`text` not null)
  - `description` (`text` not null default `''`)
  - `item_seq` (`integer` not null default `0`, per-project item counter)
  - `statuses_customized_at` (nullable `timestamptz`; null = inherits account template)
  - `archived_at` (nullable `timestamptz`)
  - `locked_at` (nullable `timestamptz`; read-only overflow on downgrade)
  - `created_at` (`timestamptz` not null default `now()`)
  - `updated_at` (`timestamptz` not null default `now()`)
- `statuses` **(created in Auth; `project_id` FK and index created in Core DB)**:
  - `id` (`uuid` PK, default `gen_random_uuid()`)
  - `user_id` (`text` not null, FK -> `user.id` `on delete cascade`)
  - `project_id` (nullable `uuid`, FK -> `projects.id` `on delete cascade` **(created in Core DB)**; `null` = account template; indexed by `statuses_project_idx`)
  - `key` (`text` not null; unique `(user_id, project_id, key)` `NULLS NOT DISTINCT` as `statuses_user_project_key_unique`)
  - `name` (`text` not null)
  - `category` (pg enum `status_category`: `backlog`, `unstarted`, `started`, `done`, `cancelled`)
  - `position` (`integer` not null)
- `items` **(created in Core DB)**:
  - `id` (`uuid` PK, default `gen_random_uuid()`)
  - `project_id` (`uuid` not null, FK -> `projects.id` `on delete cascade`)
  - `number` (`integer` not null; unique `(project_id, number)` as `items_project_number_unique`, displayed as `WEB-12`)
  - `title` (`text` not null)
  - `description` (`text` not null default `''`, markdown)
  - `status_id` (`uuid` not null, FK -> `statuses.id` `on delete no action`, referencing either a template or project status; indexed by `items_status_idx`)
  - `priority` (`integer` not null default `0`, 0–4)
  - `rank` (`text` not null, fractional-index string)
  - `due_on` (nullable `date`)
  - `completed_at` (nullable `timestamptz`)
  - `created_at` (`timestamptz` not null default `now()`)
  - `updated_at` (`timestamptz` not null default `now()`)
- `item_events` **(created in Core DB)**:
  - Append-only activity log feeding item history and outbound webhooks.
  - `id` (`uuid` PK, default `gen_random_uuid()`)
  - `user_id` (`text` not null, FK -> `user.id` `on delete cascade`)
  - `project_id` (nullable `uuid`, no FK)
  - `item_id` (nullable `uuid`, no FK)
  - `type` (`text` not null)
  - `payload` (`jsonb` not null default `'{}'`)
  - `created_at` (`timestamptz` not null default `now()`)
  - Indexes: `item_events_user_created_idx (user_id, created_at)` and `item_events_item_created_idx (item_id, created_at)`

## Webhooks

- `webhooks`:
  - `id` (uuid PK)
  - `user_id` (FK -> `user.id`)
  - `project_id` (nullable FK -> `projects.id`; null = user-level)
  - `url`
  - `secret` (encrypted at rest)
  - `events` (`text[]`)
  - `active` (boolean)
  - `paused_reason` (nullable text, e.g. `plan`)
- `webhook_deliveries`:
  - `webhook_id` (FK -> `webhooks.id`)
  - `event_id` (FK -> `item_events.id`)
  - `status`
  - `attempts`
  - `last_response_code`
  - `next_attempt_at`

## Support

- `support_reports`:
  - `id` (uuid PK)
  - `user_id` (FK -> `user.id`)
  - `category` (`bug` | `billing` | `account` | `other`)
  - `message`
  - `context` (`jsonb`: plan, app version, PostHog session/replay URL)
  - `emailed_at` (nullable timestamptz)
  - `created_at` (timestamptz)

## App metadata (created in foundation)

- `app_meta`:
  - `key` (`text` PK)
  - `value` (`jsonb` not null)
  - `updated_at` (`timestamptz` not null default `now()`)
