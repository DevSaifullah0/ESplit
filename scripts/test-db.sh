#!/usr/bin/env bash
# Applies the Supabase shim + all migrations to a scratch database and runs
# supabase/tests/database.test.sql. Needs a reachable PostgreSQL server.
#   PGHOST / PGPORT / PGUSER select the server (defaults: libpq defaults).
set -euo pipefail
cd "$(dirname "$0")/.."

DB="esplit_test_$$"
psql -q -d postgres -c "create database $DB" >/dev/null
trap 'psql -q -d postgres -c "drop database if exists $DB" >/dev/null' EXIT

# Roles are cluster-wide; create them only if missing.
psql -q -d "$DB" -v ON_ERROR_STOP=1 -c "do \$\$ begin
  if not exists (select from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
  if not exists (select from pg_roles where rolname = 'service_role') then create role service_role nologin bypassrls; end if;
end \$\$;" >/dev/null
grep -v '^create role' supabase/tests/shim.sql | psql -q -d "$DB" -v ON_ERROR_STOP=1 >/dev/null

for f in supabase/migrations/*.sql; do
  psql -q -d "$DB" -v ON_ERROR_STOP=1 -f "$f" >/dev/null
done

psql -q -d "$DB" -v ON_ERROR_STOP=1 -o /dev/null -f supabase/tests/database.test.sql
