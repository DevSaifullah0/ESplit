-- Premium on/off switch. While premium_enabled is false (the default), every
-- signed-in user has Premium: full history, the larger receipt allowance and
-- exports. Turn it on together with PREMIUM_ENABLED in src/config/premium.ts:
--   update public.premium_config set premium_enabled = true;
alter table public.premium_config add column premium_enabled boolean not null default false;

-- Every server check (history, receipts, exports, Group Premium) goes through
-- this function, directly or via private.has_premium_in.
create or replace function private.has_individual_premium(p_user_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select not (private.premium_cfg()).premium_enabled
      or private.individual_source(p_user_id) is not null;
$$;
