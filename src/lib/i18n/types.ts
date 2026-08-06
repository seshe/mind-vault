// Mind Vault — i18n types.
//
// To add a new language:
//   1. Add its code to the `Language` union below.
//   2. Add a translations object (in translations.ts or a lang-*.ts file).
//   3. Register it in `index.tsx` (DICTS + LANGUAGES + DATE_FNS_LOCALES).

export type Language =
  | "en" | "uk"
  | "de" | "fr" | "es" | "it" | "pt"
  | "pl" | "nl" | "sv" | "da" | "nb" | "fi" | "is" | "cs" | "sk" | "hu"
  | "ro" | "bg" | "hr" | "sr" | "bs" | "mk" | "sq" | "el" | "ca"
  | "be" | "lt" | "lv" | "et" | "mt" | "sl";

export interface LanguageMeta {
  code: Language;
  label: string; // native name shown in the switcher
  flag: string; // emoji flag
}
