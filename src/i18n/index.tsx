// App language. English text is the key: t('Add expense') looks the sentence up
// in the chosen language's dictionary and falls back to English, so a missing
// translation never leaves a blank. Placeholders are {name}: t('Hi {name}', { name }).
//
// The choice is stored in the local kv table under "language". With nothing
// stored, the phone's language is used when we have it. Right-to-left
// languages flip the layout, which Android and iOS apply on the next launch.
import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { I18nManager, NativeModules } from 'react-native';
import { getLocalDb } from '../data/localDb';

import { setDictionary, type Dict } from './t';

export { monthName, monthShort, richParts, t, tk, tn, weekdayShort, type Dict } from './t';
export type Language = { code: string; name: string; english: string; rtl?: boolean };

/** Native name first, so people find their own language without reading English. */
export const LANGUAGES: Language[] = [
  { code: 'en', name: 'English', english: 'English' },
  { code: 'ur', name: 'اردو', english: 'Urdu', rtl: true },
  { code: 'ar', name: 'العربية', english: 'Arabic', rtl: true },
  { code: 'hi', name: 'हिन्दी', english: 'Hindi' },
  { code: 'bn', name: 'বাংলা', english: 'Bengali' },
  { code: 'fa', name: 'فارسی', english: 'Persian', rtl: true },
  { code: 'tr', name: 'Türkçe', english: 'Turkish' },
  { code: 'id', name: 'Bahasa Indonesia', english: 'Indonesian' },
  { code: 'ms', name: 'Bahasa Melayu', english: 'Malay' },
  { code: 'zh', name: '简体中文', english: 'Chinese (Simplified)' },
  { code: 'ja', name: '日本語', english: 'Japanese' },
  { code: 'ko', name: '한국어', english: 'Korean' },
  { code: 'es', name: 'Español', english: 'Spanish' },
  { code: 'pt', name: 'Português', english: 'Portuguese' },
  { code: 'fr', name: 'Français', english: 'French' },
  { code: 'de', name: 'Deutsch', english: 'German' },
  { code: 'it', name: 'Italiano', english: 'Italian' },
  { code: 'nl', name: 'Nederlands', english: 'Dutch' },
  { code: 'pl', name: 'Polski', english: 'Polish' },
  { code: 'ru', name: 'Русский', english: 'Russian' },
  { code: 'uk', name: 'Українська', english: 'Ukrainian' },
  { code: 'sv', name: 'Svenska', english: 'Swedish' },
  { code: 'ro', name: 'Română', english: 'Romanian' },
  { code: 'el', name: 'Ελληνικά', english: 'Greek' },
  { code: 'th', name: 'ไทย', english: 'Thai' },
  { code: 'vi', name: 'Tiếng Việt', english: 'Vietnamese' },
  { code: 'fil', name: 'Filipino', english: 'Filipino' },
  { code: 'sw', name: 'Kiswahili', english: 'Swahili' },
  { code: 'ta', name: 'தமிழ்', english: 'Tamil' },
  { code: 'pa', name: 'ਪੰਜਾਬੀ', english: 'Punjabi' },
];

// Static requires so the bundler includes each file; loaded only when chosen.
const LOADERS: Record<string, () => Dict> = {
  ur: () => require('./locales/ur').default,
  ar: () => require('./locales/ar').default,
  hi: () => require('./locales/hi').default,
  bn: () => require('./locales/bn').default,
  fa: () => require('./locales/fa').default,
  tr: () => require('./locales/tr').default,
  id: () => require('./locales/id').default,
  ms: () => require('./locales/ms').default,
  zh: () => require('./locales/zh').default,
  ja: () => require('./locales/ja').default,
  ko: () => require('./locales/ko').default,
  es: () => require('./locales/es').default,
  pt: () => require('./locales/pt').default,
  fr: () => require('./locales/fr').default,
  de: () => require('./locales/de').default,
  it: () => require('./locales/it').default,
  nl: () => require('./locales/nl').default,
  pl: () => require('./locales/pl').default,
  ru: () => require('./locales/ru').default,
  uk: () => require('./locales/uk').default,
  sv: () => require('./locales/sv').default,
  ro: () => require('./locales/ro').default,
  el: () => require('./locales/el').default,
  th: () => require('./locales/th').default,
  vi: () => require('./locales/vi').default,
  fil: () => require('./locales/fil').default,
  sw: () => require('./locales/sw').default,
  ta: () => require('./locales/ta').default,
  pa: () => require('./locales/pa').default,
};

const KEY = 'language';
let code = 'en';

export const currentLanguage = () => code;
export const languageOf = (c: string) => LANGUAGES.find(l => l.code === c) ?? LANGUAGES[0];

function use(c: string) {
  code = languageOf(c).code;
  setDictionary(code === 'en' ? {} : LOADERS[code]?.() ?? {});
}

/** The phone's language, if it is one we have. */
function deviceLanguage(): string {
  try {
    const tag = Intl.DateTimeFormat().resolvedOptions().locale.toLowerCase();
    const base = tag.split('-')[0];
    const hit = LANGUAGES.find(l => l.code === base || (base === 'tl' && l.code === 'fil'));
    return hit?.code ?? 'en';
  } catch {
    return 'en';
  }
}

type LanguageState = {
  language: string;
  /** Switches language; resolves true when the app must restart to flip direction. */
  setLanguage: (c: string) => Promise<boolean>;
};
const LanguageContext = createContext<LanguageState>({ language: 'en', setLanguage: async () => false });

export function LanguageProvider({ children }: { children: React.ReactNode }) {
  const [language, setState] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      let saved: string | undefined;
      try {
        const db = await getLocalDb();
        const { rows } = await db.execute('select value from kv where key = ?', [KEY]);
        saved = rows[0]?.value as string | undefined;
      } catch {}
      const c = saved && LANGUAGES.some(l => l.code === saved) ? saved : deviceLanguage();
      use(c);
      const rtl = !!languageOf(c).rtl;
      I18nManager.allowRTL(rtl);
      I18nManager.forceRTL(rtl);
      setState(c);
    })();
  }, []);

  const setLanguage = useCallback(async (c: string) => {
    use(c);
    try {
      const db = await getLocalDb();
      await db.execute('insert or replace into kv (key, value) values (?, ?)', [KEY, c]);
    } catch {}
    // Always store the direction: a pending flip from an earlier pick (say Urdu,
    // then English before restarting) must be overwritten, not left in place.
    const rtl = !!languageOf(c).rtl;
    I18nManager.allowRTL(rtl);
    I18nManager.forceRTL(rtl);
    const flip = I18nManager.isRTL !== rtl;
    // Android reloads straight away so the whole app switches direction together;
    // a half-flipped app is worse than a one-second reload.
    if (flip && NativeModules.AppRestart) {
      NativeModules.AppRestart.restart();
      return false;
    }
    setState(c);
    return flip;
  }, []);

  // Nothing renders until the language is known, so text never flashes in English.
  return language ? <LanguageContext.Provider value={{ language, setLanguage }}>{children}</LanguageContext.Provider> : null;
}

export const useLanguage = () => useContext(LanguageContext);
