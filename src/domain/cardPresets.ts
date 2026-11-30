import type { Account, AccountType, CardNetwork, CardStyleId } from './types';

export interface CardStylePreset {
  id: CardStyleId;
  label: string;
  bg: string;
  bandBg: string;
  textColor: string;
  mutedColor: string;
}

export const CARD_STYLE_PRESETS: readonly CardStylePreset[] = [
  {
    id: 'negro',
    label: 'Negro',
    bg: '#1E1E24',
    bandBg: '#2F2F3A',
    textColor: '#FFFFFF',
    mutedColor: '#D6D6DF',
  },
  {
    id: 'azul',
    label: 'Azul',
    bg: '#0068C0',
    bandBg: '#004D91',
    textColor: '#FFFFFF',
    mutedColor: '#DCEEFF',
  },
  {
    id: 'rojo',
    label: 'Rojo',
    bg: '#A61C26',
    bandBg: '#7A121A',
    textColor: '#FFFFFF',
    mutedColor: '#FFDCE0',
  },
  {
    id: 'verde',
    label: 'Verde',
    bg: '#1B6E41',
    bandBg: '#124D2D',
    textColor: '#FFFFFF',
    mutedColor: '#D6F5E4',
  },
  {
    id: 'morado',
    label: 'Morado',
    bg: '#5B2C83',
    bandBg: '#3F1D5C',
    textColor: '#FFFFFF',
    mutedColor: '#ECE0F9',
  },
  {
    id: 'dorado',
    label: 'Dorado',
    bg: '#D4A534',
    bandBg: '#B3851D',
    textColor: '#111111',
    mutedColor: '#2B2006',
  },
] as const;

export const DEFAULT_CARD_STYLE: CardStyleId = 'azul';

/**
 * Devuelve el preset de color para la tarjeta.
 * Migración segura: cualquier valor antiguo o ausente cae limpiamente a 'azul'.
 */
export function getCardStylePreset(styleId?: string | null): CardStylePreset {
  return (
    CARD_STYLE_PRESETS.find((p) => p.id === styleId) ??
    CARD_STYLE_PRESETS.find((p) => p.id === DEFAULT_CARD_STYLE)!
  );
}

/**
 * Clasifica qué tipos de cuenta van en la pestaña "Tarjetas" vs "Cuentas".
 * Tarjetas: crédito, débito, por confirmar.
 * Cuentas: ahorro, corriente, efectivo.
 */
export function isCardAccountType(type: AccountType): boolean {
  return type === 'credito' || type === 'debito' || type === 'por_confirmar';
}

export const CARD_ACCOUNT_TYPES: readonly AccountType[] = [
  'credito',
  'debito',
  'por_confirmar',
];

export const BANK_ACCOUNT_TYPES: readonly AccountType[] = [
  'ahorro',
  'corriente',
  'efectivo',
];

/**
 * Infiere la red de la tarjeta desde marca o texto libre.
 * Si no coincide con Visa, Mastercard o Amex, devuelve null (la tarjeta no muestra red).
 */
export function inferCardNetwork(raw?: string | null): CardNetwork | null {
  const clean = (raw ?? '').trim().toLowerCase();
  if (!clean) return null;
  if (clean.includes('visa')) return 'visa';
  if (clean.includes('master')) return 'mastercard';
  if (clean.includes('amex') || clean.includes('american')) return 'amex';
  return null;
}

export function resolveAccountNetwork(
  acc: Pick<Account, 'cardNetwork' | 'cardBrand' | 'name'>,
): CardNetwork | null {
  if (
    acc.cardNetwork === 'visa' ||
    acc.cardNetwork === 'mastercard' ||
    acc.cardNetwork === 'amex'
  ) {
    return acc.cardNetwork;
  }
  const fromBrand = inferCardNetwork(acc.cardBrand);
  if (fromBrand) return fromBrand;
  return inferCardNetwork(acc.name);
}

/**
 * Formatea los últimos 4 dígitos como "•••• 1234" (SOLO últimos 4 dígitos, nunca más).
 */
export function formatMaskedCardLast4(last4?: string | null): string {
  const digits = (last4 ?? '').replace(/\D/g, '').slice(-4);
  const tail = digits.length === 4 ? digits : digits.padStart(4, '•');
  return `•••• ${tail}`;
}
