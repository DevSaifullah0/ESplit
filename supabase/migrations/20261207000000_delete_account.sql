-- Account deletion (App Store 5.1.1(v), Google Play account deletion policy).
--
-- The shared ledger must stay correct for everyone else, so the profile row
-- is kept as a tombstone ("Deleted user") that expenses, splits, settlements
-- and audit events keep pointing at. Everything personal goes: the login
-- (auth.users, which also ends every session), phone number and photo path.
-- The client removes the photo file from storage before calling this.
--
-- Deletion is refused while the user has an open balance in any group, the
-- same rule as leaving a group. If they are a group's last admin, admin
-- passes to the longest-standing active member instead of blocking.

alter table public.profiles drop constraint profiles_id_fkey;
alter table public.profiles add column deleted_at timestamptz null;

create function public.delete_my_account() returns void
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := private.require_uid();
  g uuid;
begin
  for g in
    select m.group_id from public.group_members m
     where m.user_id = uid and m.status = 'active'
     order by m.group_id
  loop
    -- Serialise with other membership changes, as leave_group does.
    perform 1 from public.groups where id = g for update;
    if private.has_open_balance(g, uid) then perform private.fail('BALANCE_NOT_SETTLED'); end if;

    if exists (select 1 from public.group_members
                where group_id = g and user_id = uid and role = 'admin')
       and not exists (select 1 from public.group_members
                        where group_id = g and user_id <> uid and role = 'admin' and status = 'active') then
      update public.group_members set role = 'admin'
       where group_id = g and user_id = (
         select user_id from public.group_members
          where group_id = g and user_id <> uid and status = 'active'
          order by joined_at, user_id limit 1);
    end if;

    update public.group_members set status = 'left' where group_id = g and user_id = uid;
    perform private.audit(g, uid, 'member', uid, 'left', '{}'::jsonb);
  end loop;

  delete from private.profile_phones where user_id = uid;
  update public.profiles
     set display_name = 'Deleted user', avatar_path = null, deleted_at = now()
   where id = uid;
  delete from auth.users where id = uid;
end $$;

revoke execute on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;
