// Turns get_export_data() into CSV or PDF. Pure functions (fonts are passed in),
// so they can be tested without a server.

import { PDFDocument, PDFFont, rgb } from 'npm:pdf-lib@1.17.1';
import fontkit from 'npm:@pdf-lib/fontkit@1.1.1';

type Minor = number | string;
export type GroupData = {
  kind: 'group';
  group: { name: string; currency: string; exponent: number };
  members: { id: string; name: string }[];
  expenses: { date: string; title: string; category: string | null; notes: string | null; amount_minor: Minor;
              currency: string; exponent: number; paid_by: string; splits: Record<string, Minor> | null }[];
  settlements: { date: string; from: string; to: string; amount_minor: Minor; currency: string; exponent: number; reversal: boolean }[];
  balances: { user_id: string; currency: string; net_minor: Minor; exponent: number }[];
};
export type PersonalData = {
  kind: 'personal';
  expenses: { date: string; group: string; title: string; category: string | null; amount_minor: Minor;
              currency: string; exponent: number; my_share_minor: Minor; paid_by_me: boolean }[];
};
export type ExportData = GroupData | PersonalData;

/** Integer minor units → plain decimal ("1234.50", "-3.5" never; always exact). */
export function decimal(minor: Minor, exponent: number): string {
  let v = BigInt(minor);
  const neg = v < 0n;
  if (neg) {
    v = -v;
  }
  const s = v.toString().padStart(exponent + 1, '0');
  const out = exponent > 0 ? `${s.slice(0, -exponent)}.${s.slice(-exponent)}` : s;
  return neg ? `-${out}` : out;
}

/** One CSV cell. Quotes when needed, and defuses spreadsheet formulas. */
export function cell(v: string | number | boolean | null | undefined): string {
  let s = v === null || v === undefined ? '' : String(v);
  if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) {
    s = `'${s}`;
  }
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

const line = (cells: (string | number | boolean | null | undefined)[]) => cells.map(cell).join(',');

/** Section headings are passed in so they can be translated by the caller. */
export type Labels = Record<
  | 'date' | 'title' | 'category' | 'notes' | 'paid_by' | 'amount' | 'currency' | 'group' | 'my_share' | 'paid_by_me'
  | 'settlements' | 'from' | 'to' | 'reversal' | 'balances' | 'member' | 'net' | 'yes' | 'no' | 'expenses' | 'share_of',
  string>;

export const EN: Labels = {
  date: 'Date', title: 'Title', category: 'Category', notes: 'Notes', paid_by: 'Paid by', amount: 'Amount',
  currency: 'Currency', group: 'Group', my_share: 'My share', paid_by_me: 'Paid by me', settlements: 'Payments',
  from: 'From', to: 'To', reversal: 'Reversal', balances: 'Balances', member: 'Member', net: 'Net balance',
  yes: 'Yes', no: 'No', expenses: 'Expenses', share_of: 'Share: {name}',
};

export function toCsv(data: ExportData, L: Labels = EN): string {
  const rows: string[] = [];
  if (data.kind === 'personal') {
    rows.push(line([L.date, L.group, L.title, L.category, L.amount, L.my_share, L.currency, L.paid_by_me]));
    for (const e of data.expenses) {
      rows.push(line([e.date, e.group, e.title, e.category ?? '', decimal(e.amount_minor, e.exponent),
                      decimal(e.my_share_minor, e.exponent), e.currency, e.paid_by_me ? L.yes : L.no]));
    }
    return rows.join('\r\n') + '\r\n';
  }
  const name = (id: string) => data.members.find(m => m.id === id)?.name ?? '?';
  rows.push(line([L.date, L.title, L.category, L.paid_by, L.amount, L.currency, L.notes,
                  ...data.members.map(m => L.share_of.replace('{name}', m.name))]));
  for (const e of data.expenses) {
    rows.push(line([e.date, e.title, e.category ?? '', name(e.paid_by), decimal(e.amount_minor, e.exponent), e.currency,
                    e.notes ?? '', ...data.members.map(m => (e.splits?.[m.id] !== undefined ? decimal(e.splits[m.id], e.exponent) : ''))]));
  }
  rows.push('', line([L.settlements]), line([L.date, L.from, L.to, L.amount, L.currency, L.reversal]));
  for (const s of data.settlements) {
    rows.push(line([s.date.slice(0, 10), name(s.from), name(s.to), decimal(s.amount_minor, s.exponent), s.currency,
                    s.reversal ? L.yes : L.no]));
  }
  rows.push('', line([L.balances]), line([L.member, L.net, L.currency]));
  for (const b of data.balances) {
    rows.push(line([name(b.user_id), decimal(b.net_minor, b.exponent), b.currency]));
  }
  return rows.join('\r\n') + '\r\n';
}

// --------------------------------------------------------------------- PDF

type Fonts = { regular: Uint8Array; bold: Uint8Array };

/**
 * A plain A4 report: title, a summary, then tables. Characters the bundled font
 * can't draw (for example Arabic or CJK script) are shown as "?" and the report
 * says so; the CSV keeps every character.
 */
export async function toPdf(data: ExportData, title: string, subtitle: string, fonts: Fonts, L: Labels = EN): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  doc.setTitle(title);
  doc.setProducer('ESplit');
  const regular = await doc.embedFont(fonts.regular, { subset: true });
  const bold = await doc.embedFont(fonts.bold, { subset: true });
  const drawable = new Set(regular.getCharacterSet());
  let replaced = false;
  const safe = (s: string) =>
    Array.from(s.replace(/[\r\n\t]+/g, ' '))
      .map(ch => {
        if (drawable.has(ch.codePointAt(0)!)) {
          return ch;
        }
        replaced = true;
        return '?';
      })
      .join('');

  const W = 595, H = 842, M = 40;
  const ink = rgb(0.03, 0.11, 0.09), muted = rgb(0.38, 0.45, 0.42), rule = rgb(0.85, 0.88, 0.86), emerald = rgb(0.12, 0.56, 0.4);
  let page = doc.addPage([W, H]);
  let y = H - M;

  const fit = (text: string, font: PDFFont, size: number, width: number) => {
    let s = safe(text);
    while (s.length > 1 && font.widthOfTextAtSize(s, size) > width) {
      s = s.slice(0, -2) + '…';
    }
    return s;
  };
  const newPageIfNeeded = (need: number) => {
    if (y - need < M) {
      page = doc.addPage([W, H]);
      y = H - M;
    }
  };
  const text = (s: string, x: number, font: PDFFont, size: number, color = ink, width = W - 2 * M) =>
    page.drawText(fit(s, font, size, width), { x, y, font, size, color });

  text('ESplit', M, bold, 10, emerald);
  y -= 22;
  text(title, M, bold, 18);
  y -= 16;
  text(subtitle, M, regular, 9, muted);
  y -= 24;

  // cols: [label, width, right-aligned]
  const table = (heading: string, cols: [string, number, boolean][], rows: string[][]) => {
    newPageIfNeeded(60);
    text(heading, M, bold, 12);
    y -= 16;
    const header = () => {
      let x = M;
      for (const [label, w, right] of cols) {
        const s = fit(label, bold, 8, w - 4);
        page.drawText(s, { x: right ? x + w - 4 - bold.widthOfTextAtSize(s, 8) : x, y, font: bold, size: 8, color: muted });
        x += w;
      }
      y -= 5;
      page.drawLine({ start: { x: M, y }, end: { x: W - M, y }, thickness: 0.5, color: rule });
      y -= 11;
    };
    header();
    for (const r of rows) {
      if (y - 14 < M) {
        newPageIfNeeded(30);
        header();
      }
      let x = M;
      r.forEach((v, i) => {
        const [, w, right] = cols[i];
        const s = fit(v, regular, 8.5, w - 4);
        page.drawText(s, { x: right ? x + w - 4 - regular.widthOfTextAtSize(s, 8.5) : x, y, font: regular, size: 8.5, color: ink });
        x += w;
      });
      y -= 13;
    }
    y -= 14;
  };

  if (data.kind === 'personal') {
    table(L.expenses, [[L.date, 62, false], [L.group, 95, false], [L.title, 150, false], [L.amount, 70, true],
                       [L.my_share, 70, true], [L.currency, 68, false]],
      data.expenses.map(e => [e.date, e.group, e.title, decimal(e.amount_minor, e.exponent), decimal(e.my_share_minor, e.exponent), e.currency]));
  } else {
    const name = (id: string) => data.members.find(m => m.id === id)?.name ?? '?';
    table(L.balances, [[L.member, 300, false], [L.net, 115, true], [L.currency, 100, false]],
      data.balances.map(b => [name(b.user_id), decimal(b.net_minor, b.exponent), b.currency]));
    table(L.expenses, [[L.date, 62, false], [L.title, 175, false], [L.paid_by, 110, false], [L.amount, 90, true], [L.currency, 78, false]],
      data.expenses.map(e => [e.date, e.title, name(e.paid_by), decimal(e.amount_minor, e.exponent), e.currency]));
    table(L.settlements, [[L.date, 62, false], [L.from, 140, false], [L.to, 140, false], [L.amount, 90, true], [L.currency, 73, false]],
      data.settlements.map(s => [s.date.slice(0, 10), name(s.from), name(s.to) + (s.reversal ? ` (${L.reversal})` : ''),
                                 decimal(s.amount_minor, s.exponent), s.currency]));
  }

  if (replaced) {
    newPageIfNeeded(20);
    text('Some characters could not be shown in this PDF and appear as "?". The CSV export keeps every character.', M, regular, 8, muted);
  }
  return doc.save();
}
