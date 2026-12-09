-- ESplit Premium: subscriptions, entitlements, Group Premium, trial, limits,
-- webhook log and privacy-safe analytics.
--
-- Model
--   * Purchases happen in the app stores through RevenueCat. The app never tells
--     the server it bought something: the Edge Functions ask RevenueCat for the
--     subscriber's current state and apply it with premium_apply_subscriber()
--     (service role only). Clients can read their own rows and nothing else.
--   * Individual Premium belongs to one account. Group Premium is bought by one
--     group admin and assigned to one group; every active member then gets the
--     group features, so nobody pays twice for the same group. It stays tied to
--     the buyer: it stops if the buyer leaves the group, and the buyer can move it.
--   * Trial: optional. With trial_days > 0 every account gets Premium for that
--     many days, counted from launch or sign-up, whichever is later. No card, no
--     store. Off by default (trial_days = 0).
--   * Expiry only narrows what is visible. Nothing is ever deleted: old expenses
--     are hidden from free users' reads but still count in every balance and total.

-- ---------------------------------------------------------------------------
-- Configuration (edit with SQL; the app reads it through get_my_entitlements)
-- ---------------------------------------------------------------------------
create table public.premium_config (
  id boolean primary key default true check (id),
  launched_at timestamptz not null default now(),
  trial_days integer not null default 0 check (trial_days between 0 and 365),
  -- Free users see expenses from the start of the month (n - 1) months ago.
  free_history_months integer not null default 3 check (free_history_months between 1 and 120),
  free_receipts_per_month integer not null default 10 check (free_receipts_per_month >= 0),
  premium_receipts_per_month integer not null default 300 check (premium_receipts_per_month >= 0),
  -- How long the app may trust its cached entitlements while offline.
  offline_cache_hours integer not null default 72 check (offline_cache_hours between 1 and 720),
  -- Store sandbox purchases (license testers) grant access only when true.
  allow_sandbox boolean not null default false,
  updated_at timestamptz not null default now()
);
insert into public.premium_config default values;

-- Store products. Prices live in Play Console / App Store Connect (localized by
-- the stores); reference_usd_cents is only for internal MRR estimates.
create table public.premium_products (
  product_id text primary key check (char_length(product_id) between 1 and 200),
  entitlement text not null check (entitlement in ('individual','group')),
  billing_period text not null check (billing_period in ('monthly','yearly')),
  reference_usd_cents integer null check (reference_usd_cents is null or reference_usd_cents >= 0),
  active boolean not null default true
);
insert into public.premium_products (product_id, entitlement, billing_period, reference_usd_cents) values
  -- Google Play: "<subscription id>:<base plan id>" as RevenueCat reports it.
  ('esplit_individual:monthly', 'individual', 'monthly', 299),
  ('esplit_individual:yearly',  'individual', 'yearly', 1999),
  ('esplit_group:monthly',      'group',      'monthly', 499),
  -- App Store product ids.
  ('esplit_individual_monthly', 'individual', 'monthly', 299),
  ('esplit_individual_yearly',  'individual', 'yearly', 1999),
  ('esplit_group_monthly',      'group',      'monthly', 499);

-- ---------------------------------------------------------------------------
-- Subscriptions and Group Premium
-- ---------------------------------------------------------------------------
create table public.subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id),
  product_id text not null references public.premium_products(product_id),
  entitlement text not null check (entitlement in ('individual','group')),
  billing_period text null check (billing_period in ('monthly','yearly')),
  store text not null check (store in ('play_store','app_store','stripe','amazon','promotional','unknown')),
  status text not null check (status in ('active','cancelled','grace_period','billing_issue','paused','expired','refunded')),
  is_sandbox boolean not null default false,
  period_type text null check (period_type is null or period_type in ('normal','trial','intro','prepaid')),
  purchased_at timestamptz null,
  expires_at timestamptz null,              -- null: does not expire
  grace_expires_at timestamptz null,
  will_renew boolean not null default false,
  synced_at timestamptz not null,           -- when RevenueCat reported this state
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, product_id)
);
create index subscriptions_entitlement_idx on public.subscriptions(entitlement, expires_at);

create table public.group_premium (
  group_id uuid primary key references public.groups(id),
  subscription_id uuid not null unique references public.subscriptions(id) on delete cascade,
  assigned_by uuid not null references public.profiles(id),
  assigned_at timestamptz not null default now()
);

-- Every RevenueCat webhook delivery, keyed by its event id: duplicates are no-ops.
create table public.premium_webhook_events (
  event_id text primary key check (char_length(event_id) between 1 and 200),
  type text not null,
  app_user_id text null,
  received_at timestamptz not null default now(),
  processed_at timestamptz null,
  error text null
);

-- What changed and why, for support. Not readable by clients.
create table private.premium_audit (
  id bigint generated always as identity primary key,
  user_id uuid null,
  group_id uuid null,
  action text not null,
  detail jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index premium_audit_user_idx on private.premium_audit(user_id, created_at);

-- Product analytics. Names are allow-listed and properties are small scalars:
-- no amounts, titles, names or other expense details.
create table public.analytics_events (
  id bigint generated always as identity primary key,
  user_id uuid null references public.profiles(id),
  name text not null check (name in (
    'paywall_viewed', 'premium_feature_locked', 'upgrade_clicked',
    'subscription_purchase_started', 'subscription_purchase_completed',
    'subscription_purchase_failed', 'subscription_purchase_cancelled',
    'subscription_restored', 'subscription_cancelled', 'subscription_expired',
    'group_premium_viewed', 'group_premium_assigned', 'premium_feature_used',
    'export_created', 'group_invite_shared', 'group_joined')),
  props jsonb not null default '{}'::jsonb,
  platform text null check (platform is null or platform in ('ios','android')),
  app_version text null check (app_version is null or char_length(app_version) <= 20),
  created_at timestamptz not null default now()
);
create index analytics_events_name_idx on public.analytics_events(name, created_at);
create index analytics_events_user_idx on public.analytics_events(user_id, created_at);

-- Deleting an account (delete_my_account tombstones the profile) removes its
-- analytics events. Subscription rows stay: they are the billing record.
create function private.premium_forget_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.analytics_events where user_id = new.id;
  return new;
end $$;
revoke execute on function private.premium_forget_user() from public, anon, authenticated;
create trigger profiles_forget_analytics after update of deleted_at on public.profiles
  for each row when (old.deleted_at is null and new.deleted_at is not null)
  execute function private.premium_forget_user();

create trigger subscriptions_touch before update on public.subscriptions
  for each row execute function private.touch_updated_at();

-- ---------------------------------------------------------------------------
-- Entitlement checks (single source of truth; used by RLS, RPCs and functions)
-- ---------------------------------------------------------------------------
create function private.premium_cfg() returns public.premium_config
language sql stable security definer set search_path = '' as $$
  select c from public.premium_config c where c.id;
$$;

-- Whether a subscription row grants access right now.
create function private.sub_grants(s public.subscriptions) returns boolean
language sql stable security definer set search_path = '' as $$
  select s.status not in ('refunded', 'paused')
     and (not s.is_sandbox or (private.premium_cfg()).allow_sandbox)
     and coalesce(greatest(s.expires_at, s.grace_expires_at), 'infinity'::timestamptz) > now();
$$;

create function private.trial_ends_at(p_user_id uuid) returns timestamptz
language sql stable security definer set search_path = '' as $$
  select greatest(p.created_at, c.launched_at) + make_interval(days => c.trial_days)
  from public.profiles p, public.premium_config c
  where p.id = p_user_id and c.id;
$$;

-- 'subscription', 'trial' or null.
create function private.individual_source(p_user_id uuid) returns text
language sql stable security definer set search_path = '' as $$
  select case
    when exists (select 1 from public.subscriptions s
                  where s.user_id = p_user_id and s.entitlement = 'individual' and private.sub_grants(s))
      then 'subscription'
    when private.trial_ends_at(p_user_id) > now() then 'trial'
  end;
$$;

create function private.has_individual_premium(p_user_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.individual_source(p_user_id) is not null;
$$;

-- Group Premium is active while its subscription grants access and the buyer is
-- still an active member of the group.
create function private.group_premium_active(p_group_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.group_premium gp
    join public.subscriptions s on s.id = gp.subscription_id
    where gp.group_id = p_group_id and private.sub_grants(s)
      and private.is_user_active_in(p_group_id, s.user_id));
$$;

-- Premium for the signed-in user inside a group: their own Premium (or trial),
-- or the group's.
create function private.has_premium_in(p_group_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.has_individual_premium(auth.uid()) or private.group_premium_active(p_group_id);
$$;

-- Oldest expense date the signed-in user may read in a group; null = everything.
create function private.history_floor(p_group_id uuid) returns date
language sql stable security definer set search_path = '' as $$
  select case when private.has_premium_in(p_group_id) then null
              else (date_trunc('month', current_date)
                    - make_interval(months => (private.premium_cfg()).free_history_months - 1))::date
         end;
$$;

-- Receipt photos this user uploaded this calendar month (0 without Supabase storage).
create function private.receipts_this_month(p_user_id uuid) returns integer
language plpgsql stable security definer set search_path = '' as $$
declare n integer := 0;
begin
  if to_regclass('storage.objects') is not null then
    execute 'select count(*)::integer from storage.objects
              where bucket_id = ''receipts'' and owner_id = $1 and created_at >= date_trunc(''month'', now())'
      into n using p_user_id::text;
  end if;
  return n;
end $$;

create function private.receipt_limit(p_group_id uuid) returns integer
language sql stable security definer set search_path = '' as $$
  select case when private.has_premium_in(p_group_id) then c.premium_receipts_per_month
              else c.free_receipts_per_month end
  from public.premium_config c where c.id;
$$;

create function private.can_upload_receipt(p_group_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.is_active_member(p_group_id)
     and private.receipts_this_month(auth.uid()) < private.receipt_limit(p_group_id);
$$;

-- ---------------------------------------------------------------------------
-- Free users read recent history only. Balances, totals and every server
-- calculation still use all expenses (SECURITY DEFINER), so nothing is lost.
-- ---------------------------------------------------------------------------
drop policy expenses_read on public.expenses;
create policy expenses_read on public.expenses for select to authenticated
  using (private.is_active_member(group_id)
         and expense_date >= coalesce(private.history_floor(group_id), '-infinity'::date));

-- Total spent per currency over every live expense, whatever the reader's plan.
create function public.get_group_spent(p_group_id uuid)
returns table (currency char(3), spent_minor bigint)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_uid();
  if not private.is_active_member(p_group_id) then perform private.fail('NOT_GROUP_MEMBER'); end if;
  return query
    select e.currency, sum(e.amount_minor)::bigint
    from public.expenses e
    where e.group_id = p_group_id and e.deleted_at is null
    group by e.currency;
end $$;

-- ---------------------------------------------------------------------------
-- Client RPCs
-- ---------------------------------------------------------------------------
create function private.sub_json(s public.subscriptions) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'product_id', s.product_id, 'entitlement', s.entitlement, 'billing_period', s.billing_period,
    'store', s.store, 'status', s.status, 'expires_at', s.expires_at,
    'grace_expires_at', s.grace_expires_at, 'will_renew', s.will_renew,
    'active', private.sub_grants(s),
    'assigned_group_id', (select gp.group_id from public.group_premium gp where gp.subscription_id = s.id));
$$;

-- Everything the app needs to decide what to show. The app caches it for
-- offline use, but every paid capability is enforced again on the server.
create function public.get_my_entitlements() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  uid uuid := private.require_uid();
  cfg public.premium_config := private.premium_cfg();
begin
  return jsonb_build_object(
    'server_time', now(),
    'cache_hours', cfg.offline_cache_hours,
    'trial_ends_at', private.trial_ends_at(uid),
    'individual_source', private.individual_source(uid),
    'subscriptions', coalesce((
      select jsonb_agg(private.sub_json(s) order by s.entitlement, s.expires_at desc nulls first)
      from public.subscriptions s where s.user_id = uid), '[]'::jsonb),
    'premium_groups', coalesce((
      select jsonb_agg(m.group_id)
      from public.group_members m
      where m.user_id = uid and m.status = 'active' and private.group_premium_active(m.group_id)), '[]'::jsonb),
    'limits', jsonb_build_object(
      'free_history_months', cfg.free_history_months,
      'free_receipts_per_month', cfg.free_receipts_per_month,
      'premium_receipts_per_month', cfg.premium_receipts_per_month),
    'receipts_this_month', private.receipts_this_month(uid));
end $$;

-- Group Premium status for one group (any active member may ask).
create function public.get_group_premium(p_group_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare r record;
begin
  perform private.require_uid();
  if not private.is_active_member(p_group_id) then perform private.fail('NOT_GROUP_MEMBER'); end if;
  select gp.assigned_by, gp.assigned_at, s.user_id, s.expires_at, s.will_renew, s.status
    into r
  from public.group_premium gp join public.subscriptions s on s.id = gp.subscription_id
  where gp.group_id = p_group_id;
  return jsonb_build_object(
    'active', private.group_premium_active(p_group_id),
    'purchased_by', r.user_id,
    'purchased_by_me', coalesce(r.user_id = auth.uid(), false),
    'expires_at', r.expires_at,
    'will_renew', coalesce(r.will_renew, false),
    'status', r.status);
end $$;

-- Puts the caller's Group Premium subscription on a group they administer.
-- Moving it from another group is allowed; taking over a group that already has
-- someone else's active Group Premium is not (nobody pays twice).
create function public.assign_group_premium(p_group_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := private.require_uid();
  sub public.subscriptions;
  prev uuid;
begin
  perform private.require_writable_member(p_group_id, true);
  select s.* into sub from public.subscriptions s
   where s.user_id = uid and s.entitlement = 'group' and private.sub_grants(s)
   order by s.expires_at desc nulls first limit 1;
  if not found then perform private.fail('PREMIUM_REQUIRED'); end if;

  if exists (select 1 from public.group_premium gp join public.subscriptions s on s.id = gp.subscription_id
              where gp.group_id = p_group_id and s.id <> sub.id
                and private.sub_grants(s) and private.is_user_active_in(p_group_id, s.user_id)) then
    perform private.fail('GROUP_ALREADY_PREMIUM');
  end if;

  select group_id into prev from public.group_premium where subscription_id = sub.id;
  delete from public.group_premium where subscription_id = sub.id or group_id = p_group_id;
  insert into public.group_premium (group_id, subscription_id, assigned_by) values (p_group_id, sub.id, uid);
  insert into private.premium_audit (user_id, group_id, action, detail)
  values (uid, p_group_id, 'group_premium_assigned', jsonb_build_object('from_group', prev, 'subscription', sub.id));
  return public.get_group_premium(p_group_id);
end $$;

-- The buyer takes Group Premium off a group (it can then go on another one).
create function public.unassign_group_premium(p_group_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare uid uuid := private.require_uid();
begin
  delete from public.group_premium gp
   using public.subscriptions s
   where gp.group_id = p_group_id and s.id = gp.subscription_id and s.user_id = uid;
  if not found then perform private.fail('NOT_FOUND'); end if;
  insert into private.premium_audit (user_id, group_id, action) values (uid, p_group_id, 'group_premium_unassigned');
end $$;

-- Allow-listed, small, scalar-only analytics properties; rate limited per user.
create function public.track_event(p_name text, p_props jsonb default '{}'::jsonb,
                                   p_platform text default null, p_app_version text default null)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := private.require_uid();
  k text;
  v jsonb;
begin
  p_props := coalesce(p_props, '{}'::jsonb);
  if jsonb_typeof(p_props) <> 'object' or (select count(*) from jsonb_object_keys(p_props)) > 12
     or octet_length(p_props::text) > 1000 then
    perform private.fail('INVALID_INPUT');
  end if;
  for k, v in select * from jsonb_each(p_props) loop
    if k !~ '^[a-z_]{1,40}$' or jsonb_typeof(v) not in ('string','number','boolean')
       or (jsonb_typeof(v) = 'string' and char_length(v #>> '{}') > 80) then
      perform private.fail('INVALID_INPUT');
    end if;
  end loop;
  if (select count(*) from public.analytics_events
       where user_id = uid and created_at > now() - interval '1 hour') >= 300 then
    perform private.fail('RATE_LIMITED');
  end if;
  insert into public.analytics_events (user_id, name, props, platform, app_version)
  values (uid, p_name, p_props, p_platform, p_app_version);
exception when check_violation then
  perform private.fail('INVALID_INPUT');
end $$;

-- Report data for CSV/PDF exports, checked against the caller's plan here so the
-- Edge Function can't be used to get around it.
--   p_group_id set:  one group's expenses, settlements and balances
--                    (Group Premium, or the caller's own Premium/trial).
--   p_group_id null: the caller's share of every expense across their groups
--                    (Individual Premium or trial).
create function public.get_export_data(p_group_id uuid default null, p_from date default null, p_to date default null)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  uid uuid := private.require_uid();
  v_from date := coalesce(p_from, '-infinity'::date);
  v_to date := coalesce(p_to, 'infinity'::date);
begin
  if v_from > v_to then perform private.fail('INVALID_INPUT'); end if;
  if p_group_id is not null then
    if not private.is_active_member(p_group_id) then perform private.fail('NOT_GROUP_MEMBER'); end if;
    if not private.has_premium_in(p_group_id) then perform private.fail('PREMIUM_REQUIRED'); end if;
    return jsonb_build_object(
      'kind', 'group',
      'group', (select jsonb_build_object('name', g.name, 'currency', g.base_currency, 'exponent', c.exponent)
                  from public.groups g join public.currencies c on c.code = g.base_currency where g.id = p_group_id),
      'members', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', p.display_name) order by p.display_name), '[]'::jsonb)
                    from public.group_members m join public.profiles p on p.id = m.user_id
                   where m.group_id = p_group_id),
      'expenses', (select coalesce(jsonb_agg(jsonb_build_object(
                      'date', e.expense_date, 'title', e.title, 'category', e.category, 'notes', e.notes,
                      'amount_minor', e.amount_minor, 'currency', e.currency, 'exponent', c.exponent, 'paid_by', e.paid_by,
                      'splits', (select jsonb_object_agg(s.user_id, s.share_minor) from public.expense_splits s where s.expense_id = e.id))
                    order by e.expense_date, e.created_at), '[]'::jsonb)
                    from public.expenses e join public.currencies c on c.code = e.currency
                   where e.group_id = p_group_id and e.deleted_at is null
                     and e.expense_date between v_from and v_to),
      'settlements', (select coalesce(jsonb_agg(jsonb_build_object(
                      'date', st.settled_at, 'from', st.from_user_id, 'to', st.to_user_id,
                      'amount_minor', st.amount_minor, 'currency', st.currency, 'exponent', c.exponent,
                      'reversal', st.reverses_settlement_id is not null) order by st.settled_at), '[]'::jsonb)
                    from public.settlements st join public.currencies c on c.code = st.currency
                   where st.group_id = p_group_id and st.settled_at::date between v_from and v_to),
      'balances', (select coalesce(jsonb_agg(to_jsonb(b) || jsonb_build_object('exponent', c.exponent)), '[]'::jsonb)
                     from private.balances(p_group_id) b join public.currencies c on c.code = b.currency));
  end if;

  if not private.has_individual_premium(uid) then perform private.fail('PREMIUM_REQUIRED'); end if;
  return jsonb_build_object(
    'kind', 'personal',
    'expenses', (select coalesce(jsonb_agg(jsonb_build_object(
                    'date', e.expense_date, 'group', g.name, 'title', e.title, 'category', e.category,
                    'amount_minor', e.amount_minor, 'currency', e.currency, 'exponent', c.exponent,
                    'my_share_minor', coalesce(s.share_minor, 0), 'paid_by_me', e.paid_by = uid)
                  order by e.expense_date, e.created_at), '[]'::jsonb)
                  from public.expenses e
                  join public.groups g on g.id = e.group_id
                  join public.currencies c on c.code = e.currency
                  left join public.expense_splits s on s.expense_id = e.id and s.user_id = uid
                 where private.is_active_member(e.group_id) and e.deleted_at is null
                   and (s.user_id is not null or e.paid_by = uid)
                   and e.expense_date between v_from and v_to));
end $$;

-- ---------------------------------------------------------------------------
-- Service-role RPCs (Edge Functions only)
-- ---------------------------------------------------------------------------

-- True when the event should be processed: first delivery, or a retry of one
-- that failed or never finished. False for a delivery already processed.
-- (Processing applies a fresh RevenueCat snapshot, so running twice is harmless.)
create function public.premium_record_webhook(p_event_id text, p_type text, p_app_user_id text)
returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.premium_webhook_events as w (event_id, type, app_user_id)
  values (p_event_id, left(p_type, 60), left(p_app_user_id, 200))
  on conflict (event_id) do update set received_at = now(), error = null
  where w.processed_at is null or w.error is not null;
  return found;
end $$;

create function public.premium_finish_webhook(p_event_id text, p_error text default null)
returns void
language sql security definer set search_path = '' as $$
  update public.premium_webhook_events
     set processed_at = now(), error = left(p_error, 500)
   where event_id = p_event_id;
$$;

-- Applies RevenueCat's current view of a subscriber. p_subs is an array of
--   { product_id, store, is_sandbox, period_type, purchased_at, expires_at,
--     grace_expires_at, unsubscribe_detected_at, billing_issue_detected_at, refunded_at }
-- Idempotent and order-safe: a snapshot older than the stored one is ignored.
-- Unknown products and unknown users are skipped and reported.
create function public.premium_apply_subscriber(p_user_id uuid, p_subs jsonb, p_fetched_at timestamptz)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  x jsonb;
  prod public.premium_products;
  v_status text;
  v_expires timestamptz;
  v_grace timestamptz;
  applied integer := 0;
  skipped jsonb := '[]'::jsonb;
  old_status text;
begin
  if not exists (select 1 from public.profiles where id = p_user_id) then
    return jsonb_build_object('applied', 0, 'skipped', '[]'::jsonb, 'unknown_user', true);
  end if;
  if jsonb_typeof(p_subs) <> 'array' then perform private.fail('INVALID_INPUT'); end if;

  for x in select * from jsonb_array_elements(p_subs) loop
    select * into prod from public.premium_products where product_id = x->>'product_id';
    if not found then
      skipped := skipped || to_jsonb(x->>'product_id');
      continue;
    end if;
    v_expires := (x->>'expires_at')::timestamptz;
    v_grace := (x->>'grace_expires_at')::timestamptz;
    v_status := case
      when x->>'refunded_at' is not null then 'refunded'
      when v_expires is not null and v_expires <= p_fetched_at then
        case when v_grace > p_fetched_at then 'grace_period' else 'expired' end
      when x->>'billing_issue_detected_at' is not null then
        case when v_grace is not null then 'grace_period' else 'billing_issue' end
      when x->>'unsubscribe_detected_at' is not null then 'cancelled'
      else 'active' end;

    select s.status into old_status from public.subscriptions s
     where s.user_id = p_user_id and s.product_id = prod.product_id;

    insert into public.subscriptions as s
      (user_id, product_id, entitlement, billing_period, store, status, is_sandbox, period_type,
       purchased_at, expires_at, grace_expires_at, will_renew, synced_at)
    values
      (p_user_id, prod.product_id, prod.entitlement, prod.billing_period,
       case when x->>'store' in ('play_store','app_store','stripe','amazon','promotional')
            then x->>'store' else 'unknown' end,
       v_status, coalesce((x->>'is_sandbox')::boolean, false),
       case when lower(x->>'period_type') in ('normal','trial','intro','prepaid') then lower(x->>'period_type') end,
       (x->>'purchased_at')::timestamptz, v_expires, v_grace,
       v_status in ('active','grace_period','billing_issue') and x->>'unsubscribe_detected_at' is null,
       p_fetched_at)
    on conflict (user_id, product_id) do update set
      entitlement = excluded.entitlement, billing_period = excluded.billing_period,
      store = excluded.store, status = excluded.status, is_sandbox = excluded.is_sandbox,
      period_type = excluded.period_type, purchased_at = excluded.purchased_at,
      expires_at = excluded.expires_at, grace_expires_at = excluded.grace_expires_at,
      will_renew = excluded.will_renew, synced_at = excluded.synced_at
    where s.synced_at <= excluded.synced_at;

    if found then
      applied := applied + 1;
      if old_status is distinct from v_status then
        insert into private.premium_audit (user_id, action, detail)
        values (p_user_id, 'subscription_status',
                jsonb_build_object('product', prod.product_id, 'from', old_status, 'to', v_status));
      end if;
    end if;
  end loop;
  return jsonb_build_object('applied', applied, 'skipped', skipped, 'unknown_user', false);
end $$;

-- Business metrics for the team (service role / SQL editor only). MRR and ARR are
-- estimates from reference prices; RevenueCat's dashboard has store-accurate revenue.
create view private.premium_kpis as
with live as (
  select s.*, p.reference_usd_cents from public.subscriptions s
  join public.premium_products p using (product_id)
  where private.sub_grants(s) and s.period_type is distinct from 'trial'
)
select
  (select count(*) from live where entitlement = 'individual') as active_individual,
  (select count(*) from live where entitlement = 'group') as active_group,
  (select count(*) from public.profiles p where private.trial_ends_at(p.id) > now()) as in_trial,
  (select coalesce(sum(case billing_period when 'monthly' then reference_usd_cents
                                        else reference_usd_cents / 12.0 end), 0) / 100.0 from live) as mrr_usd_estimate,
  (select coalesce(sum(case billing_period when 'monthly' then reference_usd_cents * 12.0
                                        else reference_usd_cents end), 0) / 100.0 from live) as arr_usd_estimate,
  (select count(*) from public.subscriptions s
    where s.status in ('expired','refunded') and s.updated_at > now() - interval '30 days') as churned_30d,
  (select count(distinct user_id) from public.analytics_events
    where name = 'paywall_viewed' and created_at > now() - interval '30 days') as paywall_viewers_30d,
  (select count(distinct user_id) from public.analytics_events
    where name = 'subscription_purchase_completed' and created_at > now() - interval '30 days') as purchasers_30d;

-- ---------------------------------------------------------------------------
-- Row Level Security and privileges
-- ---------------------------------------------------------------------------
alter table public.premium_config enable row level security;
alter table public.premium_products enable row level security;
alter table public.subscriptions enable row level security;
alter table public.group_premium enable row level security;
alter table public.premium_webhook_events enable row level security;
alter table public.analytics_events enable row level security;
alter table private.premium_audit enable row level security;

create policy premium_config_read on public.premium_config for select to authenticated using (true);
create policy premium_products_read on public.premium_products for select to authenticated using (active);
create policy subscriptions_read_own on public.subscriptions for select to authenticated
  using (user_id = auth.uid());
create policy group_premium_read on public.group_premium for select to authenticated
  using (private.is_active_member(group_id));
-- premium_webhook_events, analytics_events, premium_audit: no client policies.

revoke all on public.premium_config, public.premium_products, public.subscriptions, public.group_premium,
              public.premium_webhook_events, public.analytics_events from anon, authenticated;
revoke all on private.premium_audit, private.premium_kpis from anon, authenticated, public;
grant select on public.premium_config, public.premium_products, public.subscriptions, public.group_premium
  to authenticated;

revoke execute on function
  private.premium_cfg(), private.sub_grants(public.subscriptions), private.trial_ends_at(uuid),
  private.individual_source(uuid), private.has_individual_premium(uuid), private.group_premium_active(uuid),
  private.has_premium_in(uuid), private.history_floor(uuid), private.receipts_this_month(uuid),
  private.receipt_limit(uuid), private.can_upload_receipt(uuid), private.sub_json(public.subscriptions),
  public.get_group_spent(uuid), public.get_my_entitlements(), public.get_group_premium(uuid),
  public.assign_group_premium(uuid), public.unassign_group_premium(uuid),
  public.track_event(text, jsonb, text, text), public.get_export_data(uuid, date, date),
  public.premium_record_webhook(text, text, text), public.premium_finish_webhook(text, text),
  public.premium_apply_subscriber(uuid, jsonb, timestamptz)
from public, anon, authenticated;

-- Called from RLS policies, so the signed-in role needs them.
grant execute on function private.history_floor(uuid), private.can_upload_receipt(uuid) to authenticated;
grant execute on function
  public.get_group_spent(uuid), public.get_my_entitlements(), public.get_group_premium(uuid),
  public.assign_group_premium(uuid), public.unassign_group_premium(uuid),
  public.track_event(text, jsonb, text, text), public.get_export_data(uuid, date, date)
to authenticated;
grant execute on function
  public.premium_record_webhook(text, text, text), public.premium_finish_webhook(text, text),
  public.premium_apply_subscriber(uuid, jsonb, timestamptz)
to service_role;

-- ---------------------------------------------------------------------------
-- Receipts: monthly upload allowance (free vs Premium). Existing receipts stay
-- readable whatever the plan. Skipped without Supabase storage (database tests).
-- ---------------------------------------------------------------------------
do $storage$
begin
  if not exists (select 1 from pg_namespace where nspname = 'storage') then
    return;
  end if;
  execute 'drop policy if exists receipts_insert on storage.objects';
  execute $p$
    create policy receipts_insert on storage.objects for insert to authenticated
      with check (bucket_id = 'receipts' and private.can_upload_receipt(private.receipt_group_id(name)))
  $p$;

  -- Generated reports (CSV/PDF). Written by the export Edge Function with the
  -- service role and handed out as short-lived signed links; no client policies.
  insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('exports', 'exports', false, 10485760, array['text/csv', 'application/pdf'])
  on conflict (id) do nothing;
end
$storage$;
