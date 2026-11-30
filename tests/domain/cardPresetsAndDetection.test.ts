import { describe, expect, it } from 'vitest';
import { detectUnregisteredCardsFromLocalTransactions } from '../../src/domain/cardDetection';
import {
  CARD_STYLE_PRESETS,
  formatMaskedCardLast4,
  getCardStylePreset,
  inferCardNetwork,
  isCardAccountType,
  resolveAccountNetwork,
} from '../../src/domain/cardPresets';
import type { Account, Transaction } from '../../src/domain/types';
import { renderTarjetaPixel } from '../../src/ui/components/TarjetaPixel';

const TS = '2026-03-14T18:00:00-06:00';

describe('cardPresets y privacidad de tarjeta pixel art', () => {
  it('muestra únicamente los últimos 4 dígitos en formato •••• 1234 y nunca más de 4 dígitos reales', () => {
    expect(formatMaskedCardLast4('1234')).toBe('•••• 1234');
    expect(formatMaskedCardLast4('4532123456789012')).toBe('•••• 9012');
    expect(formatMaskedCardLast4('')).toBe('•••• ••••');
  });

  it('separa correctamente Tarjetas (crédito/débito/por confirmar) de Cuentas (ahorro/corriente/efectivo)', () => {
    expect(isCardAccountType('credito')).toBe(true);
    expect(isCardAccountType('debito')).toBe(true);
    expect(isCardAccountType('por_confirmar')).toBe(true);
    expect(isCardAccountType('ahorro')).toBe(false);
    expect(isCardAccountType('corriente')).toBe(false);
    expect(isCardAccountType('efectivo')).toBe(false);
  });

  it('infiere red desde marca o nombre y devuelve null si no se seleccionó red', () => {
    expect(inferCardNetwork('VISA')).toBe('visa');
    expect(inferCardNetwork('Mastercard')).toBe('mastercard');
    expect(inferCardNetwork('American Express')).toBe('amex');
    expect(inferCardNetwork('')).toBeNull();
    expect(inferCardNetwork('Otra')).toBeNull();

    const legacyCard: Pick<Account, 'cardNetwork' | 'cardBrand' | 'name'> = {
      name: 'BAC 4321',
      cardBrand: 'VISA',
    };
    expect(resolveAccountNetwork(legacyCard)).toBe('visa');
    expect(getCardStylePreset(undefined).id).toBe('azul');
  });

  it('incluye únicamente 6 presets de color sin marcas comerciales y migra presets antiguos a azul', () => {
    const ids = CARD_STYLE_PRESETS.map((p) => p.id);
    expect(ids).toEqual(['negro', 'azul', 'rojo', 'verde', 'morado', 'dorado']);
    // Migración segura para tarjetas guardadas anteriormente con preset eliminado
    expect(getCardStylePreset('walmart').id).toBe('azul');
  });

  it('renderiza la tarjeta pixel art solo con banco, red opcional, chip, •••• 1234 y nombre', () => {
    const mcHtml = renderTarjetaPixel({
      displayName: 'Principal',
      bankLabel: 'BAC Credomatic',
      last4: '4321',
      network: 'mastercard',
      styleId: 'azul',
    });
    expect(mcHtml).toContain('BAC Credomatic');
    expect(mcHtml).toContain('•••• 4321');
    expect(mcHtml).toContain('Principal');
    expect(mcHtml).toContain('shape-rendering="crispEdges"');
    expect(mcHtml).toContain('aria-label="Mastercard"');

    const visaHtml = renderTarjetaPixel({
      displayName: 'Diaria',
      bankLabel: 'Banco Cuscatlán',
      last4: '1234',
      network: 'visa',
      styleId: 'negro',
    });
    expect(visaHtml).toContain('>VISA<');

    const amexHtml = renderTarjetaPixel({
      displayName: 'Viajes',
      bankLabel: 'BAC Credomatic',
      last4: '9876',
      network: 'amex',
      styleId: 'dorado',
    });
    expect(amexHtml).toContain('ra-pcard-net-amex');
    expect(amexHtml).toContain('>AMEX<');

    // Sin red elegida -> no renderiza insignia ni "OTRA"
    const noNetHtml = renderTarjetaPixel({
      displayName: 'Ahorros',
      bankLabel: 'BAC Credomatic',
      last4: '5555',
      network: null,
      styleId: 'verde',
    });
    expect(noNetHtml).not.toContain('ra-pcard-network');
    expect(noNetHtml).not.toContain('OTRA');
  });
});

describe('detectUnregisteredCardsFromLocalTransactions', () => {
  it('detecta localmente tarjetas no registradas desde gastos guardados y excluye las ya registradas', () => {
    const existingAccounts: Account[] = [
      {
        id: 'acc-1',
        name: 'BAC 4321',
        bank: 'BAC',
        type: 'credito',
        last4: '4321',
        holder: 'propia',
        includeInMyExpenses: true,
        createdAt: TS,
        updatedAt: TS,
      },
    ];

    const localTxs: Transaction[] = [
      {
        id: 't1',
        amountCents: 1_500,
        currency: 'USD',
        merchant: 'Café',
        occurredAt: TS,
        categoryId: 'cat-otros',
        accountId: 'acc-1',
        type: 'compra',
        note: '',
        status: 'confirmado',
        source: 'correo',
        sourceRef: 'm1',
        detectedBank: 'BAC',
        detectedLast4: '4321',
        detectedCardBrand: 'VISA',
        dedupeKey: 'k1',
        createdAt: TS,
        updatedAt: TS,
      },
      {
        id: 't2',
        amountCents: 2_000,
        currency: 'USD',
        merchant: 'Super',
        occurredAt: TS,
        categoryId: 'cat-otros',
        accountId: null,
        type: 'compra',
        note: '',
        status: 'confirmado',
        source: 'correo',
        sourceRef: 'm2',
        detectedBank: 'Cuscatlán',
        detectedLast4: '5678',
        detectedCardBrand: null,
        dedupeKey: 'k2',
        createdAt: TS,
        updatedAt: TS,
      },
      {
        id: 't3',
        amountCents: 3_000,
        currency: 'USD',
        merchant: 'Farmacia',
        occurredAt: TS,
        categoryId: 'cat-otros',
        accountId: null,
        type: 'compra',
        note: '',
        status: 'confirmado',
        source: 'correo',
        sourceRef: 'm3',
        detectedBank: 'Cuscatlán',
        detectedLast4: '5678',
        detectedCardBrand: 'Mastercard',
        dedupeKey: 'k3',
        createdAt: TS,
        updatedAt: TS,
      },
      {
        id: 't4',
        amountCents: 6_000,
        currency: 'USD',
        merchant: 'ATM',
        occurredAt: TS,
        categoryId: 'cat-otros',
        accountId: null,
        type: 'retiro',
        note: '',
        status: 'confirmado',
        source: 'correo',
        sourceRef: 'm4',
        detectedBank: null,
        detectedLast4: null,
        dedupeKey: 'k4',
        createdAt: TS,
        updatedAt: TS,
      },
    ];

    const detected = detectUnregisteredCardsFromLocalTransactions(localTxs, existingAccounts);
    expect(detected).toHaveLength(1);
    expect(detected[0].bank).toBe('Cuscatlán');
    expect(detected[0].last4).toBe('5678');
    expect(detected[0].txCount).toBe(2);
    expect(detected[0].inferredNetwork).toBe('mastercard');
    expect(detected[0].inferredType).toBe('por_confirmar');
  });
});
