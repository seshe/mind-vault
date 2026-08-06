'use client'

import * as React from 'react'
import type { Locale } from 'date-fns'
import {
  enUS, uk, de, fr, es, it, pt,
  pl, nl, sv, da, nb, fi, is, cs, sk, hu,
  ro, bg, hr, sr, bs, mk, sq, el, ca,
  be, lt, lv, et, mt, sl,
} from 'date-fns/locale'
import { en, uk as ukDict, type TranslationDict } from '@/lib/i18n/translations'
import { de as deDict, fr as frDict, es as esDict, it as itDict, pt as ptDict } from '@/lib/i18n/lang-de-fr-es-it-pt'
import { pl as plDict, nl as nlDict, sv as svDict, da as daDict, nb as nbDict, fi as fiDict, is as isDict, cs as csDict, sk as skDict, hu as huDict } from '@/lib/i18n/lang-pl-nl-sv-da-nb-fi-is-cs-sk-hu'
import { ro as roDict, bg as bgDict, hr as hrDict, sr as srDict, bs as bsDict, mk as mkDict, sq as sqDict, el as elDict, ca as caDict, be as beDict, lt as ltDict, lv as lvDict, et as etDict, mt as mtDict, sl as slDict } from '@/lib/i18n/lang-ro-bg-hr-sr-bs-mk-sq-el-ca-be-lt-lv-et-mt-sl'
import type { Language, LanguageMeta } from '@/lib/i18n/types'

// --- translation dictionaries -----------------------------------------------
const DICTS: Record<Language, TranslationDict> = {
  en, uk: ukDict,
  de: deDict, fr: frDict, es: esDict, it: itDict, pt: ptDict,
  pl: plDict, nl: nlDict, sv: svDict, da: daDict, nb: nbDict, fi: fiDict, is: isDict, cs: csDict, sk: skDict, hu: huDict,
  ro: roDict, bg: bgDict, hr: hrDict, sr: srDict, bs: bsDict, mk: mkDict, sq: sqDict, el: elDict, ca: caDict,
  be: beDict, lt: ltDict, lv: lvDict, et: etDict, mt: mtDict, sl: slDict,
};

// --- date-fns locale mapping (synchronous) ----------------------------------
const DATE_LOCALES: Record<Language, Locale> = {
  en: enUS, uk,
  de, fr, es, it, pt,
  pl, nl, sv, da, nb, fi, is, cs, sk, hu,
  ro, bg, hr, sr, bs, mk, sq, el, ca,
  be, lt, lv, et, mt, sl,
};

/** Get the date-fns Locale for the current language (synchronous). */
export function getDateLocale(lang: Language): Locale {
  return DATE_LOCALES[lang] ?? enUS
}

// --- language metadata (for the switcher) -----------------------------------
export const LANGUAGES: LanguageMeta[] = [
  { code: 'en', label: 'English', flag: '🇬🇧' },
  { code: 'uk', label: 'Українська', flag: '🇺🇦' },
  { code: 'de', label: 'Deutsch', flag: '🇩🇪' },
  { code: 'fr', label: 'Français', flag: '🇫🇷' },
  { code: 'es', label: 'Español', flag: '🇪🇸' },
  { code: 'it', label: 'Italiano', flag: '🇮🇹' },
  { code: 'pt', label: 'Português', flag: '🇵🇹' },
  { code: 'pl', label: 'Polski', flag: '🇵🇱' },
  { code: 'nl', label: 'Nederlands', flag: '🇳🇱' },
  { code: 'sv', label: 'Svenska', flag: '🇸🇪' },
  { code: 'da', label: 'Dansk', flag: '🇩🇰' },
  { code: 'nb', label: 'Norsk', flag: '🇳🇴' },
  { code: 'fi', label: 'Suomi', flag: '🇫🇮' },
  { code: 'is', label: 'Íslenska', flag: '🇮🇸' },
  { code: 'cs', label: 'Čeština', flag: '🇨🇿' },
  { code: 'sk', label: 'Slovenčina', flag: '🇸🇰' },
  { code: 'hu', label: 'Magyar', flag: '🇭🇺' },
  { code: 'ro', label: 'Română', flag: '🇷🇴' },
  { code: 'bg', label: 'Български', flag: '🇧🇬' },
  { code: 'hr', label: 'Hrvatski', flag: '🇭🇷' },
  { code: 'sr', label: 'Српски', flag: '🇷🇸' },
  { code: 'bs', label: 'Bosanski', flag: '🇧🇦' },
  { code: 'mk', label: 'Македонски', flag: '🇲🇰' },
  { code: 'sq', label: 'Shqip', flag: '🇦🇱' },
  { code: 'el', label: 'Ελληνικά', flag: '🇬🇷' },
  { code: 'ca', label: 'Català', flag: '🇪🇸' },
  { code: 'be', label: 'Беларуская', flag: '🇧🇾' },
  { code: 'lt', label: 'Lietuvių', flag: '🇱🇹' },
  { code: 'lv', label: 'Latviešu', flag: '🇱🇻' },
  { code: 'et', label: 'Eesti', flag: '🇪🇪' },
  { code: 'mt', label: 'Malti', flag: '🇲🇹' },
  { code: 'sl', label: 'Slovenščina', flag: '🇸🇮' },
];

// --- context + provider -----------------------------------------------------
const STORAGE_KEY = 'mindvault-lang';
const DEFAULT_LANG: Language = 'en';

interface I18nContextValue {
  lang: Language;
  setLang: (l: Language) => void;
  t: (key: string, params?: Record<string, string | number>) => string;
}

const I18nContext = React.createContext<I18nContextValue>({
  lang: DEFAULT_LANG,
  setLang: () => {},
  t: (key) => key,
});

export function LanguageProvider({ children }: { children: React.ReactNode }) {
  const [lang, setLangState] = React.useState<Language>(DEFAULT_LANG)

  // Load saved language on mount.
  React.useEffect(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY)
      if (saved && saved in DICTS) {
        setLangState(saved as Language)
      }
    } catch {
      // localStorage unavailable (SSR / privacy mode) — keep default.
    }
  }, [])

  // Update <html lang="..."> when language changes.
  React.useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.lang = lang
    }
  }, [lang])

  const setLang = React.useCallback((l: Language) => {
    setLangState(l)
    try {
      localStorage.setItem(STORAGE_KEY, l)
    } catch {
      // ignore
    }
  }, [])

  const t = React.useCallback(
    (key: string, params?: Record<string, string | number>) => {
      const dict = DICTS[lang] ?? DICTS[DEFAULT_LANG]
      let str = (dict as Record<string, string>)[key] ?? key
      if (params) {
        for (const [k, v] of Object.entries(params)) {
          str = str.replace(new RegExp(`\\{${k}\\}`, 'g'), String(v))
        }
      }
      return str
    },
    [lang]
  )

  return (
    <I18nContext.Provider value={{ lang, setLang, t }}>
      {children}
    </I18nContext.Provider>
  )
}

export function useI18n() {
  return React.useContext(I18nContext)
}
