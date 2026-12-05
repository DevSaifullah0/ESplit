// The lookup itself, free of React Native so domain code and tests can use it.
// English text is the key; a missing translation falls back to English.
export type Dict = Record<string, string>;

let dict: Dict = {};

/** Replaces the active dictionary (empty for English). */
export function setDictionary(d: Dict) {
  dict = d;
}

function fill(s: string, params?: Record<string, string | number>): string {
  return params ? s.replace(/\{(\w+)\}/g, (m, k) => (k in params ? String(params[k]) : m)) : s;
}

/** The sentence in the current language. Placeholders are {name}: t('Hi {name}', { name }). */
export function t(en: string, params?: Record<string, string | number>): string {
  return fill(dict[en] || en, params);
}

/** Picks the singular or plural sentence for a count; {count} is filled in. */
export function tn(count: number, one: string, other: string, params?: Record<string, string | number>): string {
  return t(count === 1 ? one : other, { count, ...params });
}

/** Month names (0 = January) in the current language. */
export const monthName = (m: number) =>
  [t('January'), t('February'), t('March'), t('April'), t('May'), t('June'), t('July'), t('August'), t('September'), t('October'), t('November'), t('December')][m];

/** Short month names (0 = Jan). */
export const monthShort = (m: number) =>
  [t('Jan'), t('Feb'), t('Mar'), t('Apr'), t('May '), t('Jun'), t('Jul'), t('Aug'), t('Sep'), t('Oct'), t('Nov'), t('Dec')][m].trim();

/** Short weekday names, Monday first (0 = Mon). */
export const weekdayShort = (d: number) => [t('Mon'), t('Tue'), t('Wed'), t('Thu'), t('Fri'), t('Sat'), t('Sun')][d];

/** Marks English text for translation without translating it yet (for constants); pass it to t() when shown. */
export const tk = <S extends string>(s: S): S => s;

/**
 * Splits a translated sentence on [bracketed] parts, for sentences with links
 * or emphasis inside: 'Agree to the [Terms] and [Privacy Policy]' gives
 * ['Agree to the ', {link: 0, text: 'Terms'}, ' and ', {link: 1, text: 'Privacy Policy'}].
 * Each language keeps its own word order; the brackets mark the parts.
 */
export function richParts(s: string): (string | { link: number; text: string })[] {
  const out: (string | { link: number; text: string })[] = [];
  let n = 0;
  s.split(/(\[[^\]]+\])/).forEach(p => {
    if (/^\[[^\]]+\]$/.test(p)) {
      out.push({ link: n++, text: p.slice(1, -1) });
    } else if (p) {
      out.push(p);
    }
  });
  return out;
}
