// The languages the editor speaks. Each has a file of texts beside this one, with the same keys.
// Names that come from types.xml are never translated.

export const LANGUAGES = {
  en: 'English',
  es: 'Español',
  fr: 'Français',
  de: 'Deutsch',
  it: 'Italiano',
  pt: 'Português',
  ru: 'Русский',
  zh: '简体中文',
  ja: '日本語',
  ko: '한국어',
  hi: 'हिन्दी',
  ar: 'العربية',
};

export const isLanguage = (code) => Object.hasOwn(LANGUAGES, code);
export const isRightToLeft = (code) => code === 'ar';

/** The first of the languages set in Windows that the editor has. */
export function pickLanguage(preferred) {
  return preferred.map((tag) => tag.toLowerCase().split('-')[0]).find(isLanguage) ?? 'en';
}

/** For Intl. Numbers keep the digits that types.xml uses. */
export const localeOf = (code) => `${code}-u-nu-latn`;

/**
 * Resolves to t(key, values), which gives a text with its {names} filled in. A text with
 * several plural forms is chosen by `values.count`.
 */
export async function loadTexts(code) {
  const { default: texts } = await import(`./${code}.js`);
  const plural = new Intl.PluralRules(code);
  const numbers = new Intl.NumberFormat(localeOf(code));
  // Keeps an English name in one piece inside a sentence that runs from right to left.
  const isolate = isRightToLeft(code) ? (text) => `\u2068${text}\u2069` : (text) => text;
  return (key, values = {}) => {
    const entry = texts[key];
    const text = typeof entry === 'object' ? entry[plural.select(values.count)] ?? entry.other : entry;
    return text.replace(/\{(\w+)\}/g, (match, name) => {
      const value = values[name];
      return typeof value === 'number' ? numbers.format(value) : isolate(String(value));
    });
  };
}

/** The sentence for an expected problem: a FileError's key and values. */
export function describeProblem(t, { key, values }) {
  if (key.startsWith('xml')) return `${t('xmlPlace', { problem: t(key, values), line: values.line, column: values.column })}.`;
  return t(key, values.reason ? { file: values.file, reason: t(values.reason, values) } : values);
}
