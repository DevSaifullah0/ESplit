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

\echo '--- currency lock and archive'
select tests.login('bbbbbbbb-0000-0000-0000-000000000002');
select tests.expect_error($$select public.update_group((select v from tests.ctx where k='g'), 'Trip', null, 'USD')$$, 'CURRENCY_LOCKED', 'currency locked after money recorded');
select public.update_group((select v from tests.ctx where k='g'), 'Trip 2026', null, 'PKR');
insert into tests.ctx select 'g2', (public.create_group('Flat', null, 'EUR', gen_random_uuid())->>'id')::uuid;
select public.update_group((select v from tests.ctx where k='g2'), 'Flat', null, 'JPY');
select tests.eq((select base_currency::text from public.groups where id=(select v from tests.ctx where k='g2')), 'JPY', 'empty group can switch currency');
select public.archive_group((select v from tests.ctx where k='g2'));
select tests.expect_error($$select public.create_expense((select v from tests.ctx where k='g2'), 'x', null, 10, 'JPY',
  'bbbbbbbb-0000-0000-0000-000000000002', current_date, '[{"user_id":"bbbbbbbb-0000-0000-0000-000000000002","share_minor":10}]',
  gen_random_uuid())$$, 'GROUP_ARCHIVED', 'archived group is read-only');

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

reset role;
\echo 'ALL DATABASE TESTS PASSED'
