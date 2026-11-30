import { describe, expect, it } from 'vitest';
import {
  applyMerchantRuleToDraft,
  buildDedupeKey,
  findMatchingMerchantRule,
  normalizeMerchant,
} from '../../src/domain/merchantRules';
import type { MerchantRule } from '../../src/domain/types';

const nowIso = '2026-03-10T10:00:00-06:00';

const rules: MerchantRule[] = [
  {
    id: 'r1',
    merchantNormalized: 'super selectos',
    merchantDisplay: 'Súper Selectos',
    categoryId: 'cat-super',
    accountId: 'acc-bac',
    createdAt: nowIso,
    updatedAt: nowIso,
  },
  {
    id: 'r2',
    merchantNormalized: 'pupuseria la bendicion',
    merchantDisplay: 'Pupusería La Bendición',
    categoryId: 'cat-comida',
    accountId: null,
    createdAt: nowIso,
    updatedAt: nowIso,
  },
];

describe('merchantRules (reglas de comercio y clave anti-duplicados)', () => {
  it('normaliza acentos, mayúsculas y espacios extra', () => {
    expect(normalizeMerchant('  Súper   SELECTOS! ')).toBe('super selectos');
    expect(normalizeMerchant('Pupusería La Bendición')).toBe('pupuseria la bendicion');
  });

  it('encuentra regla coincidente aunque cambien tildes o mayúsculas', () => {
    const match = findMatchingMerchantRule('SUPER  SELECTOS', rules);
    expect(match?.id).toBe('r1');
    expect(findMatchingMerchantRule('Desconocido', rules)).toBeNull();
  });

  it('aplica categoría y cuenta opcional sin sobrescribir lo que ya eligió el usuario', () => {
    const applied = applyMerchantRuleToDraft(
      { merchant: 'Súper Selectos', categoryId: null, accountId: null },
      rules,
    );
    expect(applied.categoryId).toBe('cat-super');
    expect(applied.accountId).toBe('acc-bac');

    const preserved = applyMerchantRuleToDraft(
      { merchant: 'Súper Selectos', categoryId: 'cat-otros', accountId: null },
      rules,
    );
    expect(preserved.categoryId).toBe('cat-otros');
    expect(preserved.accountId).toBe('acc-bac');
  });

  it('genera claves anti-duplicados deterministas para correo y únicas si manual tiene hint', () => {
    const emailKey1 = buildDedupeKey({
      occurredAt: '2026-03-10T14:22:00-06:00',
      amountCents: 1550,
      merchant: 'Súper Selectos',
      accountId: 'acc-bac',
      type: 'compra',
      source: 'correo',
    });
    const emailKey2 = buildDedupeKey({
      occurredAt: '2026-03-10T19:00:00-06:00',
      amountCents: 1550,
      merchant: 'super selectos',
      accountId: 'acc-bac',
      type: 'compra',
      source: 'correo',
    });
    expect(emailKey1).toBe(emailKey2);

    const manualKey1 = buildDedupeKey({
      occurredAt: '2026-03-10T14:22:00-06:00',
      amountCents: 1550,
      merchant: 'Súper Selectos',
      accountId: 'acc-bac',
      type: 'compra',
      source: 'manual',
      uniqueHint: 'u1',
    });
    const manualKey2 = buildDedupeKey({
      occurredAt: '2026-03-10T14:22:00-06:00',
      amountCents: 1550,
      merchant: 'Súper Selectos',
      accountId: 'acc-bac',
      type: 'compra',
      source: 'manual',
      uniqueHint: 'u2',
    });
    expect(manualKey1).not.toBe(manualKey2);
  });
});
