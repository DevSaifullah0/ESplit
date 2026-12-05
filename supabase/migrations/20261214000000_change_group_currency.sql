-- Group admins can change a group's currency even after money is recorded.
-- The change relabels: every amount keeps the number people see (1,200 USD
-- becomes 1,200 PKR). Nothing is converted at an exchange rate.
--
-- Amounts are stored in minor units, so when the two currencies have different
-- decimal places the stored values are rescaled (USD 12.50 = 1250 -> KWD 12.500
-- = 12500). Moving to fewer decimals only works when no amount would lose a
-- fraction (USD 12.50 can't become JPY), otherwise CURRENCY_LOCKED is raised
-- and nothing changes. Expenses, their splits and settlements (including
-- deleted expenses and reversals) all move together, so balances stay exact.

create or replace function public.update_group(p_group_id uuid, p_name text, p_description text,
                                               p_base_currency text)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := private.require_uid();
  cur char(3);
  nxt char(3) := upper(p_base_currency);
  shift int;
  factor bigint;
  g public.groups;
begin
  cur := private.require_writable_member(p_group_id, true);
  if p_name is null or char_length(btrim(p_name)) not between 1 and 100 then
    perform private.fail('INVALID_INPUT');
  end if;
  if not exists (select 1 from public.currencies where code = nxt) then
    perform private.fail('INVALID_CURRENCY');
  end if;

  if nxt <> cur then
    shift := (select exponent from public.currencies where code = nxt)
           - (select exponent from public.currencies where code = cur);
    factor := power(10, abs(shift))::bigint;

    if shift < 0 and (
         exists (select 1 from public.expenses where group_id = p_group_id and amount_minor % factor <> 0)
         or exists (select 1 from public.expense_splits s join public.expenses e on e.id = s.expense_id
                     where e.group_id = p_group_id and s.share_minor % factor <> 0)
         or exists (select 1 from public.settlements where group_id = p_group_id and amount_minor % factor <> 0)) then
      perform private.fail('CURRENCY_LOCKED');
    end if;
    if shift > 0 and (
         exists (select 1 from public.expenses where group_id = p_group_id and amount_minor > 999999999999999 / factor)
         or exists (select 1 from public.settlements where group_id = p_group_id and amount_minor > 999999999999999 / factor)) then
      perform private.fail('CURRENCY_LOCKED');
    end if;

    update public.expense_splits s
       set share_minor = case when shift >= 0 then s.share_minor * factor else s.share_minor / factor end
      from public.expenses e
     where e.id = s.expense_id and e.group_id = p_group_id;
    -- version bumps so an edit started on the old currency is rejected as stale.
    update public.expenses
       set amount_minor = case when shift >= 0 then amount_minor * factor else amount_minor / factor end,
           currency = nxt, version = version + 1, updated_at = now()
     where group_id = p_group_id;
    update public.settlements
       set amount_minor = case when shift >= 0 then amount_minor * factor else amount_minor / factor end,
           currency = nxt
     where group_id = p_group_id;
  end if;

  update public.groups
     set name = btrim(p_name), description = nullif(btrim(p_description), ''), base_currency = nxt
   where id = p_group_id
  returning * into g;
  perform private.audit(g.id, uid, 'group', g.id, 'updated',
    case when nxt <> cur
      then jsonb_build_object('name', g.name, 'currency_from', cur, 'currency_to', nxt)
      else jsonb_build_object('name', g.name) end);
  return to_jsonb(g);
end $$;
