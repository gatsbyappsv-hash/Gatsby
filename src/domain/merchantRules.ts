import type { MerchantRule, TransactionType } from './types';

/**
 * Normaliza un nombre de comercio para comparaciones consistentes:
 * quita acentos, pasa a minúsculas y colapsa espacios.
 */
export function normalizeMerchant(raw: string): string {
  return raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function findMatchingMerchantRule(
  merchant: string,
  rules: readonly MerchantRule[],
): MerchantRule | null {
  const normalized = normalizeMerchant(merchant);
  if (!normalized) {
    return null;
  }

  for (const rule of rules) {
    if (rule.merchantNormalized === normalized) {
      return rule;
    }
  }
  return null;
}

export function applyMerchantRuleToDraft(
  draft: {
    merchant: string;
    categoryId: string | null;
    accountId: string | null;
  },
  rules: readonly MerchantRule[],
): {
  categoryId: string | null;
  accountId: string | null;
  matchedRule: MerchantRule | null;
} {
  const matched = findMatchingMerchantRule(draft.merchant, rules);
  if (!matched) {
    return {
      categoryId: draft.categoryId,
      accountId: draft.accountId,
      matchedRule: null,
    };
  }

  return {
    categoryId: draft.categoryId ?? matched.categoryId,
    accountId: draft.accountId ?? matched.accountId,
    matchedRule: matched,
  };
}

/**
 * Genera una clave determinista anti-duplicados preparada para Fases 2 y 3.
 * Para movimientos manuales se incluye un sufijo o timestamp si el usuario
 * registra dos compras idénticas a propósito; para correo se deduplicará por fecha/monto/comercio/cuenta.
 */
export function buildDedupeKey(input: {
  occurredAt: string;
  amountCents: number;
  merchant: string;
  accountId: string | null;
  type: TransactionType;
  source: 'manual' | 'correo';
  uniqueHint?: string;
}): string {
  const datePart = input.occurredAt.slice(0, 10);
  const merchantPart = normalizeMerchant(input.merchant) || 'sin_comercio';
  const accountPart = input.accountId ?? 'sin_cuenta';
  const base = `${datePart}|${input.amountCents}|${input.type}|${accountPart}|${merchantPart}`;
  if (input.source === 'manual' && input.uniqueHint) {
    return `${base}|m:${input.uniqueHint}`;
  }
  return base;
}
