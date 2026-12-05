-- Unarchiving: a group admin can make an archived group writable again.
-- Invites revoked by archiving stay revoked; admins create new ones.

create function public.unarchive_group(p_group_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := private.require_uid();
  g public.groups;
begin
  if not private.is_active_member(p_group_id) then perform private.fail('NOT_GROUP_MEMBER'); end if;
  if not private.is_group_admin(p_group_id) then perform private.fail('INSUFFICIENT_PERMISSION'); end if;
  select * into g from public.groups where id = p_group_id for update;
  if g.archived_at is null then return to_jsonb(g); end if;
  update public.groups set archived_at = null where id = p_group_id returning * into g;
  perform private.audit(g.id, uid, 'group', g.id, 'unarchived', '{}'::jsonb);
  return to_jsonb(g);
end $$;

revoke execute on function public.unarchive_group(uuid) from public, anon;
grant execute on function public.unarchive_group(uuid) to authenticated;
