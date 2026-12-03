import { currenciesOf, rangeStart, summarize, totalsByCurrency } from '../src/domain/insights';

const ME = 'me';
const NOW = new Date(2026, 11, 15); // 15 Dec 2026

const row = (o: Partial<Parameters<typeof summarize>[0][number]>) => ({
  group_id: 'g1',
  paid_by: ME,
  amount_minor: 3000,
  currency: 'USD',
  expense_date: '2026-12-01',
  splits: [
    { user_id: ME, share_minor: 1000 },
    { user_id: 'b', share_minor: 2000 },
  ],
  ...o,
});

describe('insights', () => {
  it('computes the range start as the first of the month', () => {
    expect(rangeStart(3, NOW)).toBe('2026-10-01');
    expect(rangeStart(12, NOW)).toBe('2026-01-01');
  });

  it('sums my share and what I paid, per month and group, in one currency', () => {
    const rows = [
      row({}),
      row({ paid_by: 'b', expense_date: '2026-11-20', group_id: 'g2' }),
      row({ currency: 'EUR' }),
      row({ expense_date: '2026-09-30' }), // outside a 3-month range
      row({ paid_by: 'b', splits: [{ user_id: 'b', share_minor: 3000 }] }), // not mine
    ];
    const s = summarize(rows, ME, 'USD', 3, NOW);
    expect(s.share).toBe(2000n);
    expect(s.paid).toBe(3000n);
    expect(s.count).toBe(2);
    expect(s.months.map(m => [m.label, m.share])).toEqual([['Oct', 0n], ['Nov', 1000n], ['Dec', 1000n]]);
    expect(s.groups).toEqual([{ groupId: 'g1', share: 1000n }, { groupId: 'g2', share: 1000n }]);
  });

  it('orders currencies by use', () => {
    expect(currenciesOf([row({ currency: 'EUR' }), row({}), row({})])).toEqual(['USD', 'EUR']);
  });

  it('totals home balances per currency without mixing currencies or archived groups', () => {
    const g = (id: string, b: { currency: string; net_minor: number }[], archived: string | null = null) => ({
      id, name: id, description: null, created_by: ME, base_currency: 'USD', created_at: '', archived_at: archived, my_balances: b,
    });
    const t = totalsByCurrency([
      g('a', [{ currency: 'USD', net_minor: 500 }]),
      g('b', [{ currency: 'USD', net_minor: -200 }, { currency: 'EUR', net_minor: 100 }]),
      g('c', [{ currency: 'USD', net_minor: 9999 }], '2026-01-01'),
    ]);
    expect(t).toEqual([
      { currency: 'USD', owed: 500n, owe: 200n },
      { currency: 'EUR', owed: 100n, owe: 0n },
    ]);
  });
});
