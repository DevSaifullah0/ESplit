-- Add contacts who are on ESplit straight into a group, one or many at once,
-- instead of sending them an invite code on WhatsApp.
--
-- Phone numbers aren't verified, so someone could save a friend's number as
-- their own. Two guards: the app shows each match's ESplit name next to the
-- contact's name so the person adding can see who it really is, and a number
-- claimed by more than one account is never added directly (it falls back to
-- the invite code, which only reaches the real owner of the number).

-- Which of these numbers (sha256 hashes) are on ESplit, under what name, and
-- whether they're already in the group. Ambiguous numbers come back without a name.
create function public.contact_matches(p_group_id uuid, p_hashes text[]) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare uid uuid := private.require_uid();
begin
  if not private.is_active_member(p_group_id) then perform private.fail('NOT_GROUP_MEMBER'); end if;
  if p_hashes is null or cardinality(p_hashes) > 2000 then perform private.fail('INVALID_INPUT'); end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'hash', h.phone_hash,
             'name', case when h.owners = 1 then h.display_name end,
             'ambiguous', h.owners > 1,
             'in_group', h.in_group)
           order by h.phone_hash)
      from (
        select pp.phone_hash,
               count(*) as owners,
               min(p.display_name) as display_name,
               bool_or(exists (select 1 from public.group_members m
                                where m.group_id = p_group_id and m.user_id = pp.user_id
                                  and m.status = 'active')) as in_group
          from private.profile_phones pp
          join public.profiles p on p.id = pp.user_id
         where pp.phone_hash = any(p_hashes) and pp.user_id <> uid
         group by pp.phone_hash
      ) h
  ), '[]'::jsonb);
end $$;

-- Adds the owners of these numbers to the group. Skips numbers with more than
-- one owner, the caller, and people already in it. Returns who was added.
create function public.add_contacts_to_group(p_group_id uuid, p_hashes text[]) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := private.require_uid();
  added uuid[] := '{}';
  target uuid;
begin
  perform private.require_writable_member(p_group_id);
  if p_hashes is null or cardinality(p_hashes) not between 1 and 100 then
    perform private.fail('INVALID_INPUT');
  end if;
  -- Serialise with other membership changes, as join_group and leave_group do.
  perform 1 from public.groups where id = p_group_id for update;

  for target in
    select pp.user_id
      from private.profile_phones pp
     where pp.phone_hash = any(p_hashes)
       and pp.user_id <> uid
       and (select count(*) from private.profile_phones o where o.phone_hash = pp.phone_hash) = 1
       and not exists (select 1 from public.group_members m
                        where m.group_id = p_group_id and m.user_id = pp.user_id and m.status = 'active')
     order by pp.user_id
  loop
    insert into public.group_members (group_id, user_id, role, status, joined_at)
    values (p_group_id, target, 'member', 'active', now())
    on conflict (group_id, user_id) do update set status = 'active', joined_at = now();
    perform private.audit(p_group_id, uid, 'member', target, 'added', '{}'::jsonb);
    added := added || target;
  end loop;

  return jsonb_build_object('added', to_jsonb(added));
end $$;

revoke execute on function public.contact_matches(uuid, text[]), public.add_contacts_to_group(uuid, text[]) from public, anon;
grant execute on function public.contact_matches(uuid, text[]), public.add_contacts_to_group(uuid, text[]) to authenticated;
