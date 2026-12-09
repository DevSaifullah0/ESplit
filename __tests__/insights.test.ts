import { analyze, analyzeGroup, Convert, groupCurrencies, InsightInput, rangeStart, totalsByCurrency } from '../src/domain/insights';
import { categoryOf, guessCategory } from '../src/domain/categories';

const ME = 'me';
const NOW = new Date(2026, 11, 15); // 15 Dec 2026

const row = (o: Partial<InsightInput>): InsightInput => ({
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

// Viewer is in USD; 1 EUR = 2 USD for the test; no rate for GBP.
const convert: Convert = (minor, currency) => (currency === 'USD' ? minor : currency === 'EUR' ? minor * 2n : null);

describe('insights', () => {
  it('computes the range start as the first of the month', () => {
    expect(rangeStart(3, NOW)).toBe('2026-10-01');
    expect(rangeStart(12, NOW)).toBe('2026-01-01');
  });

  it('sums my share and what I paid, per month and group, converting other currencies', () => {
    const rows = [
      row({}),
      row({ paid_by: 'b', expense_date: '2026-11-20', group_id: 'g2' }),
      row({ currency: 'EUR', group_id: 'g3' }), // share 1000 EUR -> 2000 USD, paid 3000 EUR -> 6000 USD
      row({ currency: 'GBP' }), // no rate: skipped
      row({ expense_date: '2026-09-30' }), // outside a 3-month range
      row({ paid_by: 'b', splits: [{ user_id: 'b', share_minor: 3000 }] }), // not mine
    ];
    const s = analyze(rows, ME, 3, convert, 'USD', NOW);
    expect(s.share).toBe(4000n);
    expect(s.paid).toBe(9000n);
    expect(s.count).toBe(3);
    expect(s.months.map(m => [m.label, m.share])).toEqual([['Oct', 0n], ['Nov', 1000n], ['Dec', 3000n]]);
    expect(s.groups[0]).toEqual({ groupId: 'g3', share: 2000n });
    expect(s.skipped).toEqual(['GBP']);
    expect(s.converted).toBe(true);
  });

  it('compares this month with last month and finds highlights', () => {
    const rows = [
      row({ id: 'a', title: 'Dinner', expense_date: '2026-12-05' }), // Saturday, share 1000
      row({ id: 'b', title: 'Flights', expense_date: '2026-12-06', splits: [{ user_id: ME, share_minor: 5000 }] }), // Sunday
      row({ id: 'c', title: 'Taxi', expense_date: '2026-11-10' }), // last month, share 1000
    ];
    const s = analyze(rows, ME, 3, convert, 'USD', NOW);
    expect(s.thisMonth).toBe(6000n);
    expect(s.lastMonth).toBe(1000n);
    expect(s.change).toBe(500);
    expect(s.top.map(t => t.title)).toEqual(['Flights', 'Dinner', 'Taxi']);
    expect(s.busiestWeekday).toBe(0);
    expect(s.perExpense).toBe(7000n / 3n);
    expect(s.monthlyAverage).toBe(7000n / 3n);
  });

  it('counts last month for the comparison even when it is outside a 1-month range', () => {
    const s = analyze([row({ expense_date: '2026-11-10' })], ME, 1, convert, 'USD', NOW);
    expect(s.count).toBe(0);
    expect(s.lastMonth).toBe(1000n);
    expect(s.change).toBe(-100);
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

describe('categories', () => {
  it('totals your share by category, uncategorised as other', () => {
    const s = analyze(
      [row({ category: 'food' }), row({ category: 'food', expense_date: '2026-12-02' }), row({ category: null }), row({ category: 'rent' })],
      ME,
      3,
      convert,
      'USD',
      NOW,
    );
    expect(s.categories).toEqual([
      { category: 'food', share: 2000n },
      { category: 'other', share: 1000n },
      { category: 'rent', share: 1000n },
    ]);
  });
});

describe('guessCategory', () => {
  it('guesses from common words, in English and Urdu', () => {
    expect(guessCategory('Dinner at Monal')).toBe('food');
    expect(guessCategory('Bijli ka bill')).toBe('utilities');
    expect(guessCategory('Careem to airport')).toBe('transport');
    expect(guessCategory('Kiraya December')).toBe('rent');
    expect(guessCategory('Something else')).toBeNull();
  });
  it('treats unknown or missing as Other', () => {
    expect(categoryOf(null).id).toBe('other');
    expect(categoryOf('nope').id).toBe('other');
  });
});

describe('analyzeGroup', () => {
  const rows = [
    row({ id: 'a', paid_by: 'ana', amount_minor: 3000, expense_date: '2026-12-02', category: 'food' }),
    row({ id: 'b', paid_by: 'bo', amount_minor: 1000, expense_date: '2026-11-10', category: 'travel' }),
    row({ id: 'c', paid_by: 'ana', amount_minor: 500, expense_date: '2026-03-01' }), // outside 6 months
    row({ id: 'd', group_id: 'g2', amount_minor: 9999 }), // another group
  ];
  it('totals whole expenses for one group within the range', () => {
    const g = analyzeGroup(rows, 'g1', 6, 'USD', NOW);
    expect(g.total).toBe(4000n);
    expect(g.count).toBe(2);
    expect(g.months).toHaveLength(6);
    expect(g.months[5].share).toBe(3000n);
    expect(g.payers).toEqual([{ userId: 'ana', share: 3000n }, { userId: 'bo', share: 1000n }]);
    expect(g.categories.map(c => c.category)).toEqual(['food', 'travel']);
    expect(g.top[0].id).toBe('a');
  });
  it('3 and 12 months', () => {
    expect(analyzeGroup(rows, 'g1', 3, 'USD', NOW).total).toBe(4000n);
    expect(analyzeGroup(rows, 'g1', 12, 'USD', NOW).total).toBe(4500n);
  });
  it('another group is never counted', () => expect(groupCurrencies(rows, 'g2', 12, NOW)).toEqual([{ currency: 'USD', total: 9999n, count: 1 }]));
});

describe('group insights with several currencies', () => {
  const mixed = [
    row({ id: 'p1', paid_by: 'ana', amount_minor: 1000000, currency: 'PKR', expense_date: '2026-12-03', category: 'food' }),
    row({ id: 'p2', paid_by: 'bo', amount_minor: 250000, currency: 'PKR', expense_date: '2026-11-03', category: 'food' }),
    row({ id: 'u1', paid_by: 'bo', amount_minor: 5000, currency: 'USD', expense_date: '2026-12-05', category: 'travel' }),
  ];
  it('keeps a separate total per currency (PKR 10,000 + USD 50 is never 10,050)', () => {
    expect(groupCurrencies(mixed, 'g1', 6, NOW)).toEqual([
      { currency: 'PKR', total: 1250000n, count: 2 },
      { currency: 'USD', total: 5000n, count: 1 },
    ]);
  });
  it('each breakdown covers one currency only', () => {
    const pkr = analyzeGroup(mixed, 'g1', 6, 'PKR', NOW);
    expect(pkr.total).toBe(1250000n);
    expect(pkr.months[5].share).toBe(1000000n);
    expect(pkr.categories).toEqual([{ category: 'food', share: 1250000n }]);
    expect(pkr.payers).toEqual([{ userId: 'ana', share: 1000000n }, { userId: 'bo', share: 250000n }]);
    expect(pkr.top.every(x => x.currency === 'PKR')).toBe(true);
    const usd = analyzeGroup(mixed, 'g1', 6, 'USD', NOW);
    expect(usd.total).toBe(5000n);
    expect(usd.payers).toEqual([{ userId: 'bo', share: 5000n }]);
  });
});
