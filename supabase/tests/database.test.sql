-- Database tests: RLS, permissions, idempotency, split/balance invariants.
-- Run with: scripts/test-db.sh   (applies shim + migrations to a scratch DB)
\set ON_ERROR_STOP 1
set client_min_messages = warning;

create schema tests;
grant usage on schema tests to anon, authenticated;

-- Act as a signed-in user (NULL = anonymous).
create function tests.login(p_user uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    case when p_user is null then '' else json_build_object('sub', p_user)::text end, false);
  if p_user is null then execute 'set role anon'; else execute 'set role authenticated'; end if;
end $$;
grant execute on function tests.login(uuid) to anon, authenticated;

-- Runs SQL and asserts it fails with the given message (or SQLSTATE when prefixed with '#').
create function tests.expect_error(p_sql text, p_expected text, p_label text) returns void
language plpgsql as $$
begin
  begin
    execute p_sql;
  exception when others then
    if (left(p_expected, 1) = '#' and sqlstate = substr(p_expected, 2)) or sqlerrm = p_expected then
      return;
    end if;
    raise exception 'FAIL %: expected %, got % (%)', p_label, p_expected, sqlerrm, sqlstate;
  end;
  raise exception 'FAIL %: expected error %, but it succeeded', p_label, p_expected;
end $$;
grant execute on function tests.expect_error(text, text, text) to anon, authenticated;

create function tests.eq(p_actual anyelement, p_expected anyelement, p_label text) returns void
language plpgsql as $$
begin
  if p_actual is distinct from p_expected then
    raise exception 'FAIL %: expected %, got %', p_label, p_expected, p_actual;
  end if;
end $$;
grant execute on function tests.eq(anyelement, anyelement, text) to anon, authenticated;

create table tests.ctx (k text primary key, v uuid);
grant all on tests.ctx to anon, authenticated;

insert into auth.users (id, email, raw_user_meta_data) values
  ('aaaaaaaa-0000-0000-0000-000000000001', 'alice@example.com', '{"display_name":"Alice"}'),
  ('bbbbbbbb-0000-0000-0000-000000000002', 'bob@example.com',   '{"display_name":"Bob"}'),
  ('cccccccc-0000-0000-0000-000000000003', 'cara@example.com',  '{}'),
  ('dddddddd-0000-0000-0000-000000000004', 'dan@example.com',   '{"display_name":"Dan"}');

\echo '--- profile trigger'
select tests.eq((select display_name from public.profiles where id = 'cccccccc-0000-0000-0000-000000000003'),
                'cara', 'display name falls back to email prefix');
select tests.eq((select default_currency::text from public.profiles where id = 'aaaaaaaa-0000-0000-0000-000000000001'),
                'USD', 'default currency is USD');

\echo '--- anonymous access'
select tests.login(null);
select tests.expect_error($$select public.create_group('x', null, 'USD', gen_random_uuid())$$, '#42501', 'anon cannot call RPC');
select tests.expect_error($$select * from public.groups$$, '#42501', 'anon cannot read groups');

\echo '--- create group (Alice, PKR)'
select tests.login('aaaaaaaa-0000-0000-0000-000000000001');
insert into tests.ctx select 'g', (public.create_group('Trip', 'Hunza', 'pkr', '11111111-1111-1111-1111-111111111111')->>'id')::uuid;
select tests.eq((select count(*) from public.groups), 1::bigint, 'creator sees group');
select tests.eq((select role from public.group_members where user_id = auth.uid()), 'admin', 'creator is admin');
select tests.eq((select base_currency::text from public.groups), 'PKR', 'currency normalised');
select tests.eq((public.create_group('Trip', 'Hunza', 'pkr', '11111111-1111-1111-1111-111111111111')->>'id')::uuid,
                (select v from tests.ctx where k = 'g'), 'create_group replay returns same group');
select tests.eq((select count(*) from public.groups), 1::bigint, 'create_group replay does not duplicate');
select tests.expect_error($$select public.create_group('Other', null, 'ZZZ', gen_random_uuid())$$, 'INVALID_CURRENCY', 'unknown currency');
select tests.expect_error($$select public.create_group('   ', null, 'USD', gen_random_uuid())$$, 'INVALID_INPUT', 'blank name');

\echo '--- direct writes are blocked'
select tests.expect_error($$insert into public.expenses (group_id, created_by, paid_by, title, amount_minor, currency, expense_date, idempotency_key)
  values ((select v from tests.ctx where k='g'), auth.uid(), auth.uid(), 'x', 1, 'PKR', current_date, gen_random_uuid())$$, '#42501', 'no direct expense insert');
select tests.expect_error($$insert into public.audit_events (group_id, actor_user_id, entity_type, entity_id, action)
  values ((select v from tests.ctx where k='g'), auth.uid(), 'x', auth.uid(), 'forged')$$, '#42501', 'no forged audit events');
select tests.expect_error($$update public.groups set name = 'hacked'$$, '#42501', 'no direct group update');
select tests.expect_error($$update public.profiles set id = gen_random_uuid() where id = auth.uid()$$, '#42501', 'cannot change profile id');
update public.profiles set display_name = 'Alice A' where id = auth.uid();
select tests.eq((select display_name from public.profiles where id = auth.uid()), 'Alice A', 'can rename own profile');

\echo '--- outsiders'
select tests.login('dddddddd-0000-0000-0000-000000000004');
select tests.eq((select count(*) from public.groups), 0::bigint, 'non-member cannot read group');
select tests.eq((select count(*) from public.group_members), 0::bigint, 'non-member cannot read members');
select tests.eq((select count(*) from public.profiles), 1::bigint, 'non-member sees only own profile');
select tests.expect_error($$select public.create_group_invite((select v from tests.ctx where k='g'))$$, 'NOT_GROUP_MEMBER', 'non-member cannot invite');
select tests.expect_error($$select * from public.get_group_balances((select v from tests.ctx where k='g'))$$, 'NOT_GROUP_MEMBER', 'non-member cannot read balances');
select tests.expect_error($$select public.create_expense((select v from tests.ctx where k='g'), 'x', null, 100, 'PKR',
  'dddddddd-0000-0000-0000-000000000004', current_date, '[{"user_id":"dddddddd-0000-0000-0000-000000000004","share_minor":100}]', gen_random_uuid())$$,
  'NOT_GROUP_MEMBER', 'non-member cannot add expense');

\echo '--- invites'
select tests.login('aaaaaaaa-0000-0000-0000-000000000001');
create temporary table inv as select public.create_group_invite((select v from tests.ctx where k='g'))->>'token' as token;
grant select on inv to authenticated;
select tests.login('bbbbbbbb-0000-0000-0000-000000000002');
select tests.eq((public.preview_invite((select token from inv))->>'name'), 'Trip', 'preview shows group name');
select public.join_group((select token from inv));
select public.join_group((select token from inv)); -- joining twice is harmless
select tests.eq((select count(*) from public.group_members where status = 'active'), 2::bigint, 'bob joined once');
select tests.eq((public.create_group_invite((select v from tests.ctx where k='g'))->>'token') is not null, true, 'member can create an invite');
select tests.eq((select count(*) from public.group_invites), 0::bigint, 'member cannot list invite codes');
select tests.expect_error($$select public.join_group('nope')$$, 'INVITE_INVALID', 'bad token');
select tests.login('cccccccc-0000-0000-0000-000000000003');
select public.join_group((select token from inv));
select tests.eq((select count(*) from public.profiles), 3::bigint, 'member sees co-member profiles');

\echo '--- expenses and splits'
select tests.login('aaaaaaaa-0000-0000-0000-000000000001');
-- 100 split among three: 34/33/33 (allocated by client, verified by server)
insert into tests.ctx select 'e1', (public.create_expense((select v from tests.ctx where k='g'), 'Dinner', null, 100, 'PKR',
  'aaaaaaaa-0000-0000-0000-000000000001', '2026-12-01',
  '[{"user_id":"aaaaaaaa-0000-0000-0000-000000000001","share_minor":34},
    {"user_id":"bbbbbbbb-0000-0000-0000-000000000002","share_minor":33},
    {"user_id":"cccccccc-0000-0000-0000-000000000003","share_minor":33}]',
  '22222222-2222-2222-2222-222222222222')->>'id')::uuid;
select tests.eq((select count(*) from public.expense_splits), 3::bigint, 'splits stored');

-- Replay with same key + same payload (splits in a different order) returns original
select tests.eq((public.create_expense((select v from tests.ctx where k='g'), 'Dinner', null, 100, 'PKR',
  'aaaaaaaa-0000-0000-0000-000000000001', '2026-12-01',
  '[{"user_id":"cccccccc-0000-0000-0000-000000000003","share_minor":33},
    {"user_id":"aaaaaaaa-0000-0000-0000-000000000001","share_minor":34},
    {"user_id":"bbbbbbbb-0000-0000-0000-000000000002","share_minor":33}]',
  '22222222-2222-2222-2222-222222222222')->>'id')::uuid, (select v from tests.ctx where k='e1'), 'replay returns original');
select tests.eq((select count(*) from public.expenses), 1::bigint, 'replay creates no duplicate');
select tests.expect_error($$select public.create_expense((select v from tests.ctx where k='g'), 'Dinner', null, 101, 'PKR',
  'aaaaaaaa-0000-0000-0000-000000000001', '2026-12-01', '[{"user_id":"aaaaaaaa-0000-0000-0000-000000000001","share_minor":101}]',
  '22222222-2222-2222-2222-222222222222')$$, 'IDEMPOTENCY_CONFLICT', 'same key, different payload');

select tests.expect_error($$select public.create_expense((select v from tests.ctx where k='g'), 'Short', null, 100, 'PKR',
  'aaaaaaaa-0000-0000-0000-000000000001', current_date,
  '[{"user_id":"aaaaaaaa-0000-0000-0000-000000000001","share_minor":50},{"user_id":"bbbbbbbb-0000-0000-0000-000000000002","share_minor":49}]',
  gen_random_uuid())$$, 'INVALID_SPLIT_TOTAL', 'split one unit short');
select tests.expect_error($$select public.create_expense((select v from tests.ctx where k='g'), 'Over', null, 100, 'PKR',
  'aaaaaaaa-0000-0000-0000-000000000001', current_date,
  '[{"user_id":"aaaaaaaa-0000-0000-0000-000000000001","share_minor":50},{"user_id":"bbbbbbbb-0000-0000-0000-000000000002","share_minor":51}]',
  gen_random_uuid())$$, 'INVALID_SPLIT_TOTAL', 'split one unit over');
select tests.expect_error($$select public.create_expense((select v from tests.ctx where k='g'), 'USD', null, 100, 'USD',
  'aaaaaaaa-0000-0000-0000-000000000001', current_date, '[{"user_id":"aaaaaaaa-0000-0000-0000-000000000001","share_minor":100}]',
  gen_random_uuid())$$, 'CURRENCY_MISMATCH', 'different currency rejected');
select tests.expect_error($$select public.create_expense((select v from tests.ctx where k='g'), 'Dan', null, 100, 'PKR',
  'aaaaaaaa-0000-0000-0000-000000000001', current_date, '[{"user_id":"dddddddd-0000-0000-0000-000000000004","share_minor":100}]',
  gen_random_uuid())$$, 'INVALID_PARTICIPANT', 'non-member participant');
select tests.expect_error($$select public.create_expense((select v from tests.ctx where k='g'), 'Dan', null, 100, 'PKR',
  'dddddddd-0000-0000-0000-000000000004', current_date, '[{"user_id":"aaaaaaaa-0000-0000-0000-000000000001","share_minor":100}]',
  gen_random_uuid())$$, 'INVALID_PAYER', 'non-member payer');
select tests.expect_error($$select public.create_expense((select v from tests.ctx where k='g'), 'Dup', null, 100, 'PKR',
  'aaaaaaaa-0000-0000-0000-000000000001', current_date,
  '[{"user_id":"aaaaaaaa-0000-0000-0000-000000000001","share_minor":50},{"user_id":"aaaaaaaa-0000-0000-0000-000000000001","share_minor":50}]',
  gen_random_uuid())$$, 'INVALID_SPLITS', 'duplicate participant');
select tests.expect_error($$select public.create_expense((select v from tests.ctx where k='g'), 'Frac', null, 100, 'PKR',
  'aaaaaaaa-0000-0000-0000-000000000001', current_date, '[{"user_id":"aaaaaaaa-0000-0000-0000-000000000001","share_minor":99.5},{"user_id":"bbbbbbbb-0000-0000-0000-000000000002","share_minor":0.5}]',
  gen_random_uuid())$$, 'INVALID_SPLITS', 'fractional share');
select tests.expect_error($$select public.create_expense((select v from tests.ctx where k='g'), 'Obj', null, 100, 'PKR',
  'aaaaaaaa-0000-0000-0000-000000000001', current_date, '{"user_id":"x"}', gen_random_uuid())$$, 'INVALID_SPLITS', 'splits not an array');
select tests.eq((select count(*) from public.expenses), 1::bigint, 'failed creates persisted nothing');
select tests.eq((select count(*) from public.expense_splits), 3::bigint, 'failed creates persisted no splits');

-- Payer excluded from participants: Bob pays 1 unit for Alice, Cara, Dan? (Dan not member) -> Alice+Cara
select public.create_expense((select v from tests.ctx where k='g'), 'Tea', null, 1, 'PKR',
  'bbbbbbbb-0000-0000-0000-000000000002', current_date,
  '[{"user_id":"aaaaaaaa-0000-0000-0000-000000000001","share_minor":1},{"user_id":"cccccccc-0000-0000-0000-000000000003","share_minor":0}]',
  gen_random_uuid());

\echo '--- balances'
-- Alice paid 100, owes 34+1 -> +65 ; Bob paid 1, owes 33 -> -32 ; Cara owes 33 -> -33
select tests.eq((select net_minor from public.get_group_balances((select v from tests.ctx where k='g')) where user_id='aaaaaaaa-0000-0000-0000-000000000001'), 65::bigint, 'alice +65');
select tests.eq((select net_minor from public.get_group_balances((select v from tests.ctx where k='g')) where user_id='bbbbbbbb-0000-0000-0000-000000000002'), -32::bigint, 'bob -32');
select tests.eq((select net_minor from public.get_group_balances((select v from tests.ctx where k='g')) where user_id='cccccccc-0000-0000-0000-000000000003'), -33::bigint, 'cara -33');
select tests.eq((select sum(net_minor) from public.get_group_balances((select v from tests.ctx where k='g'))), 0::numeric, 'balances sum to zero');

select tests.eq((select net_minor from public.get_my_group_balances() where group_id=(select v from tests.ctx where k='g')), 65::bigint, 'my group balance');
select tests.login('dddddddd-0000-0000-0000-000000000004');
select tests.eq((select count(*) from public.get_my_group_balances()), 0::bigint, 'outsider has no group balances');
select tests.login('aaaaaaaa-0000-0000-0000-000000000001');

\echo '--- settlements'
select tests.login('cccccccc-0000-0000-0000-000000000003');
insert into tests.ctx select 's1', (public.record_settlement((select v from tests.ctx where k='g'),
  'cccccccc-0000-0000-0000-000000000003', 'aaaaaaaa-0000-0000-0000-000000000001', 33, 'PKR', now(),
  '33333333-3333-3333-3333-333333333333')->>'id')::uuid;
-- retry with the same key must not apply twice
select public.record_settlement((select v from tests.ctx where k='g'),
  'cccccccc-0000-0000-0000-000000000003', 'aaaaaaaa-0000-0000-0000-000000000001', 33, 'PKR',
  (select settled_at from public.settlements where id = (select v from tests.ctx where k='s1')),
  '33333333-3333-3333-3333-333333333333');
select tests.eq((select count(*) from public.settlements), 1::bigint, 'settlement recorded once');
select tests.eq((select net_minor from public.get_group_balances((select v from tests.ctx where k='g')) where user_id='cccccccc-0000-0000-0000-000000000003'), 0::bigint, 'cara settled (sender moves toward zero)');
select tests.eq((select net_minor from public.get_group_balances((select v from tests.ctx where k='g')) where user_id='aaaaaaaa-0000-0000-0000-000000000001'), 32::bigint, 'alice now +32 (receiver moves toward zero)');
select tests.expect_error($$select public.record_settlement((select v from tests.ctx where k='g'),
  'cccccccc-0000-0000-0000-000000000003', 'cccccccc-0000-0000-0000-000000000003', 5, 'PKR', now(), gen_random_uuid())$$, 'SAME_USER', 'self settlement');
select tests.expect_error($$select public.record_settlement((select v from tests.ctx where k='g'),
  'cccccccc-0000-0000-0000-000000000003', 'aaaaaaaa-0000-0000-0000-000000000001', 5, 'EUR', now(), gen_random_uuid())$$, 'CURRENCY_MISMATCH', 'settlement currency');
-- Settlement larger than the debt is allowed; it flips the sign.
select public.record_settlement((select v from tests.ctx where k='g'),
  'bbbbbbbb-0000-0000-0000-000000000002', 'aaaaaaaa-0000-0000-0000-000000000001', 50, 'PKR', now(), '44444444-4444-4444-4444-444444444444');
select tests.eq((select net_minor from public.get_group_balances((select v from tests.ctx where k='g')) where user_id='bbbbbbbb-0000-0000-0000-000000000002'), 18::bigint, 'overpayment makes bob +18');

\echo '--- reversal'
select public.reverse_settlement((select id from public.settlements where idempotency_key='44444444-4444-4444-4444-444444444444'), 'typo', gen_random_uuid());
select tests.eq((select count(*) from public.settlements), 3::bigint, 'reversal keeps history');
select tests.eq((select net_minor from public.get_group_balances((select v from tests.ctx where k='g')) where user_id='bbbbbbbb-0000-0000-0000-000000000002'), -32::bigint, 'reversal restores bob');
select tests.expect_error($$select public.reverse_settlement((select id from public.settlements where idempotency_key='44444444-4444-4444-4444-444444444444'), 'again', gen_random_uuid())$$, 'ALREADY_REVERSED', 'double reversal');
select tests.expect_error($$select public.reverse_settlement((select id from public.settlements where reverses_settlement_id is not null), 'x', gen_random_uuid())$$, 'CANNOT_REVERSE_REVERSAL', 'reverse a reversal');

\echo '--- edit / void with versions'
select tests.login('bbbbbbbb-0000-0000-0000-000000000002'); -- any member may edit
select public.update_expense((select v from tests.ctx where k='e1'), 1, 'Dinner (fixed)', null, 90, 'aaaaaaaa-0000-0000-0000-000000000001', '2026-12-01',
  '[{"user_id":"aaaaaaaa-0000-0000-0000-000000000001","share_minor":30},{"user_id":"bbbbbbbb-0000-0000-0000-000000000002","share_minor":30},{"user_id":"cccccccc-0000-0000-0000-000000000003","share_minor":30}]',
  gen_random_uuid());
select tests.eq((select version from public.expenses where id=(select v from tests.ctx where k='e1')), 2, 'version bumped');
select tests.eq((select sum(share_minor) from public.expense_splits where expense_id=(select v from tests.ctx where k='e1')), 90::numeric, 'splits replaced atomically');
select tests.expect_error($$select public.update_expense((select v from tests.ctx where k='e1'), 1, 'Stale', null, 90, 'aaaaaaaa-0000-0000-0000-000000000001', '2026-12-01',
  '[{"user_id":"aaaaaaaa-0000-0000-0000-000000000001","share_minor":90}]', gen_random_uuid())$$, 'STALE_VERSION', 'stale edit rejected');
select tests.expect_error($$select public.update_expense((select v from tests.ctx where k='e1'), 2, 'Bad', null, 90, 'aaaaaaaa-0000-0000-0000-000000000001', '2026-12-01',
  '[{"user_id":"aaaaaaaa-0000-0000-0000-000000000001","share_minor":80}]', gen_random_uuid())$$, 'INVALID_SPLIT_TOTAL', 'edit validates total');
select tests.eq((select title from public.expenses where id=(select v from tests.ctx where k='e1')), 'Dinner (fixed)', 'failed edit changed nothing');
select public.void_expense((select v from tests.ctx where k='e1'), 'wrong', gen_random_uuid());
select tests.eq((select count(*) from public.expenses where id=(select v from tests.ctx where k='e1') and deleted_at is not null), 1::bigint, 'void is soft');
select tests.eq((select sum(net_minor) from public.get_group_balances((select v from tests.ctx where k='g'))), 0::numeric, 'still zero-sum after void');
select tests.expect_error($$select public.void_expense((select v from tests.ctx where k='e1'), 'again', gen_random_uuid())$$, 'EXPENSE_VOIDED', 'double void');

\echo '--- membership rules'
-- Bob now owes Alice 1 (Tea is void? no: Tea stays). Bob cannot leave with an open balance.
select tests.expect_error($$select public.leave_group((select v from tests.ctx where k='g'))$$, 'BALANCE_NOT_SETTLED', 'leave with open balance');
select tests.login('aaaaaaaa-0000-0000-0000-000000000001');
select tests.expect_error($$select public.leave_group((select v from tests.ctx where k='g'))$$, 'LAST_ADMIN', 'last admin cannot leave');
select tests.expect_error($$select public.set_member_role((select v from tests.ctx where k='g'), 'aaaaaaaa-0000-0000-0000-000000000001', 'member')$$, 'LAST_ADMIN', 'cannot demote last admin');
select public.set_member_role((select v from tests.ctx where k='g'), 'bbbbbbbb-0000-0000-0000-000000000002', 'admin');
select public.set_member_role((select v from tests.ctx where k='g'), 'aaaaaaaa-0000-0000-0000-000000000001', 'member');
select tests.login('bbbbbbbb-0000-0000-0000-000000000002');
-- Cara owes nothing on non-void expenses? Tea: Cara share 0, Dinner void, settlement 33 -> Cara +33 open
select tests.expect_error($$select public.remove_member((select v from tests.ctx where k='g'), 'cccccccc-0000-0000-0000-000000000003')$$, 'BALANCE_NOT_SETTLED', 'cannot remove with balance');
-- Alice pays Cara back 33 -> Cara 0
select public.record_settlement((select v from tests.ctx where k='g'),
  'aaaaaaaa-0000-0000-0000-000000000001', 'cccccccc-0000-0000-0000-000000000003', 33, 'PKR', now(), gen_random_uuid());
select public.remove_member((select v from tests.ctx where k='g'), 'cccccccc-0000-0000-0000-000000000003');
select tests.expect_error($$select public.create_expense((select v from tests.ctx where k='g'), 'Late', null, 10, 'PKR',
  'bbbbbbbb-0000-0000-0000-000000000002', current_date, '[{"user_id":"cccccccc-0000-0000-0000-000000000003","share_minor":10}]',
  gen_random_uuid())$$, 'INVALID_PARTICIPANT', 'pending expense for a removed member is rejected at sync time');
select tests.login('cccccccc-0000-0000-0000-000000000003');
select tests.eq((select count(*) from public.groups), 0::bigint, 'removed member loses read access');
select tests.eq((select count(*) from public.expenses), 0::bigint, 'removed member cannot read expenses');

\echo '--- currency change and archive'
select tests.login('bbbbbbbb-0000-0000-0000-000000000002');
create temp table money_before as
  select (select sum(amount_minor) from public.expenses where group_id=(select v from tests.ctx where k='g')) as e,
         (select sum(s.share_minor) from public.expense_splits s join public.expenses x on x.id=s.expense_id
           where x.group_id=(select v from tests.ctx where k='g')) as sp,
         (select sum(amount_minor) from public.settlements where group_id=(select v from tests.ctx where k='g')) as st;
create function pg_temp.money_now() returns table (e numeric, sp numeric, st numeric) language sql as $$
  select (select sum(amount_minor) from public.expenses where group_id=(select v from tests.ctx where k='g')),
         (select sum(s.share_minor) from public.expense_splits s join public.expenses x on x.id=s.expense_id
           where x.group_id=(select v from tests.ctx where k='g')),
         (select sum(amount_minor) from public.settlements where group_id=(select v from tests.ctx where k='g')) $$;
-- PKR -> USD: same decimals, numbers unchanged, every row relabelled.
select public.update_group((select v from tests.ctx where k='g'), 'Trip', null, 'USD');
select tests.eq((select row(e, sp, st)::text from pg_temp.money_now()), (select row(e, sp, st)::text from money_before), 'same-decimals switch keeps amounts');
select tests.eq((select count(*) from public.expenses where group_id=(select v from tests.ctx where k='g') and currency <> 'USD')
  + (select count(*) from public.settlements where group_id=(select v from tests.ctx where k='g') and currency <> 'USD'), 0::bigint, 'all rows relabelled');
-- USD -> JPY would drop cents (e.g. 0.33), so it is refused.
select tests.expect_error($$select public.update_group((select v from tests.ctx where k='g'), 'Trip', null, 'JPY')$$, 'CURRENCY_LOCKED', 'switch that would lose decimals is refused');
-- USD -> KWD (3 decimals): stored minor units scale x10, shown numbers stay.
select public.update_group((select v from tests.ctx where k='g'), 'Trip', null, 'KWD');
select tests.eq((select row(e, sp, st)::text from pg_temp.money_now()), (select row(e * 10, sp * 10, st * 10)::text from money_before), 'more decimals rescales minor units');
select public.update_group((select v from tests.ctx where k='g'), 'Trip 2026', null, 'PKR');
select tests.eq((select row(e, sp, st)::text from pg_temp.money_now()), (select row(e, sp, st)::text from money_before), 'back to PKR restores the original amounts');
insert into tests.ctx select 'g2', (public.create_group('Flat', null, 'EUR', gen_random_uuid())->>'id')::uuid;
select public.update_group((select v from tests.ctx where k='g2'), 'Flat', null, 'JPY');
select tests.eq((select base_currency::text from public.groups where id=(select v from tests.ctx where k='g2')), 'JPY', 'empty group can switch currency');
select public.archive_group((select v from tests.ctx where k='g2'));
select tests.expect_error($$select public.create_expense((select v from tests.ctx where k='g2'), 'x', null, 10, 'JPY',
  'bbbbbbbb-0000-0000-0000-000000000002', current_date, '[{"user_id":"bbbbbbbb-0000-0000-0000-000000000002","share_minor":10}]',
  gen_random_uuid())$$, 'GROUP_ARCHIVED', 'archived group is read-only');
select tests.login('cccccccc-0000-0000-0000-000000000003');
select tests.expect_error($$select public.unarchive_group((select v from tests.ctx where k='g2'))$$, 'NOT_GROUP_MEMBER', 'outsiders cannot unarchive');
select tests.login('bbbbbbbb-0000-0000-0000-000000000002');
select public.unarchive_group((select v from tests.ctx where k='g2'));
select tests.eq((select (archived_at is null)::text from public.groups where id=(select v from tests.ctx where k='g2')), 'true', 'admin can unarchive');
select tests.eq((select count(*)::text from public.audit_events where entity_id=(select v from tests.ctx where k='g2') and action='unarchived'), '1', 'unarchive is in the activity');
select public.unarchive_group((select v from tests.ctx where k='g2'));
select tests.eq((select count(*)::text from public.audit_events where entity_id=(select v from tests.ctx where k='g2') and action='unarchived'), '1', 'unarchiving an active group does nothing');
select public.archive_group((select v from tests.ctx where k='g2'));

\echo '--- phone numbers and contact matching'
select tests.login('aaaaaaaa-0000-0000-0000-000000000001');
select public.set_my_phone('+92', '+923001234567');
select tests.eq(public.get_my_phone()->>'phone_e164', '+923001234567', 'own phone saved');
select tests.expect_error($$select public.set_my_phone('+92', '+44123456789')$$, 'INVALID_INPUT', 'number must start with its country code');
select tests.expect_error($$select public.set_my_phone('+92', '03001234567')$$, 'INVALID_INPUT', 'number must be E.164');
select tests.expect_error($$select * from private.profile_phones$$, '#42501', 'phone table not readable');
select tests.login('bbbbbbbb-0000-0000-0000-000000000002');
select tests.eq(public.get_my_phone(), null::jsonb, 'no phone saved yet');
select tests.eq(public.match_contacts(array[encode(sha256(convert_to('+923001234567', 'UTF8')), 'hex'), 'ffff']),
  array[encode(sha256(convert_to('+923001234567', 'UTF8')), 'hex')], 'contact on ESplit is matched');
select tests.login('aaaaaaaa-0000-0000-0000-000000000001');
select tests.eq(cardinality(public.match_contacts(array[encode(sha256(convert_to('+923001234567', 'UTF8')), 'hex')])), 0, 'own number is not matched');
select public.set_my_phone('+92', '');
select tests.eq(public.get_my_phone(), null::jsonb, 'phone removed');
select tests.login(null);
select tests.expect_error($$select public.match_contacts(array['x'])$$, '#42501', 'anonymous cannot match contacts');
select tests.login('aaaaaaaa-0000-0000-0000-000000000001');

\echo '--- group appearance (Bob is admin of g by now, Alice a member)'
select tests.login('bbbbbbbb-0000-0000-0000-000000000002');
select public.set_group_appearance((select v from tests.ctx where k='g'), 'ocean', '✈️',
  (select v from tests.ctx where k='g') || '/11111111-2222-3333-4444-555555555555.jpg');
select tests.eq((select color || ' ' || emoji from public.groups where id=(select v from tests.ctx where k='g')::uuid), 'ocean ✈️', 'admin sets colour and emoji');
select tests.expect_error($$select public.set_group_appearance((select v from tests.ctx where k='g'), 'neon', null, null)$$, 'INVALID_INPUT', 'unknown colour rejected');
select tests.expect_error($$select public.set_group_appearance((select v from tests.ctx where k='g'), null, null,
  'aaaaaaaa-0000-0000-0000-000000000009/11111111-2222-3333-4444-555555555555.jpg')$$, 'INVALID_INPUT', 'photo must be in the group''s own folder');
select tests.login('aaaaaaaa-0000-0000-0000-000000000001');
select tests.expect_error($$select public.set_group_appearance((select v from tests.ctx where k='g'), 'berry', null, null)$$, 'INSUFFICIENT_PERMISSION', 'member cannot change appearance');
select tests.login('bbbbbbbb-0000-0000-0000-000000000002');
select public.set_group_appearance((select v from tests.ctx where k='g'), null, '', null);
select tests.eq((select coalesce(color, '') || coalesce(emoji, '') || coalesce(photo_path, '') from public.groups where id=(select v from tests.ctx where k='g')::uuid), '', 'appearance cleared');
select tests.eq(private.photo_group_id('../x.jpg'), null::uuid, 'odd photo paths map to no group');

\echo '--- profile photo'
select tests.login('aaaaaaaa-0000-0000-0000-000000000001');
update public.profiles set avatar_path = 'aaaaaaaa-0000-0000-0000-000000000001/11111111-2222-3333-4444-555555555555.jpg'
  where id = 'aaaaaaaa-0000-0000-0000-000000000001';
select tests.eq((select avatar_path is not null from public.profiles where id='aaaaaaaa-0000-0000-0000-000000000001'), true, 'own photo path saved');
select tests.expect_error($$update public.profiles set avatar_path = 'bbbbbbbb-0000-0000-0000-000000000002/11111111-2222-3333-4444-555555555555.jpg'
  where id = 'aaaaaaaa-0000-0000-0000-000000000001'$$, '#23514', 'photo must be in your own folder');
update public.profiles set avatar_path = null where id = 'aaaaaaaa-0000-0000-0000-000000000001';

select tests.login('aaaaaaaa-0000-0000-0000-000000000001');

\echo '--- audit trail'
select tests.eq((select count(*) > 5 from public.audit_events where group_id=(select v from tests.ctx where k='g')), true, 'audit events recorded');
select tests.expect_error($$select * from private.mutation_log$$, '#42501', 'idempotency log not readable');


\echo '--- account deletion'
reset role;
insert into auth.users (id, email, raw_user_meta_data) values
  ('eeeeeeee-0000-0000-0000-000000000005', 'erin@example.com', '{"display_name":"Erin"}'),
  ('ffffffff-0000-0000-0000-000000000006', 'fay@example.com',  '{"display_name":"Fay"}');
select tests.login('eeeeeeee-0000-0000-0000-000000000005');
insert into tests.ctx select 'dg', (public.create_group('Flat', null, 'USD', gen_random_uuid())->>'id')::uuid;
create temporary table inv2 as select public.create_group_invite((select v from tests.ctx where k='dg'))->>'token' as token;
grant select on inv2 to authenticated;
select tests.login('ffffffff-0000-0000-0000-000000000006');
select public.join_group((select token from inv2));
select tests.login('eeeeeeee-0000-0000-0000-000000000005');
insert into tests.ctx select 'de', (public.create_expense((select v from tests.ctx where k='dg'), 'Rent', null, 1000, 'USD',
  'eeeeeeee-0000-0000-0000-000000000005', current_date,
  '[{"user_id":"eeeeeeee-0000-0000-0000-000000000005","share_minor":500},
    {"user_id":"ffffffff-0000-0000-0000-000000000006","share_minor":500}]', gen_random_uuid())->>'id')::uuid;
select tests.expect_error($$select public.delete_my_account()$$, 'BALANCE_NOT_SETTLED', 'cannot delete while owed');
select tests.login('ffffffff-0000-0000-0000-000000000006');
select tests.expect_error($$select public.delete_my_account()$$, 'BALANCE_NOT_SETTLED', 'cannot delete while owing');
select public.record_settlement((select v from tests.ctx where k='dg'), 'ffffffff-0000-0000-0000-000000000006',
  'eeeeeeee-0000-0000-0000-000000000005', 500, 'USD', now(), gen_random_uuid());
select tests.login(null);
select tests.expect_error($$select public.delete_my_account()$$, '#42501', 'anon cannot delete an account');
select tests.login('eeeeeeee-0000-0000-0000-000000000005');
select public.delete_my_account();
reset role;
select tests.eq((select count(*) from auth.users where id = 'eeeeeeee-0000-0000-0000-000000000005'), 0::bigint, 'login removed');
select tests.eq((select display_name from public.profiles where id = 'eeeeeeee-0000-0000-0000-000000000005'), 'Deleted user', 'profile kept as tombstone');
select tests.eq((select deleted_at is not null from public.profiles where id = 'eeeeeeee-0000-0000-0000-000000000005'), true, 'tombstone marked deleted');
select tests.eq((select status from public.group_members where group_id = (select v from tests.ctx where k='dg')
                  and user_id = 'eeeeeeee-0000-0000-0000-000000000005'), 'left', 'deleted user left the group');
select tests.eq((select role from public.group_members where group_id = (select v from tests.ctx where k='dg')
                  and user_id = 'ffffffff-0000-0000-0000-000000000006'), 'admin', 'admin passed to remaining member');
select tests.eq((select paid_by from public.expenses where id = (select v from tests.ctx where k='de')),
                'eeeeeeee-0000-0000-0000-000000000005'::uuid, 'shared history still points at the tombstone');
select tests.eq((select sum(net_minor) from private.balances((select v from tests.ctx where k='dg'))), 0::numeric, 'group still balances');


\echo '--- push notifications'
reset role;
-- Test harness only: let the service role read the shared test context.
grant usage on schema tests to service_role;
grant select on tests.ctx to service_role;
insert into auth.users (id, email, raw_user_meta_data) values
  ('77777777-0000-0000-0000-000000000007', 'gus@example.com', '{"display_name":"Gus"}'),
  ('88888888-0000-0000-0000-000000000008', 'hana@example.com', '{"display_name":"Hana"}');
select tests.login('77777777-0000-0000-0000-000000000007');
insert into tests.ctx select 'pg', (public.create_group('Flatmates', null, 'PKR', gen_random_uuid())->>'id')::uuid;
create temporary table inv3 as select public.create_group_invite((select v from tests.ctx where k='pg'))->>'token' as token;
grant select on inv3 to authenticated;
select public.register_push_token('tokG-gggggggggggggggggggggggggggggg', 'android');
select tests.expect_error($$select public.register_push_token('short', 'android')$$, 'INVALID_INPUT', 'token too short');
select tests.expect_error($$select public.register_push_token('tokG-gggggggggggggggggggggggggggggg', 'web')$$, 'INVALID_INPUT', 'unknown platform');
select tests.login('88888888-0000-0000-0000-000000000008');
select public.join_group((select token from inv3));
select public.register_push_token('tokH-hhhhhhhhhhhhhhhhhhhhhhhhhhhhhh', 'ios');
select public.register_push_token('tokH-hhhhhhhhhhhhhhhhhhhhhhhhhhhhhh', 'ios'); -- registering again is harmless
select tests.login('77777777-0000-0000-0000-000000000007');
-- No push webhook is configured here; the insert must still succeed.
insert into tests.ctx select 'pe', (public.create_expense((select v from tests.ctx where k='pg'), 'Groceries', null, 120000, 'PKR',
  '77777777-0000-0000-0000-000000000007', current_date,
  '[{"user_id":"77777777-0000-0000-0000-000000000007","share_minor":60000},{"user_id":"88888888-0000-0000-0000-000000000008","share_minor":60000}]', gen_random_uuid())->>'id')::uuid;
select tests.expect_error($$select public.expense_push_targets((select v from tests.ctx where k='pe'))$$, '#42501', 'members cannot read push targets');
select tests.expect_error($$select * from private.push_tokens$$, '#42501', 'tokens table not readable');
select tests.login('88888888-0000-0000-0000-000000000008');
select public.unregister_push_token('tokG-gggggggggggggggggggggggggggggg'); -- someone else's token: no effect
reset role;
set role service_role;
create temporary table pt as select public.expense_push_targets((select v from tests.ctx where k='pe')) as j;
select tests.eq((select j->'tokens' from pt), '["tokH-hhhhhhhhhhhhhhhhhhhhhhhhhhhhhh"]'::jsonb, 'only the other members are told');
select tests.eq((select j->>'added_by' from pt), 'Gus', 'names who added it');
select tests.eq((select (j->>'amount_minor')::bigint from pt), 120000::bigint, 'carries the amount');
select tests.eq((select (j->>'exponent')::int from pt), 2, 'carries the currency exponent');
select tests.eq((select j->>'group_name' from pt), 'Flatmates', 'carries the group name');
reset role;
select tests.eq((select count(*) from private.push_tokens where token = 'tokG-gggggggggggggggggggggggggggggg'), 1::bigint, 'cannot unregister another user''s token');
select tests.login('88888888-0000-0000-0000-000000000008');
select public.register_push_token('tokG-gggggggggggggggggggggggggggggg', 'android'); -- Gus's phone, now signed in as Hana
select tests.login('77777777-0000-0000-0000-000000000007');
select public.unregister_push_token('tokG-gggggggggggggggggggggggggggggg'); -- no longer Gus's
reset role;
select tests.eq((select user_id from private.push_tokens where token = 'tokG-gggggggggggggggggggggggggggggg'), '88888888-0000-0000-0000-000000000008'::uuid, 'token moves to the new account');
set role service_role;
select public.forget_push_tokens(array['tokG-gggggggggggggggggggggggggggggg']);
reset role;
select tests.eq((select count(*) from private.push_tokens where token = 'tokG-gggggggggggggggggggggggggggggg'), 0::bigint, 'rejected tokens are forgotten');
delete from auth.users where id = '88888888-0000-0000-0000-000000000008';
select tests.eq((select count(*) from private.push_tokens where user_id = '88888888-0000-0000-0000-000000000008'), 0::bigint, 'deleting the login drops its tokens');


\echo '--- push webhook trigger'
reset role;
-- Stand-ins for Supabase Vault and pg_net.
create schema vault;
create table vault.decrypted_secrets (name text primary key, decrypted_secret text);
insert into vault.decrypted_secrets values
  ('push_webhook_url', 'https://example.test/functions/v1/notify-expense'),
  ('push_webhook_secret', 's3cret');
create schema net;
create table tests.posts (url text, body jsonb, headers jsonb);
create function net.http_post(url text, body jsonb, headers jsonb) returns bigint
language sql as $$ insert into tests.posts values (url, body, headers); select 1::bigint; $$;
select tests.login('77777777-0000-0000-0000-000000000007');
insert into tests.ctx select 'pe2', (public.create_expense((select v from tests.ctx where k='pg'), 'Milk', null, 50000, 'PKR',
  '77777777-0000-0000-0000-000000000007', current_date, '[{"user_id":"77777777-0000-0000-0000-000000000007","share_minor":50000}]', gen_random_uuid())->>'id')::uuid;
reset role;
select tests.eq((select count(*) from tests.posts), 1::bigint, 'one webhook per new expense');
select tests.eq((select url from tests.posts), 'https://example.test/functions/v1/notify-expense', 'posts to the configured URL');
select tests.eq((select body->>'expense_id' from tests.posts)::uuid, (select v from tests.ctx where k='pe2'), 'sends the expense id');
select tests.eq((select headers->>'x-push-secret' from tests.posts), 's3cret', 'sends the shared secret');
-- A broken webhook must never block saving an expense.
create or replace function net.http_post(url text, body jsonb, headers jsonb) returns bigint
language plpgsql as $$ begin raise exception 'network down'; end $$;
select tests.login('77777777-0000-0000-0000-000000000007');
select tests.eq((public.create_expense((select v from tests.ctx where k='pg'), 'Bread', null, 20000, 'PKR',
  '77777777-0000-0000-0000-000000000007', current_date, '[{"user_id":"77777777-0000-0000-0000-000000000007","share_minor":20000}]', gen_random_uuid())->>'title'), 'Bread', 'expense saves when push fails');
reset role;
drop schema net cascade;
drop schema vault cascade;


\echo '--- add contacts directly'
reset role;
insert into auth.users (id, email, raw_user_meta_data) values
  ('99999999-0000-0000-0000-000000000009', 'ira@example.com', '{"display_name":"Ira"}'),
  ('aaaaaaaa-1111-0000-0000-00000000000a', 'jay@example.com', '{"display_name":"Jay"}'),
  ('bbbbbbbb-1111-0000-0000-00000000000b', 'kim@example.com', '{"display_name":"Kim"}'),
  ('cccccccc-1111-0000-0000-00000000000c', 'lee@example.com', '{"display_name":"Lee"}');
select tests.login('aaaaaaaa-1111-0000-0000-00000000000a'); select public.set_my_phone('+92', '+923001111111');
-- Two accounts claim the same number: never added directly.
select tests.login('bbbbbbbb-1111-0000-0000-00000000000b'); select public.set_my_phone('+92', '+923002222222');
select tests.login('cccccccc-1111-0000-0000-00000000000c'); select public.set_my_phone('+92', '+923002222222');
select tests.login('99999999-0000-0000-0000-000000000009');
insert into tests.ctx select 'cg', (public.create_group('Office lunch', null, 'PKR', gen_random_uuid())->>'id')::uuid;
create temporary table cm as select public.contact_matches((select v from tests.ctx where k='cg'), array[encode(sha256(convert_to('+923001111111', 'UTF8')), 'hex'), encode(sha256(convert_to('+923002222222', 'UTF8')), 'hex'), encode(sha256(convert_to('+923009999999', 'UTF8')), 'hex')]) as j;
grant select on cm to authenticated;
select tests.eq((select jsonb_array_length(j) from cm), 2, 'only numbers on ESplit match');
select tests.eq((select e->>'name' from cm, jsonb_array_elements(j) e where e->>'hash' = encode(sha256(convert_to('+923001111111', 'UTF8')), 'hex')), 'Jay', 'match shows the ESplit name');
select tests.eq((select (e->>'in_group')::boolean from cm, jsonb_array_elements(j) e where e->>'hash' = encode(sha256(convert_to('+923001111111', 'UTF8')), 'hex')), false, 'not in the group yet');
select tests.eq((select (e->>'ambiguous')::boolean from cm, jsonb_array_elements(j) e where e->>'hash' = encode(sha256(convert_to('+923002222222', 'UTF8')), 'hex')), true, 'shared number is flagged');
select tests.eq((select e->'name' from cm, jsonb_array_elements(j) e where e->>'hash' = encode(sha256(convert_to('+923002222222', 'UTF8')), 'hex')), 'null'::jsonb, 'shared number shows no name');
select tests.login('aaaaaaaa-1111-0000-0000-00000000000a');
select tests.expect_error($$select public.contact_matches((select v from tests.ctx where k='cg'), array['x'])$$, 'NOT_GROUP_MEMBER', 'only members can match for a group');
select tests.expect_error($$select public.add_contacts_to_group((select v from tests.ctx where k='cg'), array['x'])$$, 'NOT_GROUP_MEMBER', 'only members can add');
select tests.login('99999999-0000-0000-0000-000000000009');
select tests.expect_error($$select public.add_contacts_to_group((select v from tests.ctx where k='cg'), array[]::text[])$$, 'INVALID_INPUT', 'nobody to add');
select tests.eq((public.add_contacts_to_group((select v from tests.ctx where k='cg'), array[encode(sha256(convert_to('+923001111111', 'UTF8')), 'hex'), encode(sha256(convert_to('+923002222222', 'UTF8')), 'hex'), encode(sha256(convert_to('+923009999999', 'UTF8')), 'hex')])->'added'),
                '["aaaaaaaa-1111-0000-0000-00000000000a"]'::jsonb, 'adds the single owner, skips the shared number');
select tests.eq((select status from public.group_members where group_id = (select v from tests.ctx where k='cg') and user_id = 'aaaaaaaa-1111-0000-0000-00000000000a'),
                'active', 'added contact is an active member');
select tests.eq((select count(*) from public.group_members where group_id = (select v from tests.ctx where k='cg') and user_id in ('bbbbbbbb-1111-0000-0000-00000000000b', 'cccccccc-1111-0000-0000-00000000000c')),
                0::bigint, 'neither claimant of the shared number was added');
select tests.eq((select count(*) from public.audit_events where group_id = (select v from tests.ctx where k='cg') and action = 'added'),
                1::bigint, 'adding is in the activity history');
select tests.eq((public.add_contacts_to_group((select v from tests.ctx where k='cg'), array[encode(sha256(convert_to('+923001111111', 'UTF8')), 'hex')])->'added'), '[]'::jsonb, 'adding again is harmless');
select tests.eq((select (e->>'in_group')::boolean
                   from jsonb_array_elements(public.contact_matches((select v from tests.ctx where k='cg'), array[encode(sha256(convert_to('+923001111111', 'UTF8')), 'hex')])) e), true, 'now shows as in the group');
select public.archive_group((select v from tests.ctx where k='cg'));
select tests.expect_error($$select public.add_contacts_to_group((select v from tests.ctx where k='cg'), array[encode(sha256(convert_to('+923001111111', 'UTF8')), 'hex')])$$, 'GROUP_ARCHIVED', 'cannot add to an archived group');

\echo '--- categories and receipts'
reset role;
insert into auth.users (id, email, raw_user_meta_data) values
  ('12121212-0000-0000-0000-000000000012', 'kim@example.com', '{"display_name":"Kim"}');
select tests.login('12121212-0000-0000-0000-000000000012');
insert into tests.ctx select 'kg', (public.create_group('Flat', null, 'PKR', gen_random_uuid())->>'id')::uuid;
insert into tests.ctx select 'ke', (public.create_expense((select v from tests.ctx where k='kg'), 'Groceries', null, 500, 'PKR',
  '12121212-0000-0000-0000-000000000012', current_date, '[{"user_id":"12121212-0000-0000-0000-000000000012","share_minor":500}]',
  '33333333-3333-3333-3333-333333333333', 'groceries',
  (select v from tests.ctx where k='kg')::text || '/44444444-4444-4444-4444-444444444444.jpg')->>'id')::uuid;
select tests.eq((select category from public.expenses where id = (select v from tests.ctx where k='ke')), 'groceries', 'category stored');
select tests.eq((select receipt_path is not null from public.expenses where id = (select v from tests.ctx where k='ke')), true, 'receipt stored');
select tests.eq((public.create_expense((select v from tests.ctx where k='kg'), 'Groceries', null, 500, 'PKR',
  '12121212-0000-0000-0000-000000000012', current_date, '[{"user_id":"12121212-0000-0000-0000-000000000012","share_minor":500}]',
  '33333333-3333-3333-3333-333333333333', 'groceries',
  (select v from tests.ctx where k='kg')::text || '/44444444-4444-4444-4444-444444444444.jpg')->>'id')::uuid,
  (select v from tests.ctx where k='ke'), 'replay with extras returns original');
select tests.expect_error($$select public.create_expense((select v from tests.ctx where k='kg'), 'x', null, 1, 'PKR',
  '12121212-0000-0000-0000-000000000012', current_date, '[{"user_id":"12121212-0000-0000-0000-000000000012","share_minor":1}]',
  gen_random_uuid(), 'yachts')$$, 'INVALID_INPUT', 'unknown category rejected');
select tests.expect_error($$select public.create_expense((select v from tests.ctx where k='kg'), 'x', null, 1, 'PKR',
  '12121212-0000-0000-0000-000000000012', current_date, '[{"user_id":"12121212-0000-0000-0000-000000000012","share_minor":1}]',
  gen_random_uuid(), null, (select v from tests.ctx where k='g')::text || '/44444444-4444-4444-4444-444444444444.jpg')$$,
  'INVALID_INPUT', 'receipt from another group rejected');
select tests.eq((public.update_expense((select v from tests.ctx where k='ke'), 1, 'Groceries', null, 500,
  '12121212-0000-0000-0000-000000000012', current_date, '[{"user_id":"12121212-0000-0000-0000-000000000012","share_minor":500}]',
  gen_random_uuid(), 'food', null)->>'category'), 'food', 'update changes category');
select tests.eq((select receipt_path from public.expenses where id = (select v from tests.ctx where k='ke')), null, 'update can remove the receipt');
-- Old callers (nine arguments) still work.
select tests.eq((public.create_expense((select v from tests.ctx where k='kg'), 'Old app', null, 1, 'PKR',
  '12121212-0000-0000-0000-000000000012', current_date, '[{"user_id":"12121212-0000-0000-0000-000000000012","share_minor":1}]',
  gen_random_uuid())->>'category') is null, true, 'old nine-argument call still works');

\echo '--- notification choices and payment pushes'
reset role;
insert into auth.users (id, email, raw_user_meta_data) values
  ('13131313-0000-0000-0000-000000000013', 'lia@example.com', '{"display_name":"Lia"}'),
  ('14141414-0000-0000-0000-000000000014', 'max@example.com', '{"display_name":"Max"}'),
  ('15151515-0000-0000-0000-000000000015', 'noa@example.com', '{"display_name":"Noa"}');
select tests.login('13131313-0000-0000-0000-000000000013');
insert into tests.ctx select 'ng', (public.create_group('House', null, 'PKR', gen_random_uuid())->>'id')::uuid;
create temporary table inv5 as select public.create_group_invite((select v from tests.ctx where k='ng'))->>'token' as token;
grant select on inv5 to authenticated;
select public.register_push_token('tokL-llllllllllllllllllllllllllllll', 'android');
select tests.eq((public.get_notification_prefs()), '{"expenses": true, "settlements": true, "muted_groups": []}'::jsonb, 'everything on by default');
select tests.login('14141414-0000-0000-0000-000000000014');
select public.join_group((select token from inv5));
select public.register_push_token('tokM-mmmmmmmmmmmmmmmmmmmmmmmmmmmmmm', 'android');
select tests.login('15151515-0000-0000-0000-000000000015');
select public.join_group((select token from inv5));
select public.register_push_token('tokN-nnnnnnnnnnnnnnnnnnnnnnnnnnnnnn', 'android');
select tests.expect_error($$select public.set_group_muted((select v from tests.ctx where k='pg'), true)$$, 'NOT_GROUP_MEMBER', 'cannot mute a group you are not in');
select public.set_group_muted((select v from tests.ctx where k='ng'), true);
select public.set_group_muted((select v from tests.ctx where k='ng'), true); -- twice is harmless
select tests.eq((public.get_notification_prefs()->'muted_groups'), jsonb_build_array((select v from tests.ctx where k='ng')), 'mute is listed');
select tests.login('14141414-0000-0000-0000-000000000014');
select public.set_notification_prefs(false, true);
select tests.expect_error($$select public.set_notification_prefs(null, true)$$, 'INVALID_INPUT', 'choices must be given');
select tests.login('13131313-0000-0000-0000-000000000013');
insert into tests.ctx select 'ne', (public.create_expense((select v from tests.ctx where k='ng'), 'Gas', null, 3000, 'PKR',
  '13131313-0000-0000-0000-000000000013', current_date,
  '[{"user_id":"13131313-0000-0000-0000-000000000013","share_minor":1000},{"user_id":"14141414-0000-0000-0000-000000000014","share_minor":1000},{"user_id":"15151515-0000-0000-0000-000000000015","share_minor":1000}]',
  gen_random_uuid())->>'id')::uuid;
insert into tests.ctx select 'ns', (public.record_settlement((select v from tests.ctx where k='ng'), '14141414-0000-0000-0000-000000000014',
  '13131313-0000-0000-0000-000000000013', 1000, 'PKR', now(), gen_random_uuid())->>'id')::uuid;
reset role;
set role service_role;
select tests.eq((public.expense_push_targets((select v from tests.ctx where k='ne'))->'tokens'), '[]'::jsonb, 'expense push skips who turned it off and who muted');
create temporary table sp as select public.settlement_push_targets((select v from tests.ctx where k='ns')) as j;
select tests.eq((select j->'targets' from sp), '[{"side": "from", "token": "tokM-mmmmmmmmmmmmmmmmmmmmmmmmmmmmmm"}]'::jsonb, 'payment push goes to the other person in it, not the recorder');
select tests.eq((select j->>'recorded_by' from sp), 'Lia', 'names who recorded it');
select tests.eq((select (j->>'recorder_is_from')::boolean from sp), false, 'knows the recorder was the receiver');
select tests.eq((select (j->>'reversal')::boolean from sp), false, 'not a reversal');
reset role;
select tests.login('14141414-0000-0000-0000-000000000014');
select public.set_notification_prefs(true, false);
reset role;
set role service_role;
select tests.eq((public.settlement_push_targets((select v from tests.ctx where k='ns'))->'targets'), '[]'::jsonb, 'payment pushes can be turned off');
select tests.eq((public.expense_push_targets((select v from tests.ctx where k='ne'))->'tokens'), '["tokM-mmmmmmmmmmmmmmmmmmmmmmmmmmmmmm"]'::jsonb, 'expense pushes back on');
reset role;
select tests.login('13131313-0000-0000-0000-000000000013');
select tests.expect_error($$select public.settlement_push_targets((select v from tests.ctx where k='ns'))$$, '#42501', 'members cannot read payment push targets');

\echo '--- google sign-in names'
reset role;
insert into auth.users (id, email, raw_user_meta_data) values
  ('16161616-0000-0000-0000-000000000016', 'omar.k@gmail.com', '{"full_name":"Omar Khan","name":"Omar Khan"}'),
  ('17171717-0000-0000-0000-000000000017', 'pia@gmail.com', '{"name":"Pia"}');
select tests.eq((select display_name from public.profiles where id = '16161616-0000-0000-0000-000000000016'), 'Omar Khan', 'Google full name becomes the profile name');
select tests.eq((select display_name from public.profiles where id = '17171717-0000-0000-0000-000000000017'), 'Pia', 'falls back to name');

\echo '--- premium: trial, history window and totals'
reset role;
select tests.eq((select premium_enabled from public.premium_config), false, 'premium is switched off by default');
update public.premium_config set premium_enabled = true;
insert into auth.users (id, email, raw_user_meta_data) values
  ('e1e1e1e1-0000-0000-0000-000000000001', 'pam@example.com', '{"display_name":"Pam"}'),
  ('e2e2e2e2-0000-0000-0000-000000000002', 'quin@example.com', '{"display_name":"Quin"}'),
  ('e3e3e3e3-0000-0000-0000-000000000003', 'rae@example.com', '{"display_name":"Rae"}'),
  ('e4e4e4e4-0000-0000-0000-000000000004', 'sol@example.com', '{"display_name":"Sol"}');
select tests.login('e1e1e1e1-0000-0000-0000-000000000001');
insert into tests.ctx select 'prem', (public.create_group('Flat', null, 'USD', gen_random_uuid())->>'id')::uuid;
create temporary table pinv as select public.create_group_invite((select v from tests.ctx where k='prem'))->>'token' as token;
grant select on pinv to authenticated;
select tests.login('e2e2e2e2-0000-0000-0000-000000000002');
select public.join_group((select token from pinv));
select tests.login('e3e3e3e3-0000-0000-0000-000000000003');
select public.join_group((select token from pinv));
select tests.login('e1e1e1e1-0000-0000-0000-000000000001');
select public.create_expense((select v from tests.ctx where k='prem'), 'Old rent', null, 9000, 'USD',
  'e1e1e1e1-0000-0000-0000-000000000001', (current_date - interval '2 years')::date,
  '[{"user_id":"e1e1e1e1-0000-0000-0000-000000000001","share_minor":4500},{"user_id":"e2e2e2e2-0000-0000-0000-000000000002","share_minor":4500}]',
  gen_random_uuid());
select public.create_expense((select v from tests.ctx where k='prem'), 'Milk', null, 300, 'USD',
  'e1e1e1e1-0000-0000-0000-000000000001', current_date,
  '[{"user_id":"e1e1e1e1-0000-0000-0000-000000000001","share_minor":150},{"user_id":"e2e2e2e2-0000-0000-0000-000000000002","share_minor":150}]',
  gen_random_uuid());

select tests.login('e2e2e2e2-0000-0000-0000-000000000002');
select tests.eq(public.get_my_entitlements()->>'individual_source', null::text, 'no trial by default: new accounts are free');
reset role;
select tests.eq((select trial_days from public.premium_config), 0, 'trial off by default');
select tests.eq((select free_history_months from public.premium_config), 3, 'free history defaults to 3 months');
update public.premium_config set trial_days = 14;
select tests.login('e2e2e2e2-0000-0000-0000-000000000002');
select tests.eq(public.get_my_entitlements()->>'individual_source', 'trial', 'with a trial configured, new accounts start in it');
select tests.eq((select count(*) from public.expenses where group_id = (select v from tests.ctx where k='prem')), 2::bigint, 'trial sees all history');

reset role;
update public.premium_config set trial_days = 0;
select tests.login('e2e2e2e2-0000-0000-0000-000000000002');
select tests.eq(public.get_my_entitlements()->>'individual_source', null::text, 'trial over: free');
select tests.eq((select count(*) from public.expenses where group_id = (select v from tests.ctx where k='prem')), 1::bigint, 'free sees recent history only');
select tests.eq((select count(*) from public.expense_splits s join public.expenses e on e.id = s.expense_id
                  where e.group_id = (select v from tests.ctx where k='prem')), 2::bigint, 'splits of hidden expenses are hidden too');
select tests.eq((select spent_minor from public.get_group_spent((select v from tests.ctx where k='prem'))), 9300::bigint, 'total spent still counts everything');
select tests.eq((select net_minor from public.get_group_balances((select v from tests.ctx where k='prem'))
                  where user_id = 'e2e2e2e2-0000-0000-0000-000000000002'), -4650::bigint, 'balances still count hidden expenses');
select tests.eq((public.get_my_entitlements()->'limits'->>'free_history_months')::int, 3, 'limits are reported');

\echo '--- premium: clients cannot grant themselves anything'
select tests.expect_error($$insert into public.subscriptions (user_id, product_id, entitlement, store, status, synced_at)
  values (auth.uid(), 'esplit_individual:monthly', 'individual', 'play_store', 'active', now())$$, '#42501', 'no direct subscription insert');
select tests.expect_error($$update public.premium_config set trial_days = 365$$, '#42501', 'no config edits');
select tests.expect_error($$select public.premium_apply_subscriber(auth.uid(), '[]'::jsonb, now())$$, '#42501', 'clients cannot apply subscriber state');
select tests.expect_error($$select public.premium_record_webhook('e', 'TEST', null)$$, '#42501', 'clients cannot log webhooks');
select tests.expect_error($$select * from public.analytics_events$$, '#42501', 'clients cannot read analytics');
select tests.expect_error($$select * from public.premium_webhook_events$$, '#42501', 'clients cannot read webhook log');

\echo '--- premium: subscriber state from RevenueCat'
reset role;
set role service_role;
select tests.eq((public.premium_apply_subscriber('e2e2e2e2-0000-0000-0000-000000000002',
  jsonb_build_array(jsonb_build_object('product_id','esplit_individual:monthly','store','play_store',
    'period_type','NORMAL','purchased_at',now() - interval '1 day','expires_at',now() + interval '29 days')),
  now())->>'applied')::int, 1, 'active subscription applied');
reset role;
select tests.login('e2e2e2e2-0000-0000-0000-000000000002');
select tests.eq(public.get_my_entitlements()->>'individual_source', 'subscription', 'paid user is premium');
select tests.eq((select count(*) from public.expenses where group_id = (select v from tests.ctx where k='prem')), 2::bigint, 'premium sees all history');
select tests.eq((select status from public.subscriptions), 'active', 'status active');
select tests.eq((select will_renew from public.subscriptions), true, 'renews');
select tests.login('e3e3e3e3-0000-0000-0000-000000000003');
select tests.eq((select count(*) from public.subscriptions), 0::bigint, 'others cannot see my subscription');
select tests.eq((select count(*) from public.expenses where group_id = (select v from tests.ctx where k='prem')), 1::bigint, 'premium is per account, not shared');

reset role;
set role service_role;
-- An older snapshot arriving late must not undo a newer one.
select tests.eq((public.premium_apply_subscriber('e2e2e2e2-0000-0000-0000-000000000002',
  jsonb_build_array(jsonb_build_object('product_id','esplit_individual:monthly','store','play_store',
    'expires_at',now() - interval '1 day')), now() - interval '1 hour')->>'applied')::int, 0, 'stale snapshot ignored');
-- Cancelled: keeps access until the period ends, will not renew.
select public.premium_apply_subscriber('e2e2e2e2-0000-0000-0000-000000000002',
  jsonb_build_array(jsonb_build_object('product_id','esplit_individual:monthly','store','play_store',
    'expires_at',now() + interval '10 days','unsubscribe_detected_at',now())), now());
reset role;
select tests.login('e2e2e2e2-0000-0000-0000-000000000002');
select tests.eq((select status from public.subscriptions), 'cancelled', 'cancelled status');
select tests.eq((select will_renew from public.subscriptions), false, 'cancelled does not renew');
select tests.eq(public.get_my_entitlements()->>'individual_source', 'subscription', 'cancelled keeps access until expiry');
reset role;
set role service_role;
-- Billing problem inside the store grace period: access continues.
select public.premium_apply_subscriber('e2e2e2e2-0000-0000-0000-000000000002',
  jsonb_build_array(jsonb_build_object('product_id','esplit_individual:monthly','store','play_store',
    'expires_at',now() - interval '1 hour','grace_expires_at',now() + interval '3 days',
    'billing_issue_detected_at',now())), now() + interval '1 second');
reset role;
select tests.login('e2e2e2e2-0000-0000-0000-000000000002');
select tests.eq((select status from public.subscriptions), 'grace_period', 'grace period status');
select tests.eq(public.get_my_entitlements()->>'individual_source', 'subscription', 'grace period keeps access');
reset role;
set role service_role;
select public.premium_apply_subscriber('e2e2e2e2-0000-0000-0000-000000000002',
  jsonb_build_array(jsonb_build_object('product_id','esplit_individual:monthly','store','play_store',
    'expires_at',now() - interval '1 hour')), now() + interval '2 seconds');
reset role;
select tests.login('e2e2e2e2-0000-0000-0000-000000000002');
select tests.eq((select status from public.subscriptions), 'expired', 'expired status');
select tests.eq(public.get_my_entitlements()->>'individual_source', null::text, 'expired: back to free');
select tests.eq((select count(*) from public.expenses where group_id = (select v from tests.ctx where k='prem')), 1::bigint, 'expired: history narrows again');
select tests.eq((select spent_minor from public.get_group_spent((select v from tests.ctx where k='prem'))), 9300::bigint, 'expired: no data lost');
reset role;
set role service_role;
select public.premium_apply_subscriber('e2e2e2e2-0000-0000-0000-000000000002',
  jsonb_build_array(jsonb_build_object('product_id','esplit_individual:monthly','store','play_store',
    'expires_at',now() + interval '20 days','refunded_at',now())), now() + interval '3 seconds');
reset role;
select tests.login('e2e2e2e2-0000-0000-0000-000000000002');
select tests.eq((select status from public.subscriptions), 'refunded', 'refunded status');
select tests.eq(public.get_my_entitlements()->>'individual_source', null::text, 'refunded: no access');
reset role;
set role service_role;
select public.premium_apply_subscriber('e3e3e3e3-0000-0000-0000-000000000003',
  jsonb_build_array(jsonb_build_object('product_id','esplit_individual:yearly','store','play_store','is_sandbox',true,
    'expires_at',now() + interval '1 year')), now());
select tests.eq(public.premium_apply_subscriber('e3e3e3e3-0000-0000-0000-000000000003',
  jsonb_build_array(jsonb_build_object('product_id','made_up_product','expires_at',now() + interval '1 year')), now())->'skipped',
  '["made_up_product"]'::jsonb, 'unknown products are skipped');
select tests.eq((public.premium_apply_subscriber(gen_random_uuid(), '[]'::jsonb, now())->>'unknown_user')::boolean, true, 'unknown users are reported');
reset role;
select tests.login('e3e3e3e3-0000-0000-0000-000000000003');
select tests.eq(public.get_my_entitlements()->>'individual_source', null::text, 'sandbox purchases do not count in production');
reset role;
update public.premium_config set allow_sandbox = true;
select tests.login('e3e3e3e3-0000-0000-0000-000000000003');
select tests.eq(public.get_my_entitlements()->>'individual_source', 'subscription', 'sandbox counts when allowed');
reset role;
update public.premium_config set allow_sandbox = false;

\echo '--- premium: webhook deliveries are processed once'
set role service_role;
select tests.eq(public.premium_record_webhook('evt-1', 'RENEWAL', 'e2e2e2e2-0000-0000-0000-000000000002'), true, 'first delivery is new');
select public.premium_finish_webhook('evt-1');
select tests.eq(public.premium_record_webhook('evt-1', 'RENEWAL', 'e2e2e2e2-0000-0000-0000-000000000002'), false, 'duplicate delivery is ignored');
select tests.eq(public.premium_record_webhook('evt-2', 'RENEWAL', null), true, 'second event');
select public.premium_finish_webhook('evt-2', 'RevenueCat unreachable');
select tests.eq(public.premium_record_webhook('evt-2', 'RENEWAL', null), true, 'a failed event is processed again on retry');
select public.premium_finish_webhook('evt-2');
select tests.eq(public.premium_record_webhook('evt-2', 'RENEWAL', null), false, 'then it counts as done');
reset role;
select tests.eq((select processed_at is not null and error is null from public.premium_webhook_events where event_id = 'evt-1'), true, 'marked processed');

\echo '--- premium: Group Premium'
set role service_role;
select public.premium_apply_subscriber('e1e1e1e1-0000-0000-0000-000000000001',
  jsonb_build_array(jsonb_build_object('product_id','esplit_group:monthly','store','play_store',
    'expires_at',now() + interval '30 days')), now());
select public.premium_apply_subscriber('e3e3e3e3-0000-0000-0000-000000000003',
  jsonb_build_array(jsonb_build_object('product_id','esplit_group:monthly','store','play_store',
    'expires_at',now() + interval '30 days')), now());
reset role;
select tests.login('e2e2e2e2-0000-0000-0000-000000000002');
select tests.expect_error($$select public.assign_group_premium((select v from tests.ctx where k='prem'))$$, 'INSUFFICIENT_PERMISSION', 'members cannot assign');
select tests.login('e4e4e4e4-0000-0000-0000-000000000004');
select tests.expect_error($$select public.get_group_premium((select v from tests.ctx where k='prem'))$$, 'NOT_GROUP_MEMBER', 'outsiders cannot read group premium');
select tests.login('e1e1e1e1-0000-0000-0000-000000000001');
select tests.eq((public.assign_group_premium((select v from tests.ctx where k='prem'))->>'active')::boolean, true, 'admin assigns group premium');
select tests.eq((public.assign_group_premium((select v from tests.ctx where k='prem'))->>'active')::boolean, true, 'assigning again is harmless');
select tests.login('e2e2e2e2-0000-0000-0000-000000000002');
select tests.eq((select count(*) from public.expenses where group_id = (select v from tests.ctx where k='prem')), 2::bigint, 'every member gets group history');
select tests.eq(public.get_my_entitlements()->'premium_groups', jsonb_build_array((select v from tests.ctx where k='prem')), 'members see the premium group');
select tests.eq(public.get_my_entitlements()->>'individual_source', null::text, 'group premium is not individual premium');
select tests.eq((public.get_group_premium((select v from tests.ctx where k='prem'))->>'purchased_by_me')::boolean, false, 'not the buyer');
reset role;
update public.group_members set role = 'admin' where user_id = 'e3e3e3e3-0000-0000-0000-000000000003';
select tests.login('e3e3e3e3-0000-0000-0000-000000000003');
select tests.expect_error($$select public.assign_group_premium((select v from tests.ctx where k='prem'))$$, 'GROUP_ALREADY_PREMIUM', 'nobody pays twice for one group');
select tests.expect_error($$select public.unassign_group_premium((select v from tests.ctx where k='prem'))$$, 'NOT_FOUND', 'only the buyer can remove it');
-- The buyer leaving ends Group Premium for that group.
reset role;
update public.group_members set status = 'left' where user_id = 'e1e1e1e1-0000-0000-0000-000000000001';
select tests.login('e2e2e2e2-0000-0000-0000-000000000002');
select tests.eq((public.get_group_premium((select v from tests.ctx where k='prem'))->>'active')::boolean, false, 'ends when the buyer leaves');
select tests.eq((select count(*) from public.expenses where group_id = (select v from tests.ctx where k='prem')), 1::bigint, 'history narrows after it ends');
select tests.login('e3e3e3e3-0000-0000-0000-000000000003');
select tests.eq((public.assign_group_premium((select v from tests.ctx where k='prem'))->>'purchased_by_me')::boolean, true, 'another admin can then cover the group');
reset role;
select tests.eq((select count(*) from public.group_premium where group_id = (select v from tests.ctx where k='prem')), 1::bigint, 'one assignment per group');
-- The admin's subscription expiring ends Group Premium for every member; nothing is deleted.
set role service_role;
select public.premium_apply_subscriber('e3e3e3e3-0000-0000-0000-000000000003',
  jsonb_build_array(jsonb_build_object('product_id','esplit_group:monthly','store','play_store',
    'expires_at',now() - interval '1 day')), now() + interval '5 seconds');
reset role;
select tests.login('e2e2e2e2-0000-0000-0000-000000000002');
select tests.eq((public.get_group_premium((select v from tests.ctx where k='prem'))->>'active')::boolean, false, 'group premium expires for members');
select tests.eq(public.get_my_entitlements()->'premium_groups', '[]'::jsonb, 'expired group is no longer premium');
select tests.eq((select spent_minor from public.get_group_spent((select v from tests.ctx where k='prem'))), 9300::bigint, 'group expiry loses no data');
set role service_role;
select public.premium_apply_subscriber('e3e3e3e3-0000-0000-0000-000000000003',
  jsonb_build_array(jsonb_build_object('product_id','esplit_group:monthly','store','play_store',
    'expires_at',now() + interval '30 days')), now() + interval '6 seconds');
reset role;
update public.group_members set status = 'active' where user_id = 'e1e1e1e1-0000-0000-0000-000000000001';
select tests.login('e3e3e3e3-0000-0000-0000-000000000003');
select public.unassign_group_premium((select v from tests.ctx where k='prem'));
select tests.eq((public.get_group_premium((select v from tests.ctx where k='prem'))->>'active')::boolean, false, 'buyer can remove it');

\echo '--- premium: exports are checked on the server'
select tests.login('e2e2e2e2-0000-0000-0000-000000000002');
select tests.expect_error($$select public.get_export_data((select v from tests.ctx where k='prem'))$$, 'PREMIUM_REQUIRED', 'free member cannot export a group');
select tests.expect_error($$select public.get_export_data()$$, 'PREMIUM_REQUIRED', 'free user cannot export personal data');
select tests.login('e4e4e4e4-0000-0000-0000-000000000004');
select tests.expect_error($$select public.get_export_data((select v from tests.ctx where k='prem'))$$, 'NOT_GROUP_MEMBER', 'outsiders cannot export');
select tests.login('e1e1e1e1-0000-0000-0000-000000000001');
select public.assign_group_premium((select v from tests.ctx where k='prem'));
select tests.login('e2e2e2e2-0000-0000-0000-000000000002');
select tests.eq(jsonb_array_length(public.get_export_data((select v from tests.ctx where k='prem'))->'expenses'), 2, 'group premium: full group export for members');
select tests.eq(jsonb_array_length(public.get_export_data((select v from tests.ctx where k='prem'), current_date - 30, current_date)->'expenses'), 1, 'date range applies');
select tests.expect_error($$select public.get_export_data((select v from tests.ctx where k='prem'), current_date, current_date - 1)$$, 'INVALID_INPUT', 'range must be in order');
select tests.expect_error($$select public.get_export_data()$$, 'PREMIUM_REQUIRED', 'group premium does not unlock personal export');
select tests.login('e1e1e1e1-0000-0000-0000-000000000001');
select public.unassign_group_premium((select v from tests.ctx where k='prem'));
reset role;
update public.premium_config set trial_days = 14;
select tests.login('e2e2e2e2-0000-0000-0000-000000000002');
select tests.eq((public.get_export_data()->'expenses'->0->>'my_share_minor')::int, 4500, 'trial: personal export has my share');
reset role;
update public.premium_config set trial_days = 0;
select tests.login('e3e3e3e3-0000-0000-0000-000000000003');

\echo '--- premium: analytics events'
select public.track_event('paywall_viewed', '{"source":"insights","plan":"individual"}', 'android', '1.0');
select tests.expect_error($$select public.track_event('made_up', '{}')$$, 'INVALID_INPUT', 'unknown event');
select tests.expect_error($$select public.track_event('paywall_viewed', '{"Amount":5}')$$, 'INVALID_INPUT', 'bad property key');
select tests.expect_error($$select public.track_event('paywall_viewed', '{"x":{"nested":1}}')$$, 'INVALID_INPUT', 'nested property');
select tests.login(null);
select tests.expect_error($$select public.track_event('paywall_viewed')$$, '#42501', 'anon cannot track');
reset role;
select tests.eq((select count(*) from public.analytics_events), 1::bigint, 'one event stored');
update public.profiles set deleted_at = now() where id = (select user_id from public.analytics_events limit 1);
select tests.eq((select count(*) from public.analytics_events), 0::bigint, 'deleting an account erases its analytics events');
update public.premium_config set trial_days = 14;

\echo '--- premium: switched off, everything is free'
update public.premium_config set trial_days = 0, premium_enabled = false;
select tests.login('e2e2e2e2-0000-0000-0000-000000000002');
select tests.eq((select count(*) from public.expenses where group_id = (select v from tests.ctx where k='prem')), 2::bigint, 'switch off: free accounts see all history');
select tests.eq((public.get_export_data()->'expenses'->0->>'my_share_minor')::int, 4500, 'switch off: personal export is free');
select tests.eq(jsonb_array_length(public.get_export_data((select v from tests.ctx where k='prem'))->'expenses'), 2, 'switch off: group export is free');

reset role;
\echo 'ALL DATABASE TESTS PASSED'
