# 06 — Offline Storage and Sync Design

## 1. Local tables
SQLite should contain:
- Cached groups and members.
- Cached expenses, splits and settlements.
- `outbox` commands.
- Sync metadata/cursors.
- Local status fields such as `pending`, `synced`, `failed`.

## 2. Outbox fields
- `id uuid primary key`
- `operation text`
- `entity_id uuid`
- `idempotency_key uuid unique`
- `payload_json text`
- `created_at`
- `attempt_count integer`
- `next_attempt_at`
- `last_error text null`
- `status text`

## 3. Write sequence
1. Validate locally.
2. Save command to outbox in a SQLite transaction.
3. Render pending state immediately.
4. When online, send oldest eligible command.
5. Reuse same idempotency key for every retry.
6. On success, merge canonical server response and mark acknowledged.
7. On permanent validation/authorization failure, mark failed and show actionable error; preserve user data for correction/export.

## 4. Retry strategy
- Exponential backoff with jitter.
- Respect server/network errors; do not retry permanent validation errors forever.
- Limit concurrent mutations per group initially to preserve ordering.
- Resume pending queue on app launch, foreground and connectivity restoration.

## 5. Conflict strategy
MVP recommendation:
- Create operations are append-only and idempotent.
- For edits, use optimistic versioning (`updated_at` or integer `version`) and reject stale updates with a conflict response.
- For delete, use explicit tombstone/reversal events.
- Do not use blind last-write-wins for financial records.

## 6. Reconciliation
- Re-fetch canonical server state after reconnect.
- Use server-side timestamps/cursors with overlap to avoid missing changes.
- Realtime is an optimization, not a guaranteed delivery mechanism.
- Ensure local cache is scoped to the signed-in account; clear or isolate user data on logout/account switch.

## 7. MVP boundary
Do not attempt full offline collaboration. Support offline creation of expenses and queue them for sync. Make pending status obvious and handle membership/permission changes at sync time.
