# Mahere data model (draft)

Only `app_meta` is created in the foundation migration. All other tables are introduced in the plans that implement them.

## Auth (Better Auth)

- `user`, `session`, `account`, `verification`: Better Auth core tables.
- `apikey`: Better Auth API key plugin table (`mahere_` prefix).

## Billing

- `billing_accounts`:
  - `user_id` (PK, FK -> `user.id`)
  - `plan` (`free` | `pro`)
  - `source` (`none` | `subscription` | `lifetime`)
  - `status` (`active` | `past_due` | `canceled`)
  - `current_period_end`
  - `grace_until`
  - `polar_customer_id`
  - `polar_subscription_id`
  - `updated_at`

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
- `statuses`:
  - `id` (uuid PK)
  - `user_id` (FK -> `user.id`)
  - `project_id` (nullable FK -> `projects.id`; null = account template)
  - `key` (slug, unique per `(user_id, project_id)`)
  - `name`
  - `category` (enum: `backlog`, `unstarted`, `started`, `done`, `cancelled`)
  - `position` (integer)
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
