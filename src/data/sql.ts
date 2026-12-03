// Minimal SQL interface so storage and sync logic can run against op-sqlite in
// the app and node:sqlite in tests.
export type SqlValue = string | number | null;
export type Row = Record<string, unknown>;

export interface SqlExec {
  execute(sql: string, params?: SqlValue[]): Promise<{ rows: Row[] }>;
}

export interface SqlDb extends SqlExec {
  transaction(fn: (tx: SqlExec) => Promise<void>): Promise<void>;
}

const LOCAL_SCHEMA = [
  `create table if not exists kv (key text primary key, value text not null)`,
  // Server data cached per signed-in account (cache isolation on account switch).
  `create table if not exists cache (
     user_id text not null, key text not null, json text not null, updated_at integer not null,
     primary key (user_id, key))`,
  // Durable queue of writes made offline or not yet acknowledged by the server.
  `create table if not exists outbox (
     id text primary key,
     user_id text not null,
     group_id text not null,
     operation text not null,
     entity_id text not null,
     idempotency_key text not null unique,
     payload_json text not null,
     created_at integer not null,
     attempt_count integer not null default 0,
     next_attempt_at integer not null,
     last_error text,
     last_error_code text,
     status text not null check (status in ('pending','failed')))`,
  `create index if not exists outbox_user_idx on outbox(user_id, status, created_at)`,
];

export async function migrateLocal(db: SqlDb): Promise<void> {
  for (const stmt of LOCAL_SCHEMA) {
    await db.execute(stmt);
  }
}
