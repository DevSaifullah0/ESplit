-- Expense categories and receipt photos.
--
-- category: one of a fixed list, or null ("Other").
-- receipt_path: object path in the private "receipts" bucket,
-- "<group id>/<uuid>.jpg"; members of the group can see it.
--
-- create_expense and update_expense gain two optional trailing parameters, so
-- calls already queued offline by older app versions keep working and keep
-- their idempotency hash (the new fields only join the hash when set).

alter table public.expenses
  add column category text null
    check (category is null or category in (
      'food', 'groceries', 'transport', 'travel', 'rent', 'utilities',
      'shopping', 'entertainment', 'health', 'gifts', 'other')),
  add column receipt_path text null
    check (receipt_path is null or receipt_path ~ ('^' || group_id::text || '/[0-9a-f-]{36}\.jpg$'));

-- The group a receipt object belongs to, from its path; null for any other path.
create function private.receipt_group_id(p_name text) returns uuid
language sql immutable set search_path = '' as $$
  select case when p_name ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.jpg$' then split_part(p_name, '/', 1)::uuid end;
$$;
grant execute on function private.receipt_group_id(text) to authenticated;

-- Only the extras that are set, so requests without them hash as before.
create function private.expense_extras(p_category text, p_receipt_path text) returns jsonb
language sql immutable set search_path = '' as $$
  select jsonb_strip_nulls(jsonb_build_object('k', p_category, 'r', p_receipt_path));
$$;

drop function public.create_expense(uuid, text, text, bigint, text, uuid, date, jsonb, uuid);
drop function public.update_expense(uuid, integer, text, text, bigint, uuid, date, jsonb, uuid);

create function public.create_expense(p_group_id uuid, p_title text, p_notes text,
                                      p_amount_minor bigint, p_currency text, p_paid_by uuid,
                                      p_expense_date date, p_splits jsonb, p_idempotency_key uuid,
                                      p_category text default null, p_receipt_path text default null)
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
      's', private.sorted_splits(p_splits)) || private.expense_extras(p_category, p_receipt_path)));
  if prior is not null then return prior; end if;

  cur := private.require_writable_member(p_group_id);
  if p_title is null or char_length(btrim(p_title)) not between 1 and 120
     or p_amount_minor is null or p_amount_minor <= 0 or p_amount_minor > 999999999999999
     or p_expense_date is null then
    perform private.fail('INVALID_INPUT');
  end if;
  if upper(p_currency) is distinct from cur then perform private.fail('CURRENCY_MISMATCH'); end if;
  if not private.is_user_active_in(p_group_id, p_paid_by) then perform private.fail('INVALID_PAYER'); end if;
  if p_receipt_path is not null and private.receipt_group_id(p_receipt_path) is distinct from p_group_id then
    perform private.fail('INVALID_INPUT');
  end if;
  splits := private.validate_splits(p_group_id, p_amount_minor, p_splits);

  begin
    insert into public.expenses (group_id, created_by, paid_by, title, notes, amount_minor,
                                 currency, expense_date, idempotency_key, category, receipt_path)
    values (p_group_id, uid, p_paid_by, btrim(p_title), nullif(btrim(p_notes), ''), p_amount_minor,
            cur, p_expense_date, p_idempotency_key, p_category, p_receipt_path)
    returning id into eid;
  exception when check_violation then
    perform private.fail('INVALID_INPUT');
  end;
  insert into public.expense_splits (expense_id, user_id, share_minor)
  select eid, (e->>'user_id')::uuid, (e->>'share_minor')::bigint from jsonb_array_elements(splits) e;

  perform private.audit(p_group_id, uid, 'expense', eid, 'created',
    jsonb_build_object('title', btrim(p_title), 'amount_minor', p_amount_minor, 'currency', cur));
  return private.idem_finish(uid, p_idempotency_key, private.expense_json(eid));
end $$;

create function public.update_expense(p_expense_id uuid, p_expected_version integer, p_title text,
                                      p_notes text, p_amount_minor bigint, p_paid_by uuid,
                                      p_expense_date date, p_splits jsonb, p_idempotency_key uuid,
                                      p_category text default null, p_receipt_path text default null)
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
      's', private.sorted_splits(p_splits)) || private.expense_extras(p_category, p_receipt_path)));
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
  if p_receipt_path is not null and private.receipt_group_id(p_receipt_path) is distinct from e.group_id then
    perform private.fail('INVALID_INPUT');
  end if;
  splits := private.validate_splits(e.group_id, p_amount_minor, p_splits);

  before_json := private.expense_json(e.id);
  begin
    update public.expenses
       set title = btrim(p_title), notes = nullif(btrim(p_notes), ''), amount_minor = p_amount_minor,
           paid_by = p_paid_by, expense_date = p_expense_date, category = p_category,
           receipt_path = p_receipt_path, version = version + 1,
           updated_at = now(), updated_by = uid
     where id = e.id;
  exception when check_violation then
    perform private.fail('INVALID_INPUT');
  end;
  delete from public.expense_splits where expense_id = e.id;
  insert into public.expense_splits (expense_id, user_id, share_minor)
  select e.id, (x->>'user_id')::uuid, (x->>'share_minor')::bigint from jsonb_array_elements(splits) x;

  perform private.audit(e.group_id, uid, 'expense', e.id, 'updated',
    jsonb_build_object('title', btrim(p_title), 'before', before_json));
  return private.idem_finish(uid, p_idempotency_key, private.expense_json(e.id));
end $$;

revoke execute on function
  public.create_expense(uuid, text, text, bigint, text, uuid, date, jsonb, uuid, text, text),
  public.update_expense(uuid, integer, text, text, bigint, uuid, date, jsonb, uuid, text, text),
  private.expense_extras(text, text)
  from public, anon;
grant execute on function
  public.create_expense(uuid, text, text, bigint, text, uuid, date, jsonb, uuid, text, text),
  public.update_expense(uuid, integer, text, text, bigint, uuid, date, jsonb, uuid, text, text)
  to authenticated;

-- Receipt storage. Skipped where there is no Supabase storage schema (the plain
-- Postgres used by the database tests).
do $storage$
begin
  if not exists (select 1 from pg_namespace where nspname = 'storage') then
    return;
  end if;

  insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('receipts', 'receipts', false, 2097152, array['image/jpeg'])
  on conflict (id) do nothing;

  -- Any active member can see, add or remove the group's receipts (like expenses).
  execute $p$
    create policy receipts_read on storage.objects for select to authenticated
      using (bucket_id = 'receipts' and private.is_active_member(private.receipt_group_id(name)))
  $p$;
  execute $p$
    create policy receipts_insert on storage.objects for insert to authenticated
      with check (bucket_id = 'receipts' and private.is_active_member(private.receipt_group_id(name)))
  $p$;
  execute $p$
    create policy receipts_delete on storage.objects for delete to authenticated
      using (bucket_id = 'receipts' and private.is_active_member(private.receipt_group_id(name)))
  $p$;
end
$storage$;
