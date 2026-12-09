import { assert, assertEquals } from 'jsr:@std/assert@1';
import { cell, decimal, GroupData, PersonalData, toCsv, toPdf } from './report.ts';

const A = 'aaaaaaaa-0000-0000-0000-000000000001';
const B = 'bbbbbbbb-0000-0000-0000-000000000002';
const group: GroupData = {
  kind: 'group',
  group: { name: 'Flat', currency: 'USD', exponent: 2 },
  members: [{ id: A, name: 'Alice' }, { id: B, name: 'Bob, Jr' }],
  expenses: [{ date: '2026-12-01', title: '=HYPERLINK("x")', category: 'rent', notes: null, amount_minor: 9000,
               currency: 'USD', exponent: 2, paid_by: A, splits: { [A]: 4500, [B]: 4500 } }],
  settlements: [{ date: '2026-12-02T10:00:00Z', from: B, to: A, amount_minor: '4500', currency: 'USD', exponent: 2, reversal: false }],
  balances: [{ user_id: A, currency: 'USD', net_minor: 0, exponent: 2 }, { user_id: B, currency: 'USD', net_minor: -5, exponent: 2 }],
};

Deno.test('decimal is exact for every exponent', () => {
  assertEquals(decimal(9000, 2), '90.00');
  assertEquals(decimal(5, 2), '0.05');
  assertEquals(decimal(-5, 2), '-0.05');
  assertEquals(decimal(1500, 0), '1500');
  assertEquals(decimal('999999999999999', 3), '999999999999.999');
});

Deno.test('cells are quoted and formulas defused', () => {
  assertEquals(cell('a,b'), '"a,b"');
  assertEquals(cell('say "hi"'), '"say ""hi"""');
  assertEquals(cell('=1+1'), "'=1+1");
  assertEquals(cell('-0.05'), '-0.05');
  assertEquals(cell(null), '');
});

Deno.test('group CSV has expenses, payments and balances', () => {
  const csv = toCsv(group);
  const lines = csv.trim().split('\r\n');
  assertEquals(lines[0], 'Date,Title,Category,Paid by,Amount,Currency,Notes,Share: Alice,"Share: Bob, Jr"');
  assertEquals(lines[1], `2026-12-01,"'=HYPERLINK(""x"")",rent,Alice,90.00,USD,,45.00,45.00`);
  assert(csv.includes('2026-12-02,"Bob, Jr",Alice,45.00,USD,No'));
  assert(csv.includes('"Bob, Jr",-0.05,USD'));
});

Deno.test('personal CSV shows my share', () => {
  const data: PersonalData = { kind: 'personal', expenses: [{ date: '2026-12-01', group: 'Flat', title: 'Milk', category: null,
    amount_minor: 300, currency: 'JPY', exponent: 0, my_share_minor: 150, paid_by_me: true }] };
  assertEquals(toCsv(data).split('\r\n')[1], '2026-12-01,Flat,Milk,,300,150,JPY,Yes');
});

Deno.test('PDF renders, including text the font cannot draw', async () => {
  const fonts = {
    regular: await Deno.readFile(new URL('./fonts/Inter-Regular.ttf', import.meta.url)),
    bold: await Deno.readFile(new URL('./fonts/Inter-Bold.ttf', import.meta.url)),
  };
  const many = { ...group, expenses: Array.from({ length: 120 }, (_, i) => ({ ...group.expenses[0], title: i % 2 ? 'کرایہ 家賃' : `Item ${i}` })) };
  const pdf = await toPdf(many, 'Flat report', 'All dates', fonts);
  assertEquals(new TextDecoder().decode(pdf.slice(0, 5)), '%PDF-');
  assert(pdf.length > 1000);
});
