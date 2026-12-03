-- Contact discovery: people can save their phone number so friends who have it
-- in their contacts see they're on ESplit. Joining a group still needs an
-- invite code, sent to that number over WhatsApp, so a number someone claims
-- but doesn't own can never get them into a group.

-- Phone numbers live in the private schema: no client can read them, not even
-- co-members. They are only reachable through the functions below.
create table private.profile_phones (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  country_code text not null check (country_code ~ '^\+[1-9][0-9]{0,3}$'),
  phone_e164 text not null check (phone_e164 ~ '^\+[1-9][0-9]{6,14}$'),
  -- sha256 hex of phone_e164; contacts are matched by hash, never by number.
  phone_hash text not null,
  updated_at timestamptz not null default now()
);
create index profile_phones_hash_idx on private.profile_phones(phone_hash);
alter table private.profile_phones enable row level security;
revoke all on private.profile_phones from public, anon, authenticated;

-- Saves (or, with an empty number, removes) the caller's phone number.
-- The client sends E.164 ("+923001234567") plus the calling code it used.
create function public.set_my_phone(p_country_code text, p_phone_e164 text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := private.require_uid();
begin
  if p_phone_e164 is null or btrim(p_phone_e164) = '' then
    delete from private.profile_phones where user_id = uid;
    return;
  end if;
  if p_country_code is null
     or p_country_code !~ '^\+[1-9][0-9]{0,3}$'
     or p_phone_e164 !~ '^\+[1-9][0-9]{6,14}$'
     or left(p_phone_e164, char_length(p_country_code)) <> p_country_code then
    perform private.fail('INVALID_INPUT');
  end if;
  insert into private.profile_phones (user_id, country_code, phone_e164, phone_hash)
  values (uid, p_country_code, p_phone_e164, encode(sha256(convert_to(p_phone_e164, 'UTF8')), 'hex'))
  on conflict (user_id) do update
    set country_code = excluded.country_code,
        phone_e164 = excluded.phone_e164,
        phone_hash = excluded.phone_hash,
        updated_at = now();
end $$;

-- The caller's own saved number, or null.
create function public.get_my_phone() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('country_code', p.country_code, 'phone_e164', p.phone_e164)
    from private.profile_phones p
   where p.user_id = private.require_uid();
$$;

-- Given sha256 hashes of contact numbers, returns the ones that belong to
-- someone on ESplit (other than the caller). Nothing else about them: no name,
-- no id. Capped per call.
create function public.match_contacts(p_hashes text[]) returns text[]
language plpgsql stable security definer set search_path = '' as $$
declare
  uid uuid := private.require_uid();
begin
  if p_hashes is null or cardinality(p_hashes) > 2000 then
    perform private.fail('INVALID_INPUT');
  end if;
  return coalesce((
    select array_agg(distinct p.phone_hash)
      from private.profile_phones p
     where p.phone_hash = any(p_hashes) and p.user_id <> uid
  ), '{}');
end $$;

-- Any active member may now create an invite code (sending it to a contact).
-- Listing and revoking codes stay admin-only.
create or replace function public.create_group_invite(p_group_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := private.require_uid();
  inv public.group_invites;
begin
  perform private.require_writable_member(p_group_id);
  insert into public.group_invites (group_id, token, created_by, expires_at)
  values (p_group_id,
          replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
          uid, now() + interval '7 days')
  returning * into inv;
  perform private.audit(p_group_id, uid, 'invite', inv.id, 'created', '{}'::jsonb);
  return jsonb_build_object('id', inv.id, 'token', inv.token, 'expires_at', inv.expires_at);
end $$;

revoke execute on function public.set_my_phone(text, text), public.get_my_phone(), public.match_contacts(text[])
  from public, anon;
grant execute on function public.set_my_phone(text, text), public.get_my_phone(), public.match_contacts(text[])
  to authenticated;
