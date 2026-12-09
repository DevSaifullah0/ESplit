// Typed access to Supabase. Reads use RLS-protected tables; every write goes
// through an RPC. All failures surface as AppError with a stable code.
import { toAppError } from '../domain/errors';
import type { OutboxCommand } from '../sync/outbox';
import { uuid } from '../state/ids';
import { supabase } from './supabase';

export type Profile = {
  id: string;
  display_name: string;
  default_currency: string;
  /** Own photo: object path in the private "avatars" bucket, and a signed link added on fetch. */
  avatar_path?: string | null;
  avatar_url?: string | null;
};
export type Group = {
  id: string;
  name: string;
  description: string | null;
  created_by: string;
  base_currency: string;
  created_at: string;
  archived_at: string | null;
  /** Appearance (cosmetic): palette key, emoji, photo object path. */
  color?: GroupColor | null;
  emoji?: string | null;
  photo_path?: string | null;
  /** Short-lived signed link to the photo, added on fetch. */
  photo_url?: string | null;
};
export type GroupColor = 'emerald' | 'mint' | 'ocean' | 'indigo' | 'berry' | 'coral' | 'amber' | 'slate';
export type Member = {
  id: string;
  group_id: string;
  user_id: string;
  role: 'admin' | 'member';
  status: 'active' | 'invited' | 'left';
  joined_at: string | null;
  profile: { id: string; display_name: string; avatar_path?: string | null; avatar_url?: string | null } | null;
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
  /** One of CATEGORIES (src/domain/categories.ts), or null. */
  category?: string | null;
  /** Receipt photo: object path in the private "receipts" bucket. */
  receipt_path?: string | null;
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
  /** The newest EXPENSE_PAGE expenses (plus one requested older expense, if any). */
  expenses: Expense[];
  /** True when older expenses exist beyond `expenses`; load them with fetchGroupExpenses. */
  moreExpenses: boolean;
  /** Every live expense's amount, for totals that must not depend on paging. */
  /** Spent per currency over all live expenses (one row per currency; not limited by the history window). */
  expenseAmounts: { amount_minor: number; currency: string }[];
  settlements: Settlement[];
  balances: Balance[];
};

/** Expenses per page in a group's list. */
export const EXPENSE_PAGE = 25;
/** Activity events per page. */
export const ACTIVITY_PAGE = 30;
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
  const p = await run<Profile>(
    supabase().from('profiles').select('id, display_name, default_currency, avatar_path').eq('id', userId).single(),
  );
  const [url] = await signedUrls(AVATARS, [p.avatar_path]);
  return { ...p, avatar_url: url };
}

const AVATARS = 'avatars';
const PHOTO_LINK_SECONDS = 60 * 60 * 24 * 7;

/** Signed links for private photos, in order (null where there's no photo or signing failed). */
async function signedUrls(bucket: string, paths: (string | null | undefined)[]): Promise<(string | null)[]> {
  const wanted = paths.filter((p): p is string => !!p);
  if (!wanted.length) {
    return paths.map(() => null);
  }
  try {
    const { data } = await supabase().storage.from(bucket).createSignedUrls(wanted, PHOTO_LINK_SECONDS);
    const urls = new Map((data ?? []).filter(d => d.path && d.signedUrl).map(d => [d.path as string, d.signedUrl]));
    return paths.map(p => (p ? urls.get(p) ?? null : null));
  } catch {
    return paths.map(() => null);
  }
}

const PHOTOS = 'group-photos';

/** Adds a signed photo link to groups that have a photo. A failure only drops the photos. */
async function withPhotoUrls<T extends Group>(groups: T[]): Promise<T[]> {
  if (!groups.some(g => g.photo_path)) {
    return groups;
  }
  const urls = await signedUrls(PHOTOS, groups.map(g => g.photo_path));
  return groups.map((g, i) => ({ ...g, photo_url: urls[i] }));
}

export async function fetchGroups(): Promise<GroupSummary[]> {
  const [groups, balances] = await Promise.all([
    run<Group[]>(supabase().from('groups').select('*').order('created_at', { ascending: false })),
    rpc<{ group_id: string; currency: string; net_minor: number }[]>('get_my_group_balances'),
  ]);
  const withPhotos = await withPhotoUrls(groups);
  return withPhotos.map(g => ({
    ...g,
    my_balances: balances.filter(b => b.group_id === g.id).map(({ currency, net_minor }) => ({ currency, net_minor })),
  }));
}

/**
 * Balances of every group where you aren't settled, with member names: what
 * Insights needs to show who pays you and whom you pay.
 */
export async function fetchOpenBalances(): Promise<
  { groupId: string; groupName: string; balances: Balance[]; names: Record<string, string> }[]
> {
  const mine = await rpc<{ group_id: string; net_minor: number }[]>('get_my_group_balances');
  const ids = [...new Set(mine.filter(b => Number(b.net_minor) !== 0).map(b => b.group_id))];
  if (!ids.length) {
    return [];
  }
  const db = supabase();
  const [groups, members, balances] = await Promise.all([
    run<{ id: string; name: string }[]>(db.from('groups').select('id, name').in('id', ids)),
    run<{ group_id: string; user_id: string; profile: { display_name: string } | null }[]>(
      db.from('group_members').select('group_id, user_id, profile:profiles(display_name)').in('group_id', ids),
    ),
    Promise.all(ids.map(id => rpc<Balance[]>('get_group_balances', { p_group_id: id }))),
  ]);
  const names: Record<string, string> = {};
  members.forEach(m => {
    names[m.user_id] = m.profile?.display_name ?? 'Deleted user';
  });
  return ids.map((id, i) => ({ groupId: id, groupName: groups.find(g => g.id === id)?.name ?? 'Group', balances: balances[i], names }));
}

const expensePage = (groupId: string, from: number) =>
  run<Expense[]>(
    supabase()
      .from('expenses')
      .select('*, splits:expense_splits(user_id, share_minor)')
      .eq('group_id', groupId)
      .order('expense_date', { ascending: false })
      .order('created_at', { ascending: false })
      .order('id', { ascending: false })
      .range(from, from + EXPENSE_PAGE),
  );

/** One page of a group's expenses, newest first, starting at row `from`. */
export async function fetchGroupExpenses(groupId: string, from: number): Promise<{ expenses: Expense[]; more: boolean }> {
  const rows = await expensePage(groupId, from);
  // One extra row is requested only to learn whether another page exists.
  return { expenses: rows.slice(0, EXPENSE_PAGE), more: rows.length > EXPENSE_PAGE };
}

/**
 * Everything a group screen needs. `withExpenseId` makes sure that expense is
 * included even when it's older than the first page (opening it from Activity).
 */
export async function fetchGroupBundle(groupId: string, withExpenseId?: string): Promise<GroupBundle> {
  const db = supabase();
  const [group, members, firstPage, expenseAmounts, settlements, balances] = await Promise.all([
    run<Group>(db.from('groups').select('*').eq('id', groupId).single()),
    run<Member[]>(
      db
        .from('group_members')
        .select('id, group_id, user_id, role, status, joined_at, profile:profiles(id, display_name, avatar_path)')
        .eq('group_id', groupId),
    ),
    fetchGroupExpenses(groupId, 0),
    // Totals per currency over every live expense, from the server: a free plan
    // reads recent history only, but totals always count everything.
    rpc<{ currency: string; spent_minor: number }[]>('get_group_spent', { p_group_id: groupId }).then(rows =>
      rows.map(r => ({ amount_minor: r.spent_minor, currency: r.currency })),
    ),
    run<Settlement[]>(
      db.from('settlements').select('*').eq('group_id', groupId).order('settled_at', { ascending: false }).limit(500),
    ),
    rpc<Balance[]>('get_group_balances', { p_group_id: groupId }),
  ]);
  const expenses = firstPage.expenses;
  if (withExpenseId && !expenses.some(e => e.id === withExpenseId)) {
    const extra = await run<Expense[]>(
      db.from('expenses').select('*, splits:expense_splits(user_id, share_minor)').eq('group_id', groupId).eq('id', withExpenseId),
    );
    expenses.push(...extra);
  }
  const [[groupWithPhoto], memberPhotos] = await Promise.all([withPhotoUrls([group]), signedUrls(AVATARS, members.map(m => m.profile?.avatar_path))]);
  const membersWithPhotos = members.map((m, i) => (m.profile && memberPhotos[i] ? { ...m, profile: { ...m.profile, avatar_url: memberPhotos[i] } } : m));
  return { group: groupWithPhoto, members: membersWithPhotos, expenses, moreExpenses: firstPage.more, expenseAmounts, settlements, balances };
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

/**
 * One page of activity, newest first. Pass the last event of the previous page
 * as `after` to get the next one; (created_at, id) keeps the order stable when
 * several events share a timestamp.
 */
export async function fetchActivity(
  after?: Pick<ActivityEvent, 'created_at' | 'id'>,
): Promise<{ events: ActivityEvent[]; names: Record<string, string>; more: boolean }> {
  let q = supabase()
    .from('audit_events')
    .select('*, group:groups(name)')
    .order('created_at', { ascending: false })
    .order('id', { ascending: false })
    .limit(ACTIVITY_PAGE + 1);
  if (after) {
    // Timestamps contain ':' and '.', which PostgREST filters treat as syntax, so quote them.
    const at = `"${after.created_at}"`;
    q = q.or(`created_at.lt.${at},and(created_at.eq.${at},id.lt.${after.id})`);
  }
  const [rows, profiles] = await Promise.all([
    run<ActivityEvent[]>(q),
    run<{ id: string; display_name: string }[]>(supabase().from('profiles').select('id, display_name')),
  ]);
  return {
    events: rows.slice(0, ACTIVITY_PAGE),
    names: Object.fromEntries(profiles.map(p => [p.id, p.display_name])),
    more: rows.length > ACTIVITY_PAGE,
  };
}

export type InsightExpense = Pick<Expense, 'id' | 'group_id' | 'title' | 'paid_by' | 'amount_minor' | 'currency' | 'expense_date' | 'splits' | 'category'>;

/** Live (not voided) expenses since a date across every group you can read. */
export async function fetchInsightExpenses(sinceDate: string): Promise<InsightExpense[]> {
  return run<InsightExpense[]>(
    supabase()
      .from('expenses')
      .select('id, group_id, title, paid_by, amount_minor, currency, expense_date, category, splits:expense_splits(user_id, share_minor)')
      .is('deleted_at', null)
      .gte('expense_date', sinceDate)
      .order('expense_date', { ascending: false })
      .limit(2000),
  );
}

/** One group's expenses since a date, for Group insights. The server returns only what the reader's plan allows. */
export async function fetchGroupInsightExpenses(groupId: string, sinceDate: string): Promise<InsightExpense[]> {
  return run<InsightExpense[]>(
    supabase()
      .from('expenses')
      .select('id, group_id, title, paid_by, amount_minor, currency, expense_date, category, splits:expense_splits(user_id, share_minor)')
      .eq('group_id', groupId)
      .is('deleted_at', null)
      .gte('expense_date', sinceDate)
      .order('expense_date', { ascending: false })
      .limit(5000),
  );
}

// ---------------------------------------------------------------- writes

export const updateProfile = (userId: string, fields: { display_name?: string; default_currency?: string; avatar_path?: string | null }) =>
  run(supabase().from('profiles').update(fields).eq('id', userId));

/** Uploads a JPEG (base64) as the signed-in person's new photo; returns its object path. */
export const uploadAvatar = (userId: string, jpegBase64: string) => uploadJpeg(AVATARS, userId, jpegBase64);
/** Best-effort removal of a profile photo that's no longer used. */
export const removeAvatar = (path: string) => removeObject(AVATARS, path);

// ---------------------------------------------------------------- contacts

export type MyPhone = { country_code: string; phone_e164: string };

export const getMyPhone = () => rpc<MyPhone | null>('get_my_phone');
/** An empty number removes it. */
export const setMyPhone = (countryCode: string, phoneE164: string) =>
  rpc('set_my_phone', { p_country_code: countryCode, p_phone_e164: phoneE164 });

const MATCH_BATCH = 2000;
/** Which of these number hashes belong to someone on ESplit. */
export async function matchContacts(hashes: string[]): Promise<Set<string>> {
  const found = new Set<string>();
  for (let i = 0; i < hashes.length; i += MATCH_BATCH) {
    const hits = await rpc<string[]>('match_contacts', { p_hashes: hashes.slice(i, i + MATCH_BATCH) });
    hits.forEach(h => found.add(h));
  }
  return found;
}

/** A contact on ESplit, as seen from one group. `name` is null when several accounts claim the number. */
export type ContactMatch = { hash: string; name: string | null; ambiguous: boolean; in_group: boolean };

export async function contactMatches(groupId: string, hashes: string[]): Promise<Map<string, ContactMatch>> {
  const found = new Map<string, ContactMatch>();
  for (let i = 0; i < hashes.length; i += MATCH_BATCH) {
    const hits = await rpc<ContactMatch[]>('contact_matches', { p_group_id: groupId, p_hashes: hashes.slice(i, i + MATCH_BATCH) });
    hits.forEach(h => found.set(h.hash, h));
  }
  return found;
}

/** Adds these contacts (by number hash) to the group; returns the user ids added. */
export const addContactsToGroup = (groupId: string, hashes: string[]) =>
  rpc<{ added: string[] }>('add_contacts_to_group', { p_group_id: groupId, p_hashes: hashes });

export const createGroup = (name: string, description: string | null, currency: string, key: string) =>
  rpc<Group>('create_group', {
    p_name: name,
    p_description: description,
    p_base_currency: currency,
    p_idempotency_key: key,
  });

export const setGroupAppearance = (groupId: string, color: GroupColor | null, emoji: string | null, photoPath: string | null) =>
  rpc<Group>('set_group_appearance', { p_group_id: groupId, p_color: color, p_emoji: emoji, p_photo_path: photoPath });

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
export function base64ToBytes(b64: string): Uint8Array {
  const clean = b64.replace(/[^A-Za-z0-9+/]/g, '');
  const out = new Uint8Array(Math.floor((clean.length * 3) / 4));
  let o = 0;
  for (let i = 0; i < clean.length; i += 4) {
    const n = (B64.indexOf(clean[i]) << 18) | (B64.indexOf(clean[i + 1]) << 12) | ((B64.indexOf(clean[i + 2]) & 63) << 6) | (B64.indexOf(clean[i + 3]) & 63);
    out[o++] = (n >> 16) & 255;
    if (clean[i + 2] !== undefined) {
      out[o++] = (n >> 8) & 255;
    }
    if (clean[i + 3] !== undefined) {
      out[o++] = n & 255;
    }
  }
  return out.subarray(0, o);
}

/** Uploads a JPEG (base64) as a new photo for the group; returns its object path. Admins only (storage policy). */
export const uploadGroupPhoto = (groupId: string, jpegBase64: string) => uploadJpeg(PHOTOS, groupId, jpegBase64);

/** Best-effort removal of a photo that's no longer used. */
export const removeGroupPhoto = (path: string) => removeObject(PHOTOS, path);

const RECEIPTS = 'receipts';

/** Uploads a receipt photo for an expense in this group; returns its object path. Members only (storage policy). */
export const uploadReceipt = (groupId: string, jpegBase64: string) => uploadJpeg(RECEIPTS, groupId, jpegBase64);

/** A short-lived link to a receipt photo, or null. */
export async function receiptUrl(path: string): Promise<string | null> {
  const [url] = await signedUrls(RECEIPTS, [path]);
  return url;
}

async function uploadJpeg(bucket: string, folder: string, jpegBase64: string): Promise<string> {
  const path = `${folder}/${uuid()}.jpg`;
  const { error } = await supabase().storage.from(bucket).upload(path, base64ToBytes(jpegBase64), { contentType: 'image/jpeg', upsert: false });
  if (error) {
    throw toAppError(error);
  }
  return path;
}

async function removeObject(bucket: string, path: string): Promise<void> {
  await supabase().storage.from(bucket).remove([path]).catch(() => undefined);
}

export const updateGroup = (groupId: string, name: string, description: string | null, currency: string) =>
  rpc<Group>('update_group', {
    p_group_id: groupId,
    p_name: name,
    p_description: description,
    p_base_currency: currency,
  });

export const archiveGroup = (groupId: string) => rpc('archive_group', { p_group_id: groupId });
export const unarchiveGroup = (groupId: string) => rpc('unarchive_group', { p_group_id: groupId });
export const createInvite = (groupId: string) => rpc<Invite>('create_group_invite', { p_group_id: groupId });
export const revokeInvite = (inviteId: string) => rpc('revoke_group_invite', { p_invite_id: inviteId });
export const previewInvite = (token: string) =>
  rpc<{ group_id: string; name: string; base_currency: string; member_count: number }>('preview_invite', {
    p_token: token,
  });
export const joinGroup = (token: string) => rpc<{ group_id: string }>('join_group', { p_token: token });
export const leaveGroup = (groupId: string) => rpc('leave_group', { p_group_id: groupId });

export const registerPushToken = (token: string, platform: 'android' | 'ios') =>
  rpc<void>('register_push_token', { p_token: token, p_platform: platform });
export const unregisterPushToken = (token: string) => rpc<void>('unregister_push_token', { p_token: token });

/** Which pushes this account wants (both on by default), and its muted groups. */
export type NotificationPrefs = { expenses: boolean; settlements: boolean; muted_groups: string[] };
export const getNotificationPrefs = () => rpc<NotificationPrefs>('get_notification_prefs');
export const setNotificationPrefs = (expenses: boolean, settlements: boolean) =>
  rpc<void>('set_notification_prefs', { p_expenses: expenses, p_settlements: settlements });
export const setGroupMuted = (groupId: string, muted: boolean) => rpc<void>('set_group_muted', { p_group_id: groupId, p_muted: muted });

/** Removes the login and personal details; shared history keeps a "Deleted user" entry. */
export const deleteMyAccount = () => rpc<void>('delete_my_account');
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
  category: string | null;
  receipt_path: string | null;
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
    p_category: e.category,
    p_receipt_path: e.receipt_path,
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
      // Older queued commands have neither; the server treats missing as none.
      ...(p.category ? { p_category: p.category } : {}),
      ...(p.receipt_path ? { p_receipt_path: p.receipt_path } : {}),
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
