/// <reference types="node" />
import { readFileSync, readdirSync } from 'fs';
import { join } from 'path';
import { CURRENCIES, currencySymbol, getCurrency } from '../src/domain/currencies';
import { formatMinor, formatMoney, MAX_MINOR, minorToInput, parseAmount, toMinor } from '../src/domain/money';
import { checkCustomSplit, equalSplit, myPosition } from '../src/domain/split';
import { applySettlement, myTransfers, suggestTransfers } from '../src/domain/settle';
import { groupSummaryText, reminderText } from '../src/domain/summary';
import { inviteCodeFromUrl, inviteLink } from '../src/domain/invite';
import { AppError, toAppError } from '../src/domain/errors';
import { monthGrid } from '../src/domain/calendar';

const A = 'aaaaaaaa-0000-0000-0000-000000000001';
const B = 'bbbbbbbb-0000-0000-0000-000000000002';
const C = 'cccccccc-0000-0000-0000-000000000003';
const D = 'dddddddd-0000-0000-0000-000000000004';
const sum = (xs: { share_minor: bigint }[]) => xs.reduce((a, x) => a + x.share_minor, 0n);

describe('equal split', () => {
  it('100 among 3 -> 34/33/33, remainder to stable-first ids', () => {
    // UI order must not matter
    const s = equalSplit(100n, [C, A, B]);
    expect(s).toEqual([
      { user_id: A, share_minor: 34n },
      { user_id: B, share_minor: 33n },
      { user_id: C, share_minor: 33n },
    ]);
    expect(sum(s)).toBe(100n);
  });

  it('1 among 4 -> one person pays 1, sum exact', () => {
    const s = equalSplit(1n, [D, C, B, A]);
    expect(s.map(x => x.share_minor)).toEqual([1n, 0n, 0n, 0n]);
    expect(s[0].user_id).toBe(A);
    expect(sum(s)).toBe(1n);
  });

  it('always sums exactly for many totals and group sizes', () => {
    const ids = Array.from({ length: 13 }, (_, i) => `${i.toString(16).padStart(8, '0')}-0000-0000-0000-000000000000`);
    for (let n = 1; n <= ids.length; n++) {
      for (const total of [1n, 2n, 7n, 99n, 100n, 101n, 12345n, MAX_MINOR]) {
        const s = equalSplit(total, ids.slice(0, n));
        expect(sum(s)).toBe(total);
        const max = s.reduce((m, x) => (x.share_minor > m ? x.share_minor : m), 0n);
        const min = s.reduce((m, x) => (x.share_minor < m ? x.share_minor : m), total);
        expect(max - min <= 1n).toBe(true);
      }
    }
  });

  it('de-duplicates participants and rejects empty / non-positive', () => {
    expect(equalSplit(10n, [A, A.toUpperCase(), B])).toHaveLength(2);
    expect(() => equalSplit(10n, [])).toThrow();
    expect(() => equalSplit(0n, [A])).toThrow();
  });
});

describe('custom split', () => {
  it('accepts exact totals, including payer excluded and zero shares', () => {
    expect(checkCustomSplit(100n, [{ user_id: B, share_minor: 100n }, { user_id: C, share_minor: 0n }])).toEqual({ ok: true });
  });
  it('rejects one unit short and one unit over without adjusting', () => {
    expect(checkCustomSplit(100n, [{ user_id: A, share_minor: 50n }, { user_id: B, share_minor: 49n }]))
      .toEqual({ ok: false, reason: 'TOTAL_MISMATCH', difference: 1n });
    expect(checkCustomSplit(100n, [{ user_id: A, share_minor: 50n }, { user_id: B, share_minor: 51n }]))
      .toEqual({ ok: false, reason: 'TOTAL_MISMATCH', difference: -1n });
  });
  it('rejects empty and negative shares', () => {
    expect(checkCustomSplit(1n, []).ok).toBe(false);
    expect(checkCustomSplit(0n, [{ user_id: A, share_minor: -1n }, { user_id: B, share_minor: 1n }]))
      .toMatchObject({ ok: false, reason: 'NEGATIVE' });
  });
});

describe('money', () => {
  it('parses by currency exponent without rounding', () => {
    expect(parseAmount('12.34', 2)).toBe(1234n);
    expect(parseAmount('1,234.5', 2)).toBe(123450n);
    expect(parseAmount('.5', 2)).toBe(50n);
    expect(parseAmount('12.', 2)).toBe(1200n);
    expect(parseAmount('12.345', 2)).toBeNull(); // would need rounding
    expect(parseAmount('1.234', 3)).toBe(1234n); // KWD
    expect(parseAmount('500', 0)).toBe(500n); // JPY
    expect(parseAmount('500.5', 0)).toBeNull();
    for (const bad of ['', '-1', 'abc', '1.2.3', '1e5', '0x10']) {
      expect(parseAmount(bad, 2)).toBeNull();
    }
  });
  it('rejects amounts above the server limit', () => {
    expect(parseAmount('9999999999999.99', 2)).toBe(999999999999999n);
    expect(parseAmount('10000000000000.00', 2)).toBeNull();
  });
  it('formats with grouping, exponent and symbol', () => {
    expect(formatMinor(123450n, 2)).toBe('1,234.50');
    expect(formatMinor(-5n, 2)).toBe('-0.05');
    expect(formatMinor(1000n, 0)).toBe('1,000');
    expect(formatMinor(1n, 3)).toBe('0.001');
    expect(formatMoney(123450n, 'PKR')).toBe('Rs 1,234.50');
    expect(formatMoney(123450n, 'USD')).toBe('$1,234.50');
    expect(formatMoney(123450n, 'INR')).toBe('₹1,234.50');
    expect(formatMoney(5000n, 'JPY')).toBe('¥5,000');
    expect(formatMoney(-250n, 'EUR')).toBe('-€2.50');
    expect(formatMoney(123450n, 'AED')).toBe('AED 1,234.50');
    expect(minorToInput(123450n, 2)).toBe('1234.50');
  });
  it('never gives two currencies the same symbol', () => {
    const seen = new Map<string, string>();
    for (const c of CURRENCIES) {
      const sym = currencySymbol(c.code);
      expect(seen.get(sym)).toBeUndefined();
      seen.set(sym, c.code);
    }
  });
  it('round-trips parse/format for every currency', () => {
    for (const c of CURRENCIES) {
      const minor = 1234567n;
      expect(parseAmount(minorToInput(minor, c.exponent), c.exponent)).toBe(minor);
    }
  });
  it('converts server numbers safely', () => {
    expect(toMinor(42)).toBe(42n);
    expect(toMinor('42')).toBe(42n);
    expect(() => toMinor(1.5)).toThrow();
  });
});

describe('currencies', () => {
  it('matches the database seed exactly', () => {
    const dir = join(__dirname, '..', 'supabase', 'migrations');
    const sql = readdirSync(dir).map((f: string) => readFileSync(join(dir, f), 'utf8')).join('\n');
    const seed = sql.slice(sql.indexOf('insert into public.currencies'), sql.indexOf(';', sql.indexOf('insert into public.currencies')));
    const db = [...seed.matchAll(/\('([A-Z]{3})',(\d)\)/g)].map(m => `${m[1]}:${m[2]}`).sort();
    const app = CURRENCIES.map(c => `${c.code}:${c.exponent}`).sort();
    expect(db.length).toBeGreaterThan(140);
    expect(app).toEqual(db);
  });
  it('looks up case-insensitively and rejects unknown codes', () => {
    expect(getCurrency('usd').exponent).toBe(2);
    expect(() => getCurrency('ZZZ')).toThrow();
  });
});

describe('balances and settlements', () => {
  // Alice paid 100 split 34/33/33 -> A +66, B -33, C -33
  const balances = [
    { user_id: A, net_minor: 66n },
    { user_id: B, net_minor: -33n },
    { user_id: C, net_minor: -33n },
  ];

  it('settlement direction: payer moves up, recipient moves down', () => {
    const after = applySettlement(balances, { from_user_id: B, to_user_id: A, amount_minor: 33n });
    expect(after).toEqual([
      { user_id: A, net_minor: 33n },
      { user_id: B, net_minor: 0n },
      { user_id: C, net_minor: -33n },
    ]);
  });

  it('overpaying flips the sign instead of being clamped', () => {
    const after = applySettlement(balances, { from_user_id: B, to_user_id: A, amount_minor: 50n });
    expect(after.find(b => b.user_id === B)?.net_minor).toBe(17n);
  });

  it('suggested transfers clear every balance deterministically', () => {
    const t = suggestTransfers(balances);
    expect(t).toEqual([
      { from_user_id: B, to_user_id: A, amount_minor: 33n },
      { from_user_id: C, to_user_id: A, amount_minor: 33n },
    ]);
    const settled = t.reduce(applySettlement, balances);
    expect(settled.every(b => b.net_minor === 0n)).toBe(true);
  });

  it('handles many-to-many and returns nothing when settled', () => {
    const bs = [
      { user_id: A, net_minor: 50n },
      { user_id: B, net_minor: 30n },
      { user_id: C, net_minor: -45n },
      { user_id: D, net_minor: -35n },
    ];
    const t = suggestTransfers(bs);
    expect(t.length).toBeLessThanOrEqual(3);
    expect(t.reduce(applySettlement, bs).every(b => b.net_minor === 0n)).toBe(true);
    expect(suggestTransfers([{ user_id: A, net_minor: 0n }])).toEqual([]);
  });
});

describe('errors', () => {
  it('maps RPC codes and classifies retryability', () => {
    const e = toAppError({ message: 'INVALID_SPLIT_TOTAL', code: 'P0001' });
    expect(e.code).toBe('INVALID_SPLIT_TOTAL');
    expect(e.permanent).toBe(true);
    expect(toAppError(new TypeError('Network request failed')).code).toBe('NETWORK');
    expect(toAppError(new TypeError('Network request failed')).permanent).toBe(false);
    expect(toAppError({ code: '42501', message: 'permission denied for table expenses' }).code).toBe('INSUFFICIENT_PERMISSION');
  });
  it('never exposes raw database messages', () => {
    const e = toAppError({ message: 'duplicate key value violates unique constraint "x"', code: '23505' });
    expect(e.code).toBe('UNKNOWN');
    expect(e.userMessage).not.toMatch(/constraint/);
    expect(new AppError('STALE_VERSION').permanent).toBe(true);
  });
});

describe('myPosition', () => {
  const shares = [
    { user_id: A, share_minor: 300n },
    { user_id: B, share_minor: 700n },
  ];
  it('payer sees what others owe them', () => {
    expect(myPosition(A, 1000n, shares, A)).toEqual({ kind: 'lent', minor: 700n });
  });
  it('a participant sees their own share', () => {
    expect(myPosition(A, 1000n, shares, B)).toEqual({ kind: 'borrowed', minor: 700n });
  });
  it('someone outside the split is not involved', () => {
    expect(myPosition(A, 1000n, shares, C)).toEqual({ kind: 'none' });
  });
  it('paying only for yourself lends nothing', () => {
    expect(myPosition(A, 300n, [{ user_id: A, share_minor: 300n }], A)).toEqual({ kind: 'paidOwn' });
  });
  it('payer excluded from the split lends the whole amount', () => {
    expect(myPosition(C, 1000n, shares, C)).toEqual({ kind: 'lent', minor: 1000n });
  });
});

describe('monthGrid', () => {
  it('starts weeks on Monday and pads to full rows', () => {
    // 1 Dec 2026 is a Tuesday.
    const weeks = monthGrid(2026, 11);
    expect(weeks[0].slice(0, 2)).toEqual([null, '2026-12-01']);
    expect(weeks.every(w => w.length === 7)).toBe(true);
    expect(weeks.flat().filter(Boolean)).toHaveLength(31);
  });
  it('handles a leap-year February', () => {
    expect(monthGrid(2028, 1).flat().filter(Boolean).pop()).toBe('2028-02-29');
  });
});

describe('myTransfers', () => {
  it('keeps only my side of each group and currency, biggest first', () => {
    const rows = myTransfers(
      [
        {
          groupId: 'g1',
          balances: [
            { user_id: 'me', currency: 'PKR', net_minor: 5000n },
            { user_id: 'ali', currency: 'PKR', net_minor: -3000n },
            { user_id: 'sara', currency: 'PKR', net_minor: -2000n },
            { user_id: 'me', currency: 'USD', net_minor: -700n },
            { user_id: 'sara', currency: 'USD', net_minor: 700n },
          ],
        },
        { groupId: 'g2', balances: [{ user_id: 'ali', currency: 'PKR', net_minor: 100n }, { user_id: 'sara', currency: 'PKR', net_minor: -100n }] },
      ],
      'me',
    );
    expect(rows).toEqual([
      { groupId: 'g1', userId: 'ali', currency: 'PKR', amount_minor: 3000n, direction: 'in' },
      { groupId: 'g1', userId: 'sara', currency: 'PKR', amount_minor: 2000n, direction: 'in' },
      { groupId: 'g1', userId: 'sara', currency: 'USD', amount_minor: 700n, direction: 'out' },
    ]);
  });
});

describe('share texts', () => {
  it('writes a reminder with the first name, amount and group', () => {
    expect(reminderText('Ali Khan', 300000n, 'PKR', 'Dosti')).toBe('Hi Ali, a quick reminder from ESplit: you owe me Rs 3,000.00 for "Dosti". Thanks!');
  });
  it('summarises balances and the transfers that settle them', () => {
    const names: Record<string, string> = { a: 'Ali', b: 'Sara', c: 'Zain' };
    const text = groupSummaryText('Trip', 'PKR', 900000n, [
      { user_id: 'a', net_minor: 500000n },
      { user_id: 'b', net_minor: -300000n },
      { user_id: 'c', net_minor: -200000n },
    ], (id: string) => names[id]);
    expect(text).toBe(
      'Trip on ESplit\nTotal spent: Rs 9,000.00\n\nAli: gets back Rs 5,000.00\nZain: owes Rs 2,000.00\nSara: owes Rs 3,000.00\n\nTo settle up:\nSara pays Ali Rs 3,000.00\nZain pays Ali Rs 2,000.00',
    );
  });
  it('says when everyone is settled', () => {
    expect(groupSummaryText('Trip', 'PKR', 0n, [{ user_id: 'a', net_minor: 0n }], () => 'Ali')).toMatch(/Everyone is settled up\.$/);
  });
});

describe('invite links', () => {
  const code = 'ab'.repeat(32);
  it('reads the code from the app scheme and the invite page', () => {
    expect(inviteCodeFromUrl(`esplit://join/${code}`)).toBe(code);
    expect(inviteCodeFromUrl(`esplit://join?code=${code}`)).toBe(code);
    expect(inviteCodeFromUrl(inviteLink(code))).toBe(code);
    expect(inviteCodeFromUrl(`https://devsaifullah0.github.io/ESplit/join/?utm=x&code=${code.toUpperCase()}`)).toBe(code);
  });
  it('ignores anything else', () => {
    expect(inviteCodeFromUrl('esplit://join/short')).toBeNull();
    expect(inviteCodeFromUrl(`https://evil.example/ESplit/join/?code=${code}`)).toBeNull();
  });
});
