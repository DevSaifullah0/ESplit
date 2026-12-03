-- ESplit initial schema: groups, members, invites, expenses, splits,
-- settlements, audit events, idempotency log, RLS and mutation RPCs.
--
-- Conventions
--   * Money is integer minor units (bigint). Max 999_999_999_999_999 so values
--     stay exact as JSON numbers in JavaScript.
--   * All financial writes go through SECURITY DEFINER RPCs that use auth.uid().
--   * RPC errors are raised with errcode P0001 and a stable code as the message.

-- ---------------------------------------------------------------------------
-- Schemas
-- ---------------------------------------------------------------------------
create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to authenticated;

-- ---------------------------------------------------------------------------
-- Currencies (ISO 4217, circulating). exponent = number of minor-unit digits.
-- Keep in sync with src/domain/currencies.ts (enforced by a unit test).
-- ---------------------------------------------------------------------------
create table public.currencies (
  code char(3) primary key check (code ~ '^[A-Z]{3}$'),
  exponent smallint not null check (exponent between 0 and 4)
);

insert into public.currencies (code, exponent) values
  ('AED',2),('AFN',2),('ALL',2),('AMD',2),('AOA',2),('ARS',2),('AUD',2),('AWG',2),
  ('AZN',2),('BAM',2),('BBD',2),('BDT',2),('BHD',3),('BIF',0),('BMD',2),('BND',2),
  ('BOB',2),('BRL',2),('BSD',2),('BTN',2),('BWP',2),('BYN',2),('BZD',2),('CAD',2),
  ('CDF',2),('CHF',2),('CLP',0),('CNY',2),('COP',2),('CRC',2),('CUP',2),('CVE',2),
  ('CZK',2),('DJF',0),('DKK',2),('DOP',2),('DZD',2),('EGP',2),('ERN',2),('ETB',2),
  ('EUR',2),('FJD',2),('FKP',2),('GBP',2),('GEL',2),('GHS',2),('GIP',2),('GMD',2),
  ('GNF',0),('GTQ',2),('GYD',2),('HKD',2),('HNL',2),('HTG',2),('HUF',2),('IDR',2),
  ('ILS',2),('INR',2),('IQD',3),('IRR',2),('ISK',0),('JMD',2),('JOD',3),('JPY',0),
  ('KES',2),('KGS',2),('KHR',2),('KMF',0),('KPW',2),('KRW',0),('KWD',3),('KYD',2),
  ('KZT',2),('LAK',2),('LBP',2),('LKR',2),('LRD',2),('LSL',2),('LYD',3),('MAD',2),
  ('MDL',2),('MGA',2),('MKD',2),('MMK',2),('MNT',2),('MOP',2),('MRU',2),('MUR',2),
  ('MVR',2),('MWK',2),('MXN',2),('MYR',2),('MZN',2),('NAD',2),('NGN',2),('NIO',2),
  ('NOK',2),('NPR',2),('NZD',2),('OMR',3),('PAB',2),('PEN',2),('PGK',2),('PHP',2),
  ('PKR',2),('PLN',2),('PYG',0),('QAR',2),('RON',2),('RSD',2),('RUB',2),('RWF',0),
  ('SAR',2),('SBD',2),('SCR',2),('SDG',2),('SEK',2),('SGD',2),('SHP',2),('SLE',2),
  ('SOS',2),('SRD',2),('SSP',2),('STN',2),('SVC',2),('SYP',2),('SZL',2),('THB',2),
  ('TJS',2),('TMT',2),('TND',3),('TOP',2),('TRY',2),('TTD',2),('TWD',2),('TZS',2),
  ('UAH',2),('UGX',0),('USD',2),('UYU',2),('UZS',2),('VED',2),('VES',2),('VND',0),
  ('VUV',0),('WST',2),('XAF',0),('XCD',2),('XCG',2),('XOF',0),('XPF',0),('YER',2),
  ('ZAR',2),('ZMW',2),('ZWG',2);

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------
create table public.profiles (
  id uuid primary key references auth.users(id),
  display_name text not null check (char_length(btrim(display_name)) between 1 and 80),
  avatar_path text null,
  default_currency char(3) not null default 'USD' references public.currencies(code),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.groups (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 1 and 100),
  description text null check (description is null or char_length(description) <= 500),
  created_by uuid not null references public.profiles(id),
  base_currency char(3) not null references public.currencies(code),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz null
);

create table public.group_members (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.groups(id),
  user_id uuid not null references public.profiles(id),
  role text not null check (role in ('admin','member')),
  status text not null check (status in ('active','invited','left')),
  joined_at timestamptz null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (group_id, user_id)
);
create index group_members_user_idx on public.group_members(user_id);

create table public.group_invites (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.groups(id),
  token text not null unique,
  created_by uuid not null references public.profiles(id),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  revoked_at timestamptz null
);
create index group_invites_group_idx on public.group_invites(group_id);

create table public.expenses (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.groups(id),
  created_by uuid not null references public.profiles(id),
  paid_by uuid not null references public.profiles(id),
  title text not null check (char_length(btrim(title)) between 1 and 120),
  notes text null check (notes is null or char_length(notes) <= 1000),
  amount_minor bigint not null check (amount_minor > 0 and amount_minor <= 999999999999999),
  currency char(3) not null references public.currencies(code),
  expense_date date not null,
  version integer not null default 1,
  idempotency_key uuid not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by uuid null references public.profiles(id),
  deleted_at timestamptz null,
  deleted_by uuid null references public.profiles(id),
  delete_reason text null,
  unique (created_by, idempotency_key)
);
create index expenses_group_idx on public.expenses(group_id, expense_date desc);

create table public.expense_splits (
  id uuid primary key default gen_random_uuid(),
  expense_id uuid not null references public.expenses(id),
  user_id uuid not null references public.profiles(id),
  share_minor bigint not null check (share_minor >= 0),
  unique (expense_id, user_id)
);

create table public.settlements (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.groups(id),
  from_user_id uuid not null references public.profiles(id),
  to_user_id uuid not null references public.profiles(id),
  amount_minor bigint not null check (amount_minor > 0 and amount_minor <= 999999999999999),
  currency char(3) not null references public.currencies(code),
  settled_at timestamptz not null,
  created_by uuid not null references public.profiles(id),
  idempotency_key uuid not null,
  -- A reversal is a new settlement with from/to swapped that points at the original.
  reverses_settlement_id uuid null unique references public.settlements(id),
  reason text null check (reason is null or char_length(reason) <= 500),
  created_at timestamptz not null default now(),
  check (from_user_id <> to_user_id),
  unique (created_by, idempotency_key)
);
create index settlements_group_idx on public.settlements(group_id, settled_at desc);

create table public.audit_events (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.groups(id),
  actor_user_id uuid not null references public.profiles(id),
  entity_type text not null,
  entity_id uuid not null,
  action text not null,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index audit_events_group_idx on public.audit_events(group_id, created_at desc);

-- Idempotency log for every mutation RPC. Not readable by clients.
create table private.mutation_log (
  actor_user_id uuid not null,
  idempotency_key uuid not null,
  operation text not null,
  request_hash text not null,
  result jsonb null,
  created_at timestamptz not null default now(),
  primary key (actor_user_id, idempotency_key)
);

-- ---------------------------------------------------------------------------
-- updated_at maintenance
-- ---------------------------------------------------------------------------
create function private.touch_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end $$;

create trigger profiles_touch before update on public.profiles
  for each row execute function private.touch_updated_at();
create trigger groups_touch before update on public.groups
  for each row execute function private.touch_updated_at();
create trigger group_members_touch before update on public.group_members
  for each row execute function private.touch_updated_at();

-- Profile row for every new auth user.
create function private.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, display_name)
  values (
    new.id,
    coalesce(
      nullif(left(btrim(new.raw_user_meta_data->>'display_name'), 80), ''),
      nullif(split_part(coalesce(new.email, ''), '@', 1), ''),
      'User'
    )
  );
  return new;
end $$;

create trigger on_auth_user_created after insert on auth.users
  for each row execute function private.handle_new_user();

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------
create function private.fail(code text) returns void
language plpgsql as $$
begin
  raise exception '%', code using errcode = 'P0001';
end $$;

create function private.require_uid() returns uuid
language plpgsql stable set search_path = '' as $$
declare uid uuid := auth.uid();
begin
  if uid is null then perform private.fail('NOT_AUTHENTICATED'); end if;
  return uid;
end $$;

-- Used by RLS policies; SECURITY DEFINER so policies do not recurse.
create function private.is_active_member(p_group_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.group_members m
    where m.group_id = p_group_id and m.user_id = auth.uid() and m.status = 'active'
  );
$$;

create function private.is_group_admin(p_group_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.group_members m
    where m.group_id = p_group_id and m.user_id = auth.uid()
      and m.status = 'active' and m.role = 'admin'
  );
$$;

create function private.shares_group_with(p_user_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
    from public.group_members me
    join public.group_members other on other.group_id = me.group_id
    where me.user_id = auth.uid() and me.status = 'active' and other.user_id = p_user_id
  );
$$;

-- Checks the caller is an active member and the group is writable.
-- Returns the group's currency.
create function private.require_writable_member(p_group_id uuid, p_admin boolean default false)
returns char(3)
language plpgsql set search_path = '' as $$
declare g record;
begin
  select id, base_currency, archived_at into g from public.groups where id = p_group_id;
  if not found or not private.is_active_member(p_group_id) then
    perform private.fail('NOT_GROUP_MEMBER');
  end if;
  if p_admin and not private.is_group_admin(p_group_id) then
    perform private.fail('INSUFFICIENT_PERMISSION');
  end if;
  if g.archived_at is not null then perform private.fail('GROUP_ARCHIVED'); end if;
  return g.base_currency;
end $$;

create function private.is_user_active_in(p_group_id uuid, p_user_id uuid) returns boolean
language sql stable set search_path = '' as $$
  select exists (
    select 1 from public.group_members m
    where m.group_id = p_group_id and m.user_id = p_user_id and m.status = 'active'
  );
$$;

create function private.hash_request(p jsonb) returns text
language sql immutable set search_path = '' as $$
  select encode(sha256(convert_to(p::text, 'UTF8')), 'hex');
$$;

-- Canonical form of a splits payload for request hashing.
create function private.sorted_splits(p jsonb) returns jsonb
language sql immutable set search_path = '' as $$
  select case when jsonb_typeof(p) = 'array'
              then (select coalesce(jsonb_agg(e order by e->>'user_id'), '[]'::jsonb)
                      from jsonb_array_elements(p) e)
              else p end;
$$;

-- Idempotency: claim the key. Returns the stored result for a replay,
-- NULL when the caller should perform the mutation.
create function private.idem_begin(p_uid uuid, p_key uuid, p_op text, p_hash text)
returns jsonb
language plpgsql set search_path = '' as $$
declare r record;
begin
  if p_key is null then perform private.fail('INVALID_INPUT'); end if;
  insert into private.mutation_log (actor_user_id, idempotency_key, operation, request_hash)
  values (p_uid, p_key, p_op, p_hash)
  on conflict do nothing;
  if found then return null; end if;

  select * into r from private.mutation_log
  where actor_user_id = p_uid and idempotency_key = p_key;
  if r.operation <> p_op or r.request_hash <> p_hash then
    perform private.fail('IDEMPOTENCY_CONFLICT');
  end if;
  return r.result;
end $$;

create function private.idem_finish(p_uid uuid, p_key uuid, p_result jsonb) returns jsonb
language plpgsql set search_path = '' as $$
begin
  update private.mutation_log set result = p_result
  where actor_user_id = p_uid and idempotency_key = p_key;
  return p_result;
end $$;

create function private.audit(p_group_id uuid, p_actor uuid, p_type text, p_id uuid,
                              p_action text, p_meta jsonb) returns void
language sql set search_path = '' as $$
  insert into public.audit_events (group_id, actor_user_id, entity_type, entity_id, action, metadata)
  values (p_group_id, p_actor, p_type, p_id, p_action, coalesce(p_meta, '{}'::jsonb));
$$;

-- Validates splits JSON ([{user_id, share_minor}]) against a group and total.
-- Returns the splits normalised and sorted by user_id.
create function private.validate_splits(p_group_id uuid, p_amount bigint, p_splits jsonb)
returns jsonb
language plpgsql set search_path = '' as $$
declare
  s jsonb;
  total numeric := 0;
  out_splits jsonb;
begin
  if p_splits is null or jsonb_typeof(p_splits) <> 'array' or jsonb_array_length(p_splits) = 0 then
    perform private.fail('INVALID_SPLITS');
  end if;
  for s in select * from jsonb_array_elements(p_splits) loop
    if jsonb_typeof(s) <> 'object'
       or jsonb_typeof(s->'user_id') is distinct from 'string'
       or (s->>'user_id') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
       or jsonb_typeof(s->'share_minor') is distinct from 'number'
       or (s->>'share_minor') !~ '^[0-9]{1,15}$' then
      perform private.fail('INVALID_SPLITS');
    end if;
    if not private.is_user_active_in(p_group_id, (s->>'user_id')::uuid) then
      perform private.fail('INVALID_PARTICIPANT');
    end if;
    total := total + (s->>'share_minor')::numeric;
  end loop;
  if (select count(distinct e->>'user_id') from jsonb_array_elements(p_splits) e)
     <> jsonb_array_length(p_splits) then
    perform private.fail('INVALID_SPLITS');
  end if;
  if total <> p_amount then perform private.fail('INVALID_SPLIT_TOTAL'); end if;

  select jsonb_agg(jsonb_build_object('user_id', (e->>'user_id')::uuid,
                                      'share_minor', (e->>'share_minor')::bigint)
                   order by (e->>'user_id')::uuid)
    into out_splits
  from jsonb_array_elements(p_splits) e;
  return out_splits;
end $$;

create function private.expense_json(p_id uuid) returns jsonb
language sql stable set search_path = '' as $$
  select to_jsonb(e) || jsonb_build_object('splits', coalesce((
    select jsonb_agg(jsonb_build_object('user_id', s.user_id, 'share_minor', s.share_minor)
                     order by s.user_id)
    from public.expense_splits s where s.expense_id = e.id), '[]'::jsonb))
  from public.expenses e where e.id = p_id;
$$;

-- Net balance per member per currency:
--   net = paid - owed + settlements_sent - settlements_received
-- Positive: the group owes the member. Negative: the member owes the group.
create function private.balances(p_group_id uuid)
returns table (user_id uuid, currency char(3), paid_minor bigint, owed_minor bigint,
               sent_minor bigint, received_minor bigint, net_minor bigint)
language sql stable set search_path = '' as $$
  with entries as (
    select e.paid_by as user_id, e.currency, e.amount_minor as paid, 0::bigint as owed,
           0::bigint as sent, 0::bigint as received
      from public.expenses e where e.group_id = p_group_id and e.deleted_at is null
    union all
    select s.user_id, e.currency, 0, s.share_minor, 0, 0
      from public.expense_splits s join public.expenses e on e.id = s.expense_id
     where e.group_id = p_group_id and e.deleted_at is null
    union all
    select st.from_user_id, st.currency, 0, 0, st.amount_minor, 0
      from public.settlements st where st.group_id = p_group_id
    union all
    select st.to_user_id, st.currency, 0, 0, 0, st.amount_minor
      from public.settlements st where st.group_id = p_group_id
  )
  select user_id, currency,
         sum(paid)::bigint, sum(owed)::bigint, sum(sent)::bigint, sum(received)::bigint,
         (sum(paid) - sum(owed) + sum(sent) - sum(received))::bigint
    from entries group by user_id, currency;
$$;

create function private.has_open_balance(p_group_id uuid, p_user_id uuid) returns boolean
language sql stable set search_path = '' as $$
  select exists (select 1 from private.balances(p_group_id) b
                 where b.user_id = p_user_id and b.net_minor <> 0);
$$;

-- ---------------------------------------------------------------------------
-- Group RPCs
-- ---------------------------------------------------------------------------
create function public.create_group(p_name text, p_description text, p_base_currency text,
                                    p_idempotency_key uuid)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := private.require_uid();
  prior jsonb;
  g public.groups;
begin
  prior := private.idem_begin(uid, p_idempotency_key, 'create_group',
    private.hash_request(jsonb_build_object('n', p_name, 'd', p_description, 'c', p_base_currency)));
  if prior is not null then return prior; end if;

  if p_name is null or char_length(btrim(p_name)) not between 1 and 100 then
    perform private.fail('INVALID_INPUT');
  end if;
  if not exists (select 1 from public.currencies where code = upper(p_base_currency)) then
    perform private.fail('INVALID_CURRENCY');
  end if;

  insert into public.groups (name, description, created_by, base_currency)
  values (btrim(p_name), nullif(btrim(p_description), ''), uid, upper(p_base_currency))
  returning * into g;
  insert into public.group_members (group_id, user_id, role, status, joined_at)
  values (g.id, uid, 'admin', 'active', now());
  perform private.audit(g.id, uid, 'group', g.id, 'created', jsonb_build_object('name', g.name));

  return private.idem_finish(uid, p_idempotency_key, to_jsonb(g));
end $$;

create function public.update_group(p_group_id uuid, p_name text, p_description text,
                                    p_base_currency text)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := private.require_uid();
  cur char(3);
  g public.groups;
begin
  cur := private.require_writable_member(p_group_id, true);
  if p_name is null or char_length(btrim(p_name)) not between 1 and 100 then
    perform private.fail('INVALID_INPUT');
  end if;
  if not exists (select 1 from public.currencies where code = upper(p_base_currency)) then
    perform private.fail('INVALID_CURRENCY');
  end if;
  -- No conversion exists, so currency is locked once money has been recorded.
  if upper(p_base_currency) <> cur and (
       exists (select 1 from public.expenses where group_id = p_group_id)
       or exists (select 1 from public.settlements where group_id = p_group_id)) then
    perform private.fail('CURRENCY_LOCKED');
  end if;

  update public.groups
     set name = btrim(p_name), description = nullif(btrim(p_description), ''),
         base_currency = upper(p_base_currency)
   where id = p_group_id
  returning * into g;
  perform private.audit(g.id, uid, 'group', g.id, 'updated', jsonb_build_object('name', g.name));
  return to_jsonb(g);
end $$;

create function public.archive_group(p_group_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := private.require_uid();
  g public.groups;
begin
  perform private.require_writable_member(p_group_id, true);
  update public.groups set archived_at = now() where id = p_group_id returning * into g;
  update public.group_invites set revoked_at = now()
   where group_id = p_group_id and revoked_at is null;
  perform private.audit(g.id, uid, 'group', g.id, 'archived', '{}'::jsonb);
  return to_jsonb(g);
end $$;

create function public.create_group_invite(p_group_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := private.require_uid();
  inv public.group_invites;
begin
  perform private.require_writable_member(p_group_id, true);
  insert into public.group_invites (group_id, token, created_by, expires_at)
  values (p_group_id,
          replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
          uid, now() + interval '7 days')
  returning * into inv;
  perform private.audit(p_group_id, uid, 'invite', inv.id, 'created', '{}'::jsonb);
  return jsonb_build_object('id', inv.id, 'token', inv.token, 'expires_at', inv.expires_at);
end $$;

create function public.revoke_group_invite(p_invite_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := private.require_uid();
  gid uuid;
begin
  select group_id into gid from public.group_invites where id = p_invite_id;
  if gid is null then perform private.fail('NOT_FOUND'); end if;
  perform private.require_writable_member(gid, true);
  update public.group_invites set revoked_at = coalesce(revoked_at, now()) where id = p_invite_id;
  perform private.audit(gid, uid, 'invite', p_invite_id, 'revoked', '{}'::jsonb);
end $$;

-- Lets a signed-in user see which group an invite is for before joining.
create function public.preview_invite(p_token text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  r record;
begin
  perform private.require_uid();
  select g.id, g.name, g.base_currency,
         (select count(*) from public.group_members m
           where m.group_id = g.id and m.status = 'active') as member_count
    into r
    from public.group_invites i join public.groups g on g.id = i.group_id
   where i.token = p_token and i.revoked_at is null and i.expires_at > now()
     and g.archived_at is null;
  if not found then perform private.fail('INVITE_INVALID'); end if;
  return jsonb_build_object('group_id', r.id, 'name', r.name,
                            'base_currency', r.base_currency, 'member_count', r.member_count);
end $$;

create function public.join_group(p_token text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := private.require_uid();
  gid uuid;
  m public.group_members;
begin
  select i.group_id into gid
    from public.group_invites i join public.groups g on g.id = i.group_id
   where i.token = p_token and i.revoked_at is null and i.expires_at > now()
     and g.archived_at is null;
  if gid is null then perform private.fail('INVITE_INVALID'); end if;

  insert into public.group_members (group_id, user_id, role, status, joined_at)
  values (gid, uid, 'member', 'active', now())
  on conflict (group_id, user_id) do update
    set status = 'active',
        joined_at = case when public.group_members.status = 'active'
                         then public.group_members.joined_at else now() end
  returning * into m;
  perform private.audit(gid, uid, 'member', uid, 'joined', '{}'::jsonb);
  return jsonb_build_object('group_id', gid);
end $$;

create function private.ensure_not_last_admin(p_group_id uuid, p_user_id uuid) returns void
language plpgsql set search_path = '' as $$
begin
  if exists (select 1 from public.group_members
              where group_id = p_group_id and user_id = p_user_id
                and role = 'admin' and status = 'active')
     and not exists (select 1 from public.group_members
                      where group_id = p_group_id and user_id <> p_user_id
                        and role = 'admin' and status = 'active')
     and exists (select 1 from public.group_members
                  where group_id = p_group_id and user_id <> p_user_id and status = 'active') then
    perform private.fail('LAST_ADMIN');
  end if;
end $$;

create function public.leave_group(p_group_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare uid uuid := private.require_uid();
begin
  if not private.is_active_member(p_group_id) then perform private.fail('NOT_GROUP_MEMBER'); end if;
  -- Serialise membership changes for this group.
  perform 1 from public.groups where id = p_group_id for update;
  perform private.ensure_not_last_admin(p_group_id, uid);
  if private.has_open_balance(p_group_id, uid) then perform private.fail('BALANCE_NOT_SETTLED'); end if;
  update public.group_members set status = 'left'
   where group_id = p_group_id and user_id = uid;
  perform private.audit(p_group_id, uid, 'member', uid, 'left', '{}'::jsonb);
end $$;

create function public.remove_member(p_group_id uuid, p_user_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare uid uuid := private.require_uid();
begin
  perform private.require_writable_member(p_group_id, true);
  if p_user_id = uid then perform private.fail('INVALID_INPUT'); end if;
  perform 1 from public.groups where id = p_group_id for update;
  if not private.is_user_active_in(p_group_id, p_user_id) then perform private.fail('NOT_FOUND'); end if;
  perform private.ensure_not_last_admin(p_group_id, p_user_id);
  if private.has_open_balance(p_group_id, p_user_id) then perform private.fail('BALANCE_NOT_SETTLED'); end if;
  update public.group_members set status = 'left'
   where group_id = p_group_id and user_id = p_user_id;
  perform private.audit(p_group_id, uid, 'member', p_user_id, 'removed', '{}'::jsonb);
end $$;

create function public.set_member_role(p_group_id uuid, p_user_id uuid, p_role text) returns void
language plpgsql security definer set search_path = '' as $$
declare uid uuid := private.require_uid();
begin
  perform private.require_writable_member(p_group_id, true);
  if p_role not in ('admin','member') then perform private.fail('INVALID_INPUT'); end if;
  perform 1 from public.groups where id = p_group_id for update;
  if not private.is_user_active_in(p_group_id, p_user_id) then perform private.fail('NOT_FOUND'); end if;
  if p_role = 'member' and not exists (
       select 1 from public.group_members
        where group_id = p_group_id and user_id <> p_user_id
          and role = 'admin' and status = 'active') then
    perform private.fail('LAST_ADMIN');
  end if;
  update public.group_members set role = p_role
   where group_id = p_group_id and user_id = p_user_id;
  perform private.audit(p_group_id, uid, 'member', p_user_id, 'role_changed',
                        jsonb_build_object('role', p_role));
end $$;

-- ---------------------------------------------------------------------------
-- Expense RPCs (any active member may create, edit or void)
-- ---------------------------------------------------------------------------
create function public.create_expense(p_group_id uuid, p_title text, p_notes text,
                                      p_amount_minor bigint, p_currency text, p_paid_by uuid,
                                      p_expense_date date, p_splits jsonb, p_idempotency_key uuid)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := private.require_uid();
  prior jsonb;
  cur char(3);
  splits jsonb;
  eid uuid;
begin
  prior := private.idem_begin(uid, p_idempotency_key, 'create_expense',
    private.hash_request(jsonb_build_object(
      'g', p_group_id, 't', p_title, 'n', p_notes, 'a', p_amount_minor, 'c', p_currency,
      'p', p_paid_by, 'd', p_expense_date,
      's', private.sorted_splits(p_splits))));
  if prior is not null then return prior; end if;

  cur := private.require_writable_member(p_group_id);
  if p_title is null or char_length(btrim(p_title)) not between 1 and 120
     or p_amount_minor is null or p_amount_minor <= 0 or p_amount_minor > 999999999999999
     or p_expense_date is null then
    perform private.fail('INVALID_INPUT');
  end if;
  if upper(p_currency) is distinct from cur then perform private.fail('CURRENCY_MISMATCH'); end if;
  if not private.is_user_active_in(p_group_id, p_paid_by) then perform private.fail('INVALID_PAYER'); end if;
  splits := private.validate_splits(p_group_id, p_amount_minor, p_splits);

  insert into public.expenses (group_id, created_by, paid_by, title, notes, amount_minor,
                               currency, expense_date, idempotency_key)
  values (p_group_id, uid, p_paid_by, btrim(p_title), nullif(btrim(p_notes), ''), p_amount_minor,
          cur, p_expense_date, p_idempotency_key)
  returning id into eid;
  insert into public.expense_splits (expense_id, user_id, share_minor)
  select eid, (e->>'user_id')::uuid, (e->>'share_minor')::bigint from jsonb_array_elements(splits) e;

  perform private.audit(p_group_id, uid, 'expense', eid, 'created',
    jsonb_build_object('title', btrim(p_title), 'amount_minor', p_amount_minor, 'currency', cur));
  return private.idem_finish(uid, p_idempotency_key, private.expense_json(eid));
end $$;

create function public.update_expense(p_expense_id uuid, p_expected_version integer, p_title text,
                                      p_notes text, p_amount_minor bigint, p_paid_by uuid,
                                      p_expense_date date, p_splits jsonb, p_idempotency_key uuid)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := private.require_uid();
  prior jsonb;
  e public.expenses;
  before_json jsonb;
  splits jsonb;
begin
  prior := private.idem_begin(uid, p_idempotency_key, 'update_expense',
    private.hash_request(jsonb_build_object(
      'e', p_expense_id, 'v', p_expected_version, 't', p_title, 'n', p_notes,
      'a', p_amount_minor, 'p', p_paid_by, 'd', p_expense_date,
      's', private.sorted_splits(p_splits))));
  if prior is not null then return prior; end if;

  select * into e from public.expenses where id = p_expense_id for update;
  if not found then perform private.fail('NOT_GROUP_MEMBER'); end if;
  perform private.require_writable_member(e.group_id);
  if e.deleted_at is not null then perform private.fail('EXPENSE_VOIDED'); end if;
  if e.version <> p_expected_version then perform private.fail('STALE_VERSION'); end if;
  if p_title is null or char_length(btrim(p_title)) not between 1 and 120
     or p_amount_minor is null or p_amount_minor <= 0 or p_amount_minor > 999999999999999
     or p_expense_date is null then
    perform private.fail('INVALID_INPUT');
  end if;
  if not private.is_user_active_in(e.group_id, p_paid_by) then perform private.fail('INVALID_PAYER'); end if;
  splits := private.validate_splits(e.group_id, p_amount_minor, p_splits);

  before_json := private.expense_json(e.id);
  update public.expenses
     set title = btrim(p_title), notes = nullif(btrim(p_notes), ''), amount_minor = p_amount_minor,
         paid_by = p_paid_by, expense_date = p_expense_date, version = version + 1,
         updated_at = now(), updated_by = uid
   where id = e.id;
  delete from public.expense_splits where expense_id = e.id;
  insert into public.expense_splits (expense_id, user_id, share_minor)
  select e.id, (x->>'user_id')::uuid, (x->>'share_minor')::bigint from jsonb_array_elements(splits) x;

  perform private.audit(e.group_id, uid, 'expense', e.id, 'updated',
    jsonb_build_object('title', btrim(p_title), 'before', before_json));
  return private.idem_finish(uid, p_idempotency_key, private.expense_json(e.id));
end $$;

create function public.void_expense(p_expense_id uuid, p_reason text, p_idempotency_key uuid)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := private.require_uid();
  prior jsonb;
  e public.expenses;
begin
  prior := private.idem_begin(uid, p_idempotency_key, 'void_expense',
    private.hash_request(jsonb_build_object('e', p_expense_id, 'r', p_reason)));
  if prior is not null then return prior; end if;

  select * into e from public.expenses where id = p_expense_id for update;
  if not found then perform private.fail('NOT_GROUP_MEMBER'); end if;
  perform private.require_writable_member(e.group_id);
  if e.deleted_at is not null then perform private.fail('EXPENSE_VOIDED'); end if;

  update public.expenses
     set deleted_at = now(), deleted_by = uid, delete_reason = nullif(btrim(p_reason), ''),
         version = version + 1, updated_at = now(), updated_by = uid
   where id = e.id;
  perform private.audit(e.group_id, uid, 'expense', e.id, 'voided',
    jsonb_build_object('title', e.title, 'amount_minor', e.amount_minor, 'currency', e.currency,
                       'reason', nullif(btrim(p_reason), '')));
  return private.idem_finish(uid, p_idempotency_key, private.expense_json(e.id));
end $$;

-- ---------------------------------------------------------------------------
-- Settlement RPCs (user-reported; no money moves through the app)
-- ---------------------------------------------------------------------------
create function public.record_settlement(p_group_id uuid, p_from_user_id uuid, p_to_user_id uuid,
                                         p_amount_minor bigint, p_currency text,
                                         p_settled_at timestamptz, p_idempotency_key uuid)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := private.require_uid();
  prior jsonb;
  cur char(3);
  st public.settlements;
begin
  prior := private.idem_begin(uid, p_idempotency_key, 'record_settlement',
    private.hash_request(jsonb_build_object('g', p_group_id, 'f', p_from_user_id,
      't', p_to_user_id, 'a', p_amount_minor, 'c', p_currency, 'd', p_settled_at)));
  if prior is not null then return prior; end if;

  cur := private.require_writable_member(p_group_id);
  if p_amount_minor is null or p_amount_minor <= 0 or p_amount_minor > 999999999999999 then
    perform private.fail('INVALID_INPUT');
  end if;
  if p_from_user_id = p_to_user_id then perform private.fail('SAME_USER'); end if;
  if upper(p_currency) is distinct from cur then perform private.fail('CURRENCY_MISMATCH'); end if;
  if not private.is_user_active_in(p_group_id, p_from_user_id)
     or not private.is_user_active_in(p_group_id, p_to_user_id) then
    perform private.fail('INVALID_PARTICIPANT');
  end if;

  insert into public.settlements (group_id, from_user_id, to_user_id, amount_minor, currency,
                                  settled_at, created_by, idempotency_key)
  values (p_group_id, p_from_user_id, p_to_user_id, p_amount_minor, cur,
          coalesce(p_settled_at, now()), uid, p_idempotency_key)
  returning * into st;
  perform private.audit(p_group_id, uid, 'settlement', st.id, 'recorded',
    jsonb_build_object('from', st.from_user_id, 'to', st.to_user_id,
                       'amount_minor', st.amount_minor, 'currency', st.currency));
  return private.idem_finish(uid, p_idempotency_key, to_jsonb(st));
end $$;

create function public.reverse_settlement(p_settlement_id uuid, p_reason text, p_idempotency_key uuid)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := private.require_uid();
  prior jsonb;
  orig public.settlements;
  st public.settlements;
begin
  prior := private.idem_begin(uid, p_idempotency_key, 'reverse_settlement',
    private.hash_request(jsonb_build_object('s', p_settlement_id, 'r', p_reason)));
  if prior is not null then return prior; end if;

  select * into orig from public.settlements where id = p_settlement_id for update;
  if not found then perform private.fail('NOT_GROUP_MEMBER'); end if;
  perform private.require_writable_member(orig.group_id);
  if orig.reverses_settlement_id is not null then perform private.fail('CANNOT_REVERSE_REVERSAL'); end if;
  if exists (select 1 from public.settlements where reverses_settlement_id = orig.id) then
    perform private.fail('ALREADY_REVERSED');
  end if;

  insert into public.settlements (group_id, from_user_id, to_user_id, amount_minor, currency,
                                  settled_at, created_by, idempotency_key,
                                  reverses_settlement_id, reason)
  values (orig.group_id, orig.to_user_id, orig.from_user_id, orig.amount_minor, orig.currency,
          now(), uid, p_idempotency_key, orig.id, nullif(btrim(p_reason), ''))
  returning * into st;
  perform private.audit(orig.group_id, uid, 'settlement', orig.id, 'reversed',
    jsonb_build_object('amount_minor', orig.amount_minor, 'currency', orig.currency,
                       'reason', nullif(btrim(p_reason), '')));
  return private.idem_finish(uid, p_idempotency_key, to_jsonb(st));
end $$;

create function public.get_group_balances(p_group_id uuid)
returns table (user_id uuid, currency char(3), paid_minor bigint, owed_minor bigint,
               sent_minor bigint, received_minor bigint, net_minor bigint)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_uid();
  if not private.is_active_member(p_group_id) then perform private.fail('NOT_GROUP_MEMBER'); end if;
  return query select * from private.balances(p_group_id);
end $$;

-- The caller's own net balance in every group they are active in (groups list).
create function public.get_my_group_balances()
returns table (group_id uuid, currency char(3), net_minor bigint)
language plpgsql stable security definer set search_path = '' as $$
declare uid uuid := private.require_uid();
begin
  return query
  select m.group_id, b.currency, b.net_minor
    from public.group_members m
    cross join lateral private.balances(m.group_id) b
   where m.user_id = uid and m.status = 'active' and b.user_id = uid;
end $$;

-- ---------------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------------
alter table public.currencies enable row level security;
alter table public.profiles enable row level security;
alter table public.groups enable row level security;
alter table public.group_members enable row level security;
alter table public.group_invites enable row level security;
alter table public.expenses enable row level security;
alter table public.expense_splits enable row level security;
alter table public.settlements enable row level security;
alter table public.audit_events enable row level security;
alter table private.mutation_log enable row level security;

create policy currencies_read on public.currencies for select to authenticated using (true);

create policy profiles_read on public.profiles for select to authenticated
  using (id = auth.uid() or private.shares_group_with(id));
create policy profiles_update_own on public.profiles for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());

create policy groups_read on public.groups for select to authenticated
  using (private.is_active_member(id));
create policy group_members_read on public.group_members for select to authenticated
  using (private.is_active_member(group_id));
create policy group_invites_read on public.group_invites for select to authenticated
  using (private.is_group_admin(group_id));
create policy expenses_read on public.expenses for select to authenticated
  using (private.is_active_member(group_id));
create policy expense_splits_read on public.expense_splits for select to authenticated
  using (exists (select 1 from public.expenses e
                  where e.id = expense_id and private.is_active_member(e.group_id)));
create policy settlements_read on public.settlements for select to authenticated
  using (private.is_active_member(group_id));
create policy audit_events_read on public.audit_events for select to authenticated
  using (private.is_active_member(group_id));

-- Table privileges: reads only, plus own-profile edits on safe columns.
revoke all on all tables in schema public from anon, authenticated;
revoke all on all tables in schema private from anon, authenticated, public;
grant select on all tables in schema public to authenticated;
grant update (display_name, default_currency, avatar_path) on public.profiles to authenticated;

-- Function privileges: only the intended RPCs are callable, and only when signed in.
revoke execute on all functions in schema public from public, anon, authenticated;
revoke execute on all functions in schema private from public, anon, authenticated;
grant execute on function private.is_active_member(uuid) to authenticated;
grant execute on function private.is_group_admin(uuid) to authenticated;
grant execute on function private.shares_group_with(uuid) to authenticated;
grant execute on function
  public.create_group(text, text, text, uuid),
  public.update_group(uuid, text, text, text),
  public.archive_group(uuid),
  public.create_group_invite(uuid),
  public.revoke_group_invite(uuid),
  public.preview_invite(text),
  public.join_group(text),
  public.leave_group(uuid),
  public.remove_member(uuid, uuid),
  public.set_member_role(uuid, uuid, text),
  public.create_expense(uuid, text, text, bigint, text, uuid, date, jsonb, uuid),
  public.update_expense(uuid, integer, text, text, bigint, uuid, date, jsonb, uuid),
  public.void_expense(uuid, text, uuid),
  public.record_settlement(uuid, uuid, uuid, bigint, text, timestamptz, uuid),
  public.reverse_settlement(uuid, text, uuid),
  public.get_group_balances(uuid),
  public.get_my_group_balances()
to authenticated;

-- Realtime change hints (RLS still applies). Only present on Supabase.
do $$
begin
  if exists (select 1 from pg_publication
             where pubname = 'supabase_realtime' and not puballtables) then
    alter publication supabase_realtime
      add table public.expenses, public.settlements, public.group_members, public.groups;
  end if;
end $$;
