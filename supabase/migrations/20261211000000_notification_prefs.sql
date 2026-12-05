-- Notification choices, and a push when a payment is recorded.
--
-- Each person chooses whether to be told about new expenses and about
-- payments (both on by default), and can mute single groups. A recorded
-- payment (or its reversal) now also notifies the two people in it, except
-- whoever recorded it. Same delivery path as expenses: a trigger posts the id
-- to the notify-expense Edge Function, which reads the targets below.

create table private.notification_prefs (
  user_id uuid primary key references auth.users(id) on delete cascade,
  expenses boolean not null default true,
  settlements boolean not null default true
);

create table private.group_mutes (
  user_id uuid not null references auth.users(id) on delete cascade,
  group_id uuid not null references public.groups(id) on delete cascade,
  primary key (user_id, group_id)
);

-- Whether this person wants this kind of push from this group.
create function private.wants_push(p_user uuid, p_group uuid, p_kind text) returns boolean
language sql stable set search_path = '' as $$
  select not exists (select 1 from private.group_mutes gm where gm.user_id = p_user and gm.group_id = p_group)
     and coalesce((select case p_kind when 'expenses' then np.expenses else np.settlements end
                     from private.notification_prefs np where np.user_id = p_user), true);
$$;

create function public.get_notification_prefs() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'expenses', coalesce((select expenses from private.notification_prefs where user_id = auth.uid()), true),
    'settlements', coalesce((select settlements from private.notification_prefs where user_id = auth.uid()), true),
    'muted_groups', coalesce((select jsonb_agg(group_id order by group_id) from private.group_mutes where user_id = auth.uid()), '[]'::jsonb));
$$;

create function public.set_notification_prefs(p_expenses boolean, p_settlements boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare uid uuid := private.require_uid();
begin
  if p_expenses is null or p_settlements is null then
    perform private.fail('INVALID_INPUT');
  end if;
  insert into private.notification_prefs (user_id, expenses, settlements)
  values (uid, p_expenses, p_settlements)
  on conflict (user_id) do update set expenses = excluded.expenses, settlements = excluded.settlements;
end $$;

create function public.set_group_muted(p_group_id uuid, p_muted boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare uid uuid := private.require_uid();
begin
  if not private.is_active_member(p_group_id) then perform private.fail('NOT_GROUP_MEMBER'); end if;
  if p_muted then
    insert into private.group_mutes (user_id, group_id) values (uid, p_group_id) on conflict do nothing;
  else
    delete from private.group_mutes where user_id = uid and group_id = p_group_id;
  end if;
end $$;

-- Same as before, minus people who turned expense pushes off or muted the group.
create or replace function public.expense_push_targets(p_expense_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'expense_id', e.id,
    'group_id', e.group_id,
    'group_name', g.name,
    'title', e.title,
    'amount_minor', e.amount_minor,
    'currency', e.currency,
    'exponent', cur.exponent,
    'added_by', coalesce(p.display_name, 'Someone'),
    'tokens', coalesce((
      select jsonb_agg(t.token order by t.token)
        from public.group_members m
        join private.push_tokens t on t.user_id = m.user_id
       where m.group_id = e.group_id and m.status = 'active' and m.user_id <> e.created_by
         and private.wants_push(m.user_id, e.group_id, 'expenses')
    ), '[]'::jsonb))
    from public.expenses e
    join public.groups g on g.id = e.group_id
    join public.currencies cur on cur.code = e.currency
    left join public.profiles p on p.id = e.created_by
   where e.id = p_expense_id and e.deleted_at is null;
$$;

-- For the Edge Function (service role): a recorded payment, and the devices of
-- the two people in it (not the recorder), each marked with their side.
create function public.settlement_push_targets(p_settlement_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'settlement_id', s.id,
    'group_id', s.group_id,
    'group_name', g.name,
    'amount_minor', s.amount_minor,
    'currency', s.currency,
    'exponent', cur.exponent,
    'reversal', s.reverses_settlement_id is not null,
    'from_name', coalesce(pf.display_name, 'Someone'),
    'to_name', coalesce(pt.display_name, 'Someone'),
    'recorded_by', coalesce(pr.display_name, 'Someone'),
    'recorder_is_from', s.created_by = s.from_user_id,
    'recorder_is_to', s.created_by = s.to_user_id,
    'targets', coalesce((
      select jsonb_agg(jsonb_build_object('token', t.token, 'side', case when t.user_id = s.to_user_id then 'to' else 'from' end)
                       order by t.token)
        from private.push_tokens t
       where t.user_id in (s.from_user_id, s.to_user_id) and t.user_id <> s.created_by
         and private.is_user_active_in(s.group_id, t.user_id)
         and private.wants_push(t.user_id, s.group_id, 'settlements')
    ), '[]'::jsonb))
    from public.settlements s
    join public.groups g on g.id = s.group_id
    join public.currencies cur on cur.code = s.currency
    left join public.profiles pf on pf.id = s.from_user_id
    left join public.profiles pt on pt.id = s.to_user_id
    left join public.profiles pr on pr.id = s.created_by
   where s.id = p_settlement_id;
$$;

-- Fire and forget, like notify_expense_added: nothing here can fail the insert.
create function private.notify_settlement_added() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_url text;
  v_secret text;
begin
  if to_regclass('vault.decrypted_secrets') is null or to_regproc('net.http_post') is null then
    return new;
  end if;
  select decrypted_secret into v_url from vault.decrypted_secrets where name = 'push_webhook_url';
  select decrypted_secret into v_secret from vault.decrypted_secrets where name = 'push_webhook_secret';
  if v_url is null or v_secret is null then
    return new;
  end if;
  perform net.http_post(
    url := v_url,
    body := jsonb_build_object('settlement_id', new.id),
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-push-secret', v_secret)
  );
  return new;
exception when others then
  raise warning 'notify_settlement_added skipped: %', sqlerrm;
  return new;
end $$;

create trigger settlements_notify_added after insert on public.settlements
  for each row execute function private.notify_settlement_added();

revoke execute on function public.settlement_push_targets(uuid), public.expense_push_targets(uuid)
  from public, anon, authenticated;
grant execute on function public.settlement_push_targets(uuid), public.expense_push_targets(uuid) to service_role;
revoke execute on function public.get_notification_prefs(), public.set_notification_prefs(boolean, boolean),
  public.set_group_muted(uuid, boolean) from public, anon;
grant execute on function public.get_notification_prefs(), public.set_notification_prefs(boolean, boolean),
  public.set_group_muted(uuid, boolean) to authenticated;
revoke execute on function private.notify_settlement_added(), private.wants_push(uuid, uuid, text)
  from public, anon, authenticated;
