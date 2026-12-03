# 02 — Technical Architecture

## 1. High-level components
- React Native CLI app (TypeScript): presentation, navigation, validation feedback and local persistence.
- SQLite: local cache and durable outbox for offline writes.
- Supabase Auth: identity and session management.
- Supabase PostgreSQL: source of truth for groups, members, expenses, splits, settlements and balances.
- PostgreSQL functions: atomic operations and authoritative financial calculations.
- Supabase Realtime: optional subscription for updates; do not treat realtime as the source of truth.
- Supabase Edge Functions: only for workflows requiring protected secrets, external APIs or orchestration.
- Sentry: crash and error reporting after privacy review.

## 2. Source of truth
PostgreSQL is authoritative for shared financial state. SQLite stores cached server data and pending local commands. A locally queued expense is marked pending until the server confirms it.

## 3. Write path
1. UI validates input for immediate feedback.
2. Client creates a UUID idempotency key.
3. Client stores the command in SQLite outbox before attempting network transmission.
4. Client calls a narrowly scoped database RPC or Edge Function.
5. Server authenticates the user, checks membership/role, validates amounts and performs one database transaction.
6. Server returns canonical records and server version/timestamps.
7. Client updates local cache and marks outbox item acknowledged.

## 4. Read path
- Fetch authorized records from Supabase.
- Cache results in SQLite.
- Use Realtime as an invalidation/update hint.
- On reconnect or app foreground, reconcile from the server using cursor/updated-at strategy.
- Do not assume Realtime delivers every event.

## 5. Architecture constraints
- Never expose service_role key in the app.
- Do not trust client-provided user IDs for authorization.
- Do not calculate final balances solely on the client.
- Avoid direct client writes to financial tables; route critical mutations through validated RPCs.
- Keep migrations and SQL functions in source control.
- Use separate Supabase projects for development and production.
