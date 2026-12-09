// Spending summaries for the Insights screen. Pure functions over expenses the
// server returned; integer minor units throughout. Amounts in other currencies
// are brought into the viewer's currency by a converter passed in (display
// only; nothing here changes what was recorded).
import { toMinor } from './money';
import { monthShort } from '../i18n/t';

export type InsightInput = {
  id?: string;
  group_id: string;
  title?: string;
  paid_by: string;
  amount_minor: number | string;
  currency: string;
  expense_date: string; // YYYY-MM-DD
  splits: { user_id: string; share_minor: number | string }[];
  /** Null or missing counts as "other". */
  category?: string | null;
};

/** Turns minor units of a currency into the viewer's currency, or null if it can't. */
export type Convert = (minor: bigint, currency: string) => bigint | null;

export type MonthBucket = { key: string; label: string; share: bigint };
export type GroupBucket = { groupId: string; share: bigint };
export type CategoryBucket = { category: string; share: bigint };
export type TopExpense = { id: string; groupId: string; title: string; date: string; share: bigint; amount: bigint; currency: string };

export type Insights = {
  /** Your share of everything in the range, in the viewer's currency. */
  share: bigint;
  /** What you paid up front for those expenses. */
  paid: bigint;
  count: number;
  months: MonthBucket[];
  groups: GroupBucket[];
  /** Your share by category, biggest first. */
  categories: CategoryBucket[];
  /** Average share per month over the range. */
  monthlyAverage: bigint;
  thisMonth: bigint;
  lastMonth: bigint;
  /** Whole-percent change from last month to this month; null when last month was zero. */
  change: number | null;
  /** Average of your share per expense. */
  perExpense: bigint;
  /** 0 = Sunday. Null with no spending. */
  busiestWeekday: number | null;
  weekdays: bigint[];
  top: TopExpense[];
  /** Currencies left out because no exchange rate was available. */
  skipped: string[];
  /** True when any amount was converted from another currency. */
  converted: boolean;
};

export const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

const pad = (n: number) => String(n).padStart(2, '0');

/** First day of the month `months - 1` months before `now`, as YYYY-MM-DD. */
export function rangeStart(months: number, now = new Date()): string {
  const d = new Date(now.getFullYear(), now.getMonth() - (months - 1), 1);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-01`;
}

const byShareDesc = <T extends { share: bigint }>(a: T, b: T) => (b.share > a.share ? 1 : b.share < a.share ? -1 : 0);

/**
 * Your spending over the last `months` months, every currency brought into the
 * viewer's currency with `convert`. Expenses in a currency that can't be
 * converted are left out and reported in `skipped`.
 */
export function analyze(rows: InsightInput[], me: string, months: number, convert: Convert, home: string, now = new Date()): Insights {
  const start = rangeStart(months, now);
  const buckets: MonthBucket[] = [];
  for (let i = months - 1; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    buckets.push({ key: `${d.getFullYear()}-${pad(d.getMonth() + 1)}`, label: monthShort(d.getMonth()), share: 0n });
  }
  const prev = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  const prevKey = `${prev.getFullYear()}-${pad(prev.getMonth() + 1)}`;
  const byKey = new Map(buckets.map(b => [b.key, b]));
  const byGroup = new Map<string, bigint>();
  const byCategory = new Map<string, bigint>();
  const weekdays = [0n, 0n, 0n, 0n, 0n, 0n, 0n];
  const skipped = new Set<string>();
  const top: TopExpense[] = [];
  let share = 0n;
  let paid = 0n;
  let count = 0;
  let lastMonth = 0n;
  let converted = false;
  for (const r of rows) {
    const ym = r.expense_date.slice(0, 7);
    const inRange = r.expense_date >= start;
    if (!inRange && ym !== prevKey) {
      continue;
    }
    const mineRaw = r.splits.filter(s => s.user_id === me).reduce((a, s) => a + toMinor(s.share_minor), 0n);
    const iPaid = r.paid_by === me;
    if (mineRaw === 0n && !iPaid) {
      continue;
    }
    const mine = convert(mineRaw, r.currency);
    const paidHere = iPaid ? convert(toMinor(r.amount_minor), r.currency) : 0n;
    if (mine === null || paidHere === null) {
      skipped.add(r.currency);
      continue;
    }
    if (r.currency !== home) {
      converted = true;
    }
    if (ym === prevKey) {
      lastMonth += mine;
    }
    if (!inRange) {
      continue;
    }
    count += 1;
    share += mine;
    paid += paidHere;
    const b = byKey.get(ym);
    if (b) {
      b.share += mine;
    }
    byGroup.set(r.group_id, (byGroup.get(r.group_id) ?? 0n) + mine);
    const cat = r.category ?? 'other';
    byCategory.set(cat, (byCategory.get(cat) ?? 0n) + mine);
    const [y, m, d] = r.expense_date.split('-').map(Number);
    weekdays[new Date(y, m - 1, d).getDay()] += mine;
    if (mine > 0n) {
      top.push({
        id: r.id ?? `${r.group_id}-${r.expense_date}-${top.length}`,
        groupId: r.group_id,
        title: r.title ?? 'Expense',
        date: r.expense_date,
        share: mine,
        amount: toMinor(r.amount_minor),
        currency: r.currency,
      });
    }
  }
  const groups = [...byGroup.entries()]
    .filter(([, v]) => v > 0n)
    .map(([groupId, v]) => ({ groupId, share: v }))
    .sort(byShareDesc);
  const categories = [...byCategory.entries()]
    .filter(([, v]) => v > 0n)
    .map(([category, v]) => ({ category, share: v }))
    .sort(byShareDesc);
  const thisMonth = buckets[buckets.length - 1]?.share ?? 0n;
  const busiest = weekdays.reduce((best, v, i) => (v > 0n && (best === null || v > weekdays[best]) ? i : best), null as number | null);
  return {
    share,
    paid,
    count,
    months: buckets,
    groups,
    categories,
    monthlyAverage: share / BigInt(Math.max(months, 1)),
    thisMonth,
    lastMonth,
    change: lastMonth === 0n ? null : Number(((thisMonth - lastMonth) * 100n) / lastMonth),
    perExpense: count ? share / BigInt(count) : 0n,
    busiestWeekday: busiest,
    weekdays,
    top: top.sort(byShareDesc).slice(0, 3),
    skipped: [...skipped].sort(),
    converted,
  };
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


export type PayerBucket = { userId: string; share: bigint };
export type CurrencyTotal = { currency: string; total: bigint; count: number };
export type GroupInsights = {
  currency: string;
  /** Everything the group spent in the range, in `currency` only. */
  total: bigint;
  count: number;
  months: MonthBucket[];
  monthlyAverage: bigint;
  categories: CategoryBucket[];
  /** Who paid, biggest first. */
  payers: PayerBucket[];
  top: TopExpense[];
};

const inGroupRange = (r: InsightInput, groupId: string, start: string) => r.group_id === groupId && r.expense_date >= start;

/**
 * What one group spent in each currency over the last `months` months. Amounts
 * in different currencies are never added together: each gets its own total.
 * Most-used currency first.
 */
export function groupCurrencies(rows: InsightInput[], groupId: string, months: number, now = new Date()): CurrencyTotal[] {
  const start = rangeStart(months, now);
  const by = new Map<string, CurrencyTotal>();
  for (const r of rows) {
    if (!inGroupRange(r, groupId, start)) {
      continue;
    }
    const c = by.get(r.currency) ?? { currency: r.currency, total: 0n, count: 0 };
    c.total += toMinor(r.amount_minor);
    c.count += 1;
    by.set(r.currency, c);
  }
  return [...by.values()].sort((a, b) => b.count - a.count || a.currency.localeCompare(b.currency));
}

/**
 * What one group spent over the last `months` months in one currency (whole
 * expenses, not the viewer's share). Expenses in other currencies are left out,
 * not converted, so every figure is exact.
 */
export function analyzeGroup(rows: InsightInput[], groupId: string, months: number, currency: string, now = new Date()): GroupInsights {
  const start = rangeStart(months, now);
  const buckets: MonthBucket[] = [];
  for (let i = months - 1; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    buckets.push({ key: `${d.getFullYear()}-${pad(d.getMonth() + 1)}`, label: monthShort(d.getMonth()), share: 0n });
  }
  const byKey = new Map(buckets.map(b => [b.key, b]));
  const byCategory = new Map<string, bigint>();
  const byPayer = new Map<string, bigint>();
  const top: TopExpense[] = [];
  let total = 0n;
  let count = 0;
  for (const r of rows) {
    if (!inGroupRange(r, groupId, start) || r.currency !== currency) {
      continue;
    }
    const v = toMinor(r.amount_minor);
    count += 1;
    total += v;
    const b = byKey.get(r.expense_date.slice(0, 7));
    if (b) {
      b.share += v;
    }
    const cat = r.category ?? 'other';
    byCategory.set(cat, (byCategory.get(cat) ?? 0n) + v);
    byPayer.set(r.paid_by, (byPayer.get(r.paid_by) ?? 0n) + v);
    top.push({
      id: r.id ?? `${r.group_id}-${r.expense_date}-${top.length}`,
      groupId: r.group_id,
      title: r.title ?? 'Expense',
      date: r.expense_date,
      share: v,
      amount: v,
      currency: r.currency,
    });
  }
  const ranked = <K extends string>(m: Map<string, bigint>, key: K) =>
    [...m.entries()].filter(([, v]) => v > 0n).map(([k, v]) => ({ [key]: k, share: v }) as Record<K, string> & { share: bigint }).sort(byShareDesc);
  return {
    currency,
    total,
    count,
    months: buckets,
    monthlyAverage: total / BigInt(Math.max(months, 1)),
    categories: ranked(byCategory, 'category'),
    payers: ranked(byPayer, 'userId'),
    top: top.sort(byShareDesc).slice(0, 5),
  };
}
