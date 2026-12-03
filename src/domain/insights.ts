// Spending summaries for the Insights screen. Pure functions over expenses the
// server returned; integer minor units throughout, one currency at a time.
import { toMinor } from './money';

export type InsightInput = {
  group_id: string;
  paid_by: string;
  amount_minor: number | string;
  currency: string;
  expense_date: string; // YYYY-MM-DD
  splits: { user_id: string; share_minor: number | string }[];
};

export type MonthBucket = { key: string; label: string; share: bigint };
export type GroupBucket = { groupId: string; share: bigint };
export type Insights = {
  share: bigint;
  paid: bigint;
  count: number;
  months: MonthBucket[];
  groups: GroupBucket[];
};

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const pad = (n: number) => String(n).padStart(2, '0');

/** First day of the month `months - 1` months before `now`, as YYYY-MM-DD. */
export function rangeStart(months: number, now = new Date()): string {
  const d = new Date(now.getFullYear(), now.getMonth() - (months - 1), 1);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-01`;
}

/** Currencies present, most-used first. */
export function currenciesOf(rows: InsightInput[]): string[] {
  const n = new Map<string, number>();
  rows.forEach(r => n.set(r.currency, (n.get(r.currency) ?? 0) + 1));
  return [...n.entries()].sort((a, b) => b[1] - a[1]).map(([c]) => c);
}

export function summarize(rows: InsightInput[], me: string, currency: string, months: number, now = new Date()): Insights {
  const start = rangeStart(months, now);
  const buckets: MonthBucket[] = [];
  for (let i = months - 1; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    buckets.push({ key: `${d.getFullYear()}-${pad(d.getMonth() + 1)}`, label: MONTHS[d.getMonth()], share: 0n });
  }
  const byKey = new Map(buckets.map(b => [b.key, b]));
  const byGroup = new Map<string, bigint>();
  let share = 0n;
  let paid = 0n;
  let count = 0;
  for (const r of rows) {
    if (r.currency !== currency || r.expense_date < start) {
      continue;
    }
    const mine = r.splits.filter(s => s.user_id === me).reduce((a, s) => a + toMinor(s.share_minor), 0n);
    const iPaid = r.paid_by === me;
    if (mine === 0n && !iPaid) {
      continue;
    }
    count += 1;
    share += mine;
    if (iPaid) {
      paid += toMinor(r.amount_minor);
    }
    const b = byKey.get(r.expense_date.slice(0, 7));
    if (b) {
      b.share += mine;
    }
    byGroup.set(r.group_id, (byGroup.get(r.group_id) ?? 0n) + mine);
  }
  const groups = [...byGroup.entries()]
    .filter(([, v]) => v > 0n)
    .map(([groupId, v]) => ({ groupId, share: v }))
    .sort((a, b) => (b.share > a.share ? 1 : b.share < a.share ? -1 : 0));
  return { share, paid, count, months: buckets, groups };
}

/** The slice of a group summary the home totals need. */
export type BalanceGroup = { archived_at: string | null; my_balances: { currency: string; net_minor: number | string }[] };

export type Totals = { currency: string; owed: bigint; owe: bigint };

/** Per-currency totals of what you're owed and what you owe across active groups. */
export function totalsByCurrency(groups: BalanceGroup[]): Totals[] {
  const map = new Map<string, Totals>();
  for (const g of groups) {
    if (g.archived_at) {
      continue;
    }
    for (const b of g.my_balances) {
      const t = map.get(b.currency) ?? { currency: b.currency, owed: 0n, owe: 0n };
      const net = toMinor(b.net_minor);
      if (net > 0n) {
        t.owed += net;
      } else {
        t.owe -= net;
      }
      map.set(b.currency, t);
    }
  }
  const abs = (t: Totals) => t.owed + t.owe;
  return [...map.values()].sort((a, b) => (abs(b) > abs(a) ? 1 : abs(b) < abs(a) ? -1 : 0));
}

