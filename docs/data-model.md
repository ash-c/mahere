# Mahere data model

Tables currently created by committed migrations: `app_meta` (Foundation), `user`, `session`, `account`, `verification`, `rate_limit`, `statuses`, and `billing_accounts` (Auth). Remaining tables are introduced in the plans that implement them.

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

- `projects`:
  - `id` (uuid PK)
  - `user_id` (FK -> `user.id`)
  - `key` (e.g. `WEB`, unique per `user_id`)
  - `name`
  - `description`
  - `item_seq` (integer, per-project item counter)
  - `statuses_customized_at` (nullable timestamptz; null = inherits account template)
  - `archived_at` (nullable timestamptz)
  - `locked_at` (nullable timestamptz; read-only overflow on downgrade)
  - `created_at`, `updated_at`
- `statuses` **(created in Auth)**:
  - `id` (`uuid` PK, default `gen_random_uuid()`)
  - `user_id` (`text` not null, FK -> `user.id` `on delete cascade`)
  - `project_id` (nullable `uuid`; `null` = account template; FK -> `projects.id` deferred to Core once `projects` exists)
  - `key` (`text` not null; unique `(user_id, project_id, key)` `NULLS NOT DISTINCT`)
  - `name` (`text` not null)
  - `category` (pg enum `status_category`: `backlog`, `unstarted`, `started`, `done`, `cancelled`)
  - `position` (`integer` not null)
- `items`:
  - `id` (uuid PK)
  - `project_id` (FK -> `projects.id`)
  - `number` (per-project sequence, displayed as `WEB-12`)
  - `title`
  - `description` (markdown)
  - `status_id` (FK -> `statuses.id`, referencing either a template or project status)
  - `priority` (0-4)
  - `rank` (fractional-index string)
  - `due_on`
  - `completed_at`
  - `created_at`, `updated_at`
- `item_events`:
  - Append-only activity log feeding item history and outbound webhooks.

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
