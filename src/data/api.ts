// Typed access to Supabase. Reads use RLS-protected tables; every write goes
// through an RPC. All failures surface as AppError with a stable code.
import { toAppError } from '../domain/errors';
import type { OutboxCommand } from '../sync/outbox';
import { supabase } from './supabase';

export type Profile = { id: string; display_name: string; default_currency: string };
export type Group = {
  id: string;
  name: string;
  description: string | null;
  created_by: string;
  base_currency: string;
  created_at: string;
  archived_at: string | null;
};
export type Member = {
  id: string;
  group_id: string;
  user_id: string;
  role: 'admin' | 'member';
  status: 'active' | 'invited' | 'left';
  joined_at: string | null;
  profile: { id: string; display_name: string } | null;
};
export type Split = { user_id: string; share_minor: number };
export type Expense = {
  id: string;
  group_id: string;
  created_by: string;
  paid_by: string;
  title: string;
  notes: string | null;
  amount_minor: number;
  currency: string;
  expense_date: string;
  version: number;
  created_at: string;
  updated_at: string;
  updated_by: string | null;
  deleted_at: string | null;
  delete_reason: string | null;
  splits: Split[];
};
export type Settlement = {
  id: string;
  group_id: string;
  from_user_id: string;
  to_user_id: string;
  amount_minor: number;
  currency: string;
  settled_at: string;
  created_by: string;
  reverses_settlement_id: string | null;
  reason: string | null;
  created_at: string;
};
export type Balance = {
  user_id: string;
  currency: string;
  paid_minor: number;
  owed_minor: number;
  sent_minor: number;
  received_minor: number;
  net_minor: number;
};
export type Invite = { id: string; token: string; expires_at: string };
export type GroupBundle = {
  group: Group;
  members: Member[];
  expenses: Expense[];
  settlements: Settlement[];
  balances: Balance[];
};
export type GroupSummary = Group & { my_balances: { currency: string; net_minor: number }[] };
export type ActivityEvent = {
  id: string;
  group_id: string;
  actor_user_id: string;
  entity_type: string;
  entity_id: string;
  action: string;
  metadata: Record<string, unknown>;
  created_at: string;
  group: { name: string } | null;
};

async function run<T>(p: PromiseLike<{ data: unknown; error: unknown }>): Promise<T> {
  let res: { data: unknown; error: unknown };
  try {
    res = await p;
  } catch (e) {
    throw toAppError(e);
  }
  if (res.error) {
    throw toAppError(res.error);
  }
  return res.data as T;
}

const rpc = <T>(fn: string, args: Record<string, unknown> = {}) => run<T>(supabase().rpc(fn, args));

// ---------------------------------------------------------------- reads

export async function fetchMyProfile(userId: string): Promise<Profile> {
  return run<Profile>(
    supabase().from('profiles').select('id, display_name, default_currency').eq('id', userId).single(),
  );
}

export async function fetchGroups(): Promise<GroupSummary[]> {
  const [groups, balances] = await Promise.all([
    run<Group[]>(supabase().from('groups').select('*').order('created_at', { ascending: false })),
    rpc<{ group_id: string; currency: string; net_minor: number }[]>('get_my_group_balances'),
  ]);
  return groups.map(g => ({
    ...g,
    my_balances: balances.filter(b => b.group_id === g.id).map(({ currency, net_minor }) => ({ currency, net_minor })),
  }));
}

export async function fetchGroupBundle(groupId: string): Promise<GroupBundle> {
  const db = supabase();
  const [group, members, expenses, settlements, balances] = await Promise.all([
    run<Group>(db.from('groups').select('*').eq('id', groupId).single()),
    run<Member[]>(
      db
        .from('group_members')
        .select('id, group_id, user_id, role, status, joined_at, profile:profiles(id, display_name)')
        .eq('group_id', groupId),
    ),
    run<Expense[]>(
      db
        .from('expenses')
        .select('*, splits:expense_splits(user_id, share_minor)')
        .eq('group_id', groupId)
        .order('expense_date', { ascending: false })
        .order('created_at', { ascending: false })
        .limit(500),
    ),
    run<Settlement[]>(
      db.from('settlements').select('*').eq('group_id', groupId).order('settled_at', { ascending: false }).limit(500),
    ),
    rpc<Balance[]>('get_group_balances', { p_group_id: groupId }),
  ]);
  return { group, members, expenses, settlements, balances };
}

export async function fetchActiveInvites(groupId: string): Promise<Invite[]> {
  return run<Invite[]>(
    supabase()
      .from('group_invites')
      .select('id, token, expires_at')
      .eq('group_id', groupId)
      .is('revoked_at', null)
      .gt('expires_at', new Date().toISOString())
      .order('created_at', { ascending: false }),
  );
}

export async function fetchActivity(): Promise<{ events: ActivityEvent[]; names: Record<string, string> }> {
  const [events, profiles] = await Promise.all([
    run<ActivityEvent[]>(
      supabase().from('audit_events').select('*, group:groups(name)').order('created_at', { ascending: false }).limit(100),
    ),
    run<{ id: string; display_name: string }[]>(supabase().from('profiles').select('id, display_name')),
  ]);
  return { events, names: Object.fromEntries(profiles.map(p => [p.id, p.display_name])) };
}

export type InsightExpense = Pick<Expense, 'id' | 'group_id' | 'paid_by' | 'amount_minor' | 'currency' | 'expense_date' | 'splits'>;

/** Live (not voided) expenses since a date across every group you can read. */
export async function fetchInsightExpenses(sinceDate: string): Promise<InsightExpense[]> {
  return run<InsightExpense[]>(
    supabase()
      .from('expenses')
      .select('id, group_id, paid_by, amount_minor, currency, expense_date, splits:expense_splits(user_id, share_minor)')
      .is('deleted_at', null)
      .gte('expense_date', sinceDate)
      .order('expense_date', { ascending: false })
      .limit(2000),
  );
}

// ---------------------------------------------------------------- writes

export const updateProfile = (userId: string, fields: { display_name?: string; default_currency?: string }) =>
  run(supabase().from('profiles').update(fields).eq('id', userId));

export const createGroup = (name: string, description: string | null, currency: string, key: string) =>
  rpc<Group>('create_group', {
    p_name: name,
    p_description: description,
    p_base_currency: currency,
    p_idempotency_key: key,
  });

export const updateGroup = (groupId: string, name: string, description: string | null, currency: string) =>
  rpc<Group>('update_group', {
    p_group_id: groupId,
    p_name: name,
    p_description: description,
    p_base_currency: currency,
  });

export const archiveGroup = (groupId: string) => rpc('archive_group', { p_group_id: groupId });
export const createInvite = (groupId: string) => rpc<Invite>('create_group_invite', { p_group_id: groupId });
export const revokeInvite = (inviteId: string) => rpc('revoke_group_invite', { p_invite_id: inviteId });
export const previewInvite = (token: string) =>
  rpc<{ group_id: string; name: string; base_currency: string; member_count: number }>('preview_invite', {
    p_token: token,
  });
export const joinGroup = (token: string) => rpc<{ group_id: string }>('join_group', { p_token: token });
export const leaveGroup = (groupId: string) => rpc('leave_group', { p_group_id: groupId });
export const removeMember = (groupId: string, userId: string) =>
  rpc('remove_member', { p_group_id: groupId, p_user_id: userId });
export const setMemberRole = (groupId: string, userId: string, role: 'admin' | 'member') =>
  rpc('set_member_role', { p_group_id: groupId, p_user_id: userId, p_role: role });

export type ExpenseEdit = {
  title: string;
  notes: string | null;
  amount_minor: bigint;
  paid_by: string;
  expense_date: string;
  splits: { user_id: string; share_minor: bigint }[];
};

const splitsJson = (splits: { user_id: string; share_minor: bigint | string }[]) =>
  splits.map(s => ({ user_id: s.user_id, share_minor: Number(s.share_minor) }));

export const updateExpense = (expenseId: string, expectedVersion: number, e: ExpenseEdit, key: string) =>
  rpc<Expense>('update_expense', {
    p_expense_id: expenseId,
    p_expected_version: expectedVersion,
    p_title: e.title,
    p_notes: e.notes,
    p_amount_minor: Number(e.amount_minor),
    p_paid_by: e.paid_by,
    p_expense_date: e.expense_date,
    p_splits: splitsJson(e.splits),
    p_idempotency_key: key,
  });

export const voidExpense = (expenseId: string, reason: string | null, key: string) =>
  rpc<Expense>('void_expense', { p_expense_id: expenseId, p_reason: reason, p_idempotency_key: key });

export const reverseSettlement = (settlementId: string, reason: string | null, key: string) =>
  rpc<Settlement>('reverse_settlement', {
    p_settlement_id: settlementId,
    p_reason: reason,
    p_idempotency_key: key,
  });

/** Outbox sender: the only path for creating expenses and settlements. */
export async function sendCommand(cmd: OutboxCommand, key: string): Promise<unknown> {
  if (cmd.operation === 'create_expense') {
    const p = cmd.payload;
    return rpc('create_expense', {
      p_group_id: p.group_id,
      p_title: p.title,
      p_notes: p.notes,
      p_amount_minor: Number(p.amount_minor),
      p_currency: p.currency,
      p_paid_by: p.paid_by,
      p_expense_date: p.expense_date,
      p_splits: splitsJson(p.splits),
      p_idempotency_key: key,
    });
  }
  const p = cmd.payload;
  return rpc('record_settlement', {
    p_group_id: p.group_id,
    p_from_user_id: p.from_user_id,
    p_to_user_id: p.to_user_id,
    p_amount_minor: Number(p.amount_minor),
    p_currency: p.currency,
    p_settled_at: p.settled_at,
    p_idempotency_key: key,
  });
}
