import type {
  AccountBank,
  AccountHolder,
  AccountType,
  Category,
  LanguagePreference,
  TransactionType,
} from '../domain/types';
import { EN_MESSAGES, ES_MESSAGES, type MessageKey } from './messages';
import { TRANSLATIONS, type Locale, type Translations } from './translations';

const STORAGE_KEY = 'budgie_locale';
const PREF_STORAGE_KEY = 'budgie_locale_pref';

// Nombres por defecto sembrados en español para detectar si el usuario renombró una categoría del sistema
const DEFAULT_SYSTEM_NAMES_ES: Record<string, string> = {
  'cat-comida': 'Comida',
  'cat-supermercado': 'Supermercado',
  'cat-transporte': 'Transporte y gasolina',
  'cat-servicios': 'Servicios (agua, luz, internet, teléfono)',
  'cat-suscripciones': 'Suscripciones',
  'cat-salud': 'Salud',
  'cat-educacion': 'Educación',
  'cat-ocio': 'Ocio',
  'cat-hogar': 'Hogar',
  'cat-ahorro': 'Ahorro',
  'cat-ingresos': 'Ingresos',
  'cat-otros': 'Otros',
};

const SHORT_MONTHS_ES = [
  'ene', 'feb', 'mar', 'abr', 'may', 'jun',
  'jul', 'ago', 'sep', 'oct', 'nov', 'dic',
];

const SHORT_MONTHS_EN = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
];

export function detectDeviceLocale(): Locale {
  if (typeof navigator !== 'undefined' && typeof navigator.language === 'string') {
    return navigator.language.toLowerCase().startsWith('en') ? 'en' : 'es';
  }
  return 'es';
}

let currentPreference: LanguagePreference = (() => {
  try {
    if (typeof localStorage !== 'undefined') {
      const savedPref = localStorage.getItem(PREF_STORAGE_KEY);
      if (savedPref === 'auto' || savedPref === 'es' || savedPref === 'en') {
        return savedPref;
      }
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved === 'es' || saved === 'en') {
        return saved;
      }
    }
  } catch {
    // Entornos sin localStorage
  }
  return 'auto';
})();

let currentLocale: Locale =
  currentPreference === 'auto' ? detectDeviceLocale() : currentPreference;

export function getLanguagePreference(): LanguagePreference {
  return currentPreference;
}

export function getLocale(): Locale {
  return currentLocale;
}

export function setLocale(locale: Locale): void {
  currentPreference = locale;
  currentLocale = locale;
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(STORAGE_KEY, locale);
      localStorage.setItem(PREF_STORAGE_KEY, locale);
    }
  } catch {
    // Ignorar si localStorage no está disponible
  }
  if (typeof document !== 'undefined' && document.documentElement) {
    document.documentElement.lang = locale === 'en' ? 'en' : 'es-SV';
  }
}

export function setLanguagePreference(pref: LanguagePreference): Locale {
  currentPreference = pref;
  const resolved: Locale = pref === 'auto' ? detectDeviceLocale() : pref;
  currentLocale = resolved;
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(PREF_STORAGE_KEY, pref);
      localStorage.setItem(STORAGE_KEY, resolved);
    }
  } catch {
    // Ignorar si localStorage no está disponible
  }
  if (typeof document !== 'undefined' && document.documentElement) {
    document.documentElement.lang = resolved === 'en' ? 'en' : 'es-SV';
  }
  return resolved;
}

export function initLocaleFromSettings(savedPref?: LanguagePreference): Locale {
  const pref: LanguagePreference =
    savedPref === 'es' || savedPref === 'en' || savedPref === 'auto' ? savedPref : 'auto';
  return setLanguagePreference(pref);
}

/**
 * Traduce una clave plana con interpolación `{param}`.
 */
export function tr(
  key: MessageKey,
  params?: Record<string, string | number>,
  localeOverride?: Locale,
): string {
  const lang = localeOverride ?? currentLocale;
  const dict = lang === 'en' ? EN_MESSAGES : ES_MESSAGES;
  let template = dict[key] ?? ES_MESSAGES[key] ?? key;
  if (params) {
    for (const [k, v] of Object.entries(params)) {
      template = template.replace(new RegExp(`\\{${k}\\}`, 'g'), String(v));
    }
  }
  return template;
}

export function t(): Translations;
export function t(key: MessageKey, params?: Record<string, string | number>): string;
export function t(
  key?: MessageKey,
  params?: Record<string, string | number>,
): Translations | string {
  if (typeof key === 'string') {
    return tr(key, params);
  }
  return TRANSLATIONS[currentLocale];
}

export function formatTxCount(count: number, localeOverride?: Locale): string {
  return tr(count === 1 ? 'common.txSingular' : 'common.txPlural', { n: count }, localeOverride);
}

export function formatDateForLocale(ymdOrIso: string, localeOverride?: Locale): string {
  const lang = localeOverride ?? currentLocale;
  const datePart = ymdOrIso.slice(0, 10);
  const [y, m, d] = datePart.split('-');
  if (!y || !m || !d) return ymdOrIso;
  return lang === 'en' ? `${m}/${d}/${y}` : `${d}/${m}/${y}`;
}

export function formatShortMonthDay(ymd: string, localeOverride?: Locale): string {
  const lang = localeOverride ?? currentLocale;
  const [, mStr, dStr] = ymd.slice(0, 10).split('-');
  const mIdx = Number.parseInt(mStr ?? '', 10) - 1;
  const day = Number.parseInt(dStr ?? '', 10);
  if (!Number.isFinite(mIdx) || mIdx < 0 || mIdx > 11 || !Number.isFinite(day)) {
    return ymd;
  }
  if (lang === 'en') {
    return `${SHORT_MONTHS_EN[mIdx]} ${day}`;
  }
  return `${day} ${SHORT_MONTHS_ES[mIdx]}`;
}

/**
 * Formatea un rango corto sin año redundante:
 * - Mismo mes ES: "16–30 nov" | EN: "Nov 16–30"
 * - Distinto mes ES: "16 dic–15 ene" | EN: "Dec 16–Jan 15"
 */
export function formatShortPeriodRange(
  startYmd: string,
  endYmd: string,
  localeOverride?: Locale,
): string {
  const lang = localeOverride ?? currentLocale;
  const [, smStr, sdStr] = startYmd.slice(0, 10).split('-');
  const [, emStr, edStr] = endYmd.slice(0, 10).split('-');
  const sm = Number.parseInt(smStr ?? '', 10) - 1;
  const sd = Number.parseInt(sdStr ?? '', 10);
  const em = Number.parseInt(emStr ?? '', 10) - 1;
  const ed = Number.parseInt(edStr ?? '', 10);
  if (
    !Number.isFinite(sm) ||
    !Number.isFinite(sd) ||
    !Number.isFinite(em) ||
    !Number.isFinite(ed) ||
    sm < 0 ||
    sm > 11 ||
    em < 0 ||
    em > 11
  ) {
    return `${startYmd}–${endYmd}`;
  }

  if (sm === em) {
    if (lang === 'en') {
      return `${SHORT_MONTHS_EN[sm]} ${sd}–${ed}`;
    }
    return `${sd}–${ed} ${SHORT_MONTHS_ES[sm]}`;
  }
  if (lang === 'en') {
    return `${SHORT_MONTHS_EN[sm]} ${sd}–${SHORT_MONTHS_EN[em]} ${ed}`;
  }
  return `${sd} ${SHORT_MONTHS_ES[sm]}–${ed} ${SHORT_MONTHS_ES[em]}`;
}

export function formatNumberForLocale(value: number, localeOverride?: Locale): string {
  const lang = localeOverride ?? currentLocale;
  try {
    return new Intl.NumberFormat(lang === 'en' ? 'en-US' : 'es-SV').format(value);
  } catch {
    return String(value);
  }
}

export function getTxTypeLabel(type: TransactionType): string {
  return TRANSLATIONS[currentLocale].enums.txType[type];
}

export function getAccountTypeLabel(type: AccountType): string {
  return TRANSLATIONS[currentLocale].enums.accountType[type];
}

export function getAccountHolderLabel(holder: AccountHolder): string {
  return TRANSLATIONS[currentLocale].enums.accountHolder[holder];
}

export function getBankLabel(bank: AccountBank): string {
  return TRANSLATIONS[currentLocale].enums.bank[bank];
}

/**
 * Devuelve el nombre traducido para categorías predefinidas del sistema,
 * preservando tal cual cualquier categoría personalizada o renombrada por el usuario.
 */
export function getCategoryDisplayName(category: Category): string {
  if (category.isSystem) {
    const defaultEs = DEFAULT_SYSTEM_NAMES_ES[category.id];
    const translated = TRANSLATIONS[currentLocale].enums.systemCategory[category.id];
    if (translated && (!defaultEs || category.name === defaultEs)) {
      return translated;
    }
  }
  return category.name;
}
