// Expense categories: a fixed list the server also checks. null means none
// chosen, shown as "Other".
import type { IconName } from '../ui/Icon';
import { tk } from '../i18n/t';

export const CATEGORIES = [
  { id: 'food', label: tk('Food & drink'), icon: 'food' },
  { id: 'groceries', label: tk('Groceries'), icon: 'cart' },
  { id: 'transport', label: tk('Transport'), icon: 'car' },
  { id: 'travel', label: tk('Travel'), icon: 'plane' },
  { id: 'rent', label: tk('Rent'), icon: 'home' },
  { id: 'utilities', label: tk('Bills'), icon: 'bolt' },
  { id: 'shopping', label: tk('Shopping'), icon: 'bag' },
  { id: 'entertainment', label: tk('Fun'), icon: 'ticket' },
  { id: 'health', label: tk('Health'), icon: 'heart' },
  { id: 'gifts', label: tk('Gifts'), icon: 'gift' },
  { id: 'other', label: tk('Other'), icon: 'tag' },
] as const satisfies readonly { id: string; label: string; icon: IconName }[];

export type CategoryId = (typeof CATEGORIES)[number]['id'];

export function categoryOf(id: string | null | undefined) {
  return CATEGORIES.find(c => c.id === id) ?? CATEGORIES[CATEGORIES.length - 1];
}

// Common words in a title, for a first guess the person can change.
const HINTS: [CategoryId, RegExp][] = [
  ['food', /\b(dinner|lunch|breakfast|food|restaurant|cafe|coffee|tea|chai|pizza|burger|biryani|bbq|snacks?|meal|khana)\b/i],
  ['groceries', /\b(grocer(y|ies)|supermarket|mart|vegetables?|sabzi|milk|doodh|ration)\b/i],
  ['transport', /\b(uber|careem|indrive|taxi|cab|rickshaw|bus|fuel|petrol|diesel|parking|toll)\b/i],
  ['travel', /\b(flight|hotel|trip|tour|ticket|airbnb|train|booking)\b/i],
  ['rent', /\b(rent|kiraya)\b/i],
  ['utilities', /\b(electric(ity)?|bijli|gas|water|internet|wifi|bill|phone|mobile)\b/i],
  ['shopping', /\b(shopping|clothes|shoes|amazon|daraz)\b/i],
  ['entertainment', /\b(movie|cinema|netflix|game|concert|party)\b/i],
  ['health', /\b(doctor|medicine|pharmacy|hospital|clinic|dawai)\b/i],
  ['gifts', /\b(gift|birthday|wedding|shaadi)\b/i],
];

/** A category guessed from the title, or null when nothing matches. */
export function guessCategory(title: string): CategoryId | null {
  return HINTS.find(([, re]) => re.test(title))?.[0] ?? null;
}
