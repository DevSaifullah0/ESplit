-- Push notifications: "Ali added Rs 1,200 for Dinner" to everyone else in the
-- group when an expense is added.
--
-- Flow: the app registers its FCM token (register_push_token). When a row is
-- inserted into public.expenses (online, or later from the offline outbox), a
-- trigger posts the expense id to the notify-expense Edge Function through
-- pg_net. The function reads who to tell with expense_push_targets (service
-- role only) and sends through FCM. Tokens FCM rejects are dropped with
-- forget_push_tokens.
--
-- Setup on the Supabase project (once; see docs/push-notifications.md):
--   select vault.create_secret('https://<ref>.supabase.co/functions/v1/notify-expense', 'push_webhook_url');
--   select vault.create_secret('<random string>', 'push_webhook_secret');
-- Until both secrets exist the trigger does nothing, so expenses never wait on push.

create table private.push_tokens (
  token text primary key check (char_length(token) between 20 and 4096),
  -- Tied to the login, so deleting the account (auth.users) removes its tokens.
  user_id uuid not null references auth.users(id) on delete cascade,
  platform text not null check (platform in ('android', 'ios')),
  updated_at timestamptz not null default now()
);
create index push_tokens_user_idx on private.push_tokens (user_id);

-- A token belongs to one device; if another account signs in there, it moves.
create function public.register_push_token(p_token text, p_platform text) returns void
language plpgsql security definer set search_path = '' as $$
declare uid uuid := private.require_uid();
begin
  if p_token is null or char_length(p_token) not between 20 and 4096
     or p_platform not in ('android', 'ios') then
    perform private.fail('INVALID_INPUT');
  end if;
  insert into private.push_tokens (token, user_id, platform)
  values (p_token, uid, p_platform)
  on conflict (token) do update
    set user_id = excluded.user_id, platform = excluded.platform, updated_at = now();
end $$;

-- Called on sign-out. Only removes the caller's own token.
create function public.unregister_push_token(p_token text) returns void
language plpgsql security definer set search_path = '' as $$
declare uid uuid := private.require_uid();
begin
  delete from private.push_tokens where token = p_token and user_id = uid;
end $$;

-- For the Edge Function (service role): what to say, and to whom.
create function public.expense_push_targets(p_expense_id uuid) returns jsonb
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
    ), '[]'::jsonb))
    from public.expenses e
    join public.groups g on g.id = e.group_id
    join public.currencies cur on cur.code = e.currency
    left join public.profiles p on p.id = e.created_by
   where e.id = p_expense_id and e.deleted_at is null;
$$;

create function public.forget_push_tokens(p_tokens text[]) returns void
language sql security definer set search_path = '' as $$
  delete from private.push_tokens where token = any(p_tokens);
$$;

-- Fire and forget: pg_net queues the request; nothing here can fail the insert.
create function private.notify_expense_added() returns trigger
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
    body := jsonb_build_object('expense_id', new.id),
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-push-secret', v_secret)
  );
  return new;
exception when others then
  raise warning 'notify_expense_added skipped: %', sqlerrm;
  return new;
end $$;

create trigger expenses_notify_added after insert on public.expenses
  for each row execute function private.notify_expense_added();

revoke execute on function public.expense_push_targets(uuid), public.forget_push_tokens(text[])
  from public, anon, authenticated;
grant execute on function public.expense_push_targets(uuid), public.forget_push_tokens(text[]) to service_role;
revoke execute on function public.register_push_token(text, text), public.unregister_push_token(text) from public, anon;
grant execute on function public.register_push_token(text, text), public.unregister_push_token(text) to authenticated;
revoke execute on function private.notify_expense_added() from public, anon, authenticated;
