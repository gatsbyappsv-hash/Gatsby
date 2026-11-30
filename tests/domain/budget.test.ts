import { describe, expect, it } from 'vitest';
import {
  evaluateBudgetSummary,
  getBudgetAlertLevel,
  getDisplayDaysRemaining,
} from '../../src/domain/budget';
import { getPayPeriodForDate } from '../../src/domain/payPeriod';
import type {
  Account,
  BiweeklyBudget,
  Category,
  Transaction,
} from '../../src/domain/types';

const nowIso = '2026-03-10T10:00:00-06:00';

const accounts: Account[] = [
  {
    id: 'acc-own',
    name: 'BAC Débito',
    bank: 'BAC',
    type: 'debito',
    last4: '1234',
    holder: 'propia',
    includeInMyExpenses: true,
    createdAt: nowIso,
    updatedAt: nowIso,
  },
  {
    id: 'acc-add-excluded',
    name: 'Adicional Mamá',
    bank: 'Cuscatlán',
    type: 'credito',
    last4: '5678',
    holder: 'adicional',
    includeInMyExpenses: false,
    createdAt: nowIso,
    updatedAt: nowIso,
  },
  {
    id: 'acc-add-included',
    name: 'Adicional Incluida',
    bank: 'BAC',
    type: 'credito',
    last4: '9999',
    holder: 'adicional',
    includeInMyExpenses: true,
    createdAt: nowIso,
    updatedAt: nowIso,
  },
];

const categories: Category[] = [
  {
    id: 'cat-super',
    name: 'Supermercado',
    isDiscretionary: false,
    isSystem: true,
    sortOrder: 1,
    createdAt: nowIso,
    updatedAt: nowIso,
  },
  {
    id: 'cat-ocio',
    name: 'Ocio',
    isDiscretionary: true,
    isSystem: true,
    sortOrder: 2,
    createdAt: nowIso,
    updatedAt: nowIso,
  },
];

const budget: BiweeklyBudget = {
  id: 'default',
  expectedIncomeCents: 100000, // $1,000.00
  totalBudgetCents: 60000, // $600.00
  discretionaryBudgetCents: 10000, // $100.00
  categoryLimits: {
    'cat-super': 20000, // $200.00
    'cat-ocio': 10000, // $100.00
  },
  updatedAt: nowIso,
};

function makeTx(partial: Partial<Transaction> & { id: string; amountCents: number }): Transaction {
  return {
    currency: 'USD',
    merchant: 'Comercio',
    occurredAt: '2026-03-05T12:00:00-06:00',
    categoryId: 'cat-super',
    accountId: 'acc-own',
    type: 'compra',
    note: '',
    status: 'confirmado',
    source: 'manual',
    sourceRef: null,
    dedupeKey: partial.id,
    createdAt: nowIso,
    updatedAt: nowIso,
    ...partial,
  };
}

describe('budget (presupuesto, alertas 80%/100%, discrecional y adicionales)', () => {
  it('calcula alertas exactas al 80 % y 100 % sin punto flotante', () => {
    expect(getBudgetAlertLevel(7999, 10000)).toBe('ok');
    expect(getBudgetAlertLevel(8000, 10000)).toBe('warning_80');
    expect(getBudgetAlertLevel(9999, 10000)).toBe('warning_80');
    expect(getBudgetAlertLevel(10000, 10000)).toBe('exceeded_100');
    expect(getBudgetAlertLevel(12500, 10000)).toBe('exceeded_100');
    expect(getBudgetAlertLevel(5000, 0)).toBe('ok');
  });

  it('separa gasto discrecional, excluye tarjetas adicionales desactivadas y filtra por quincena', () => {
    const period = getPayPeriodForDate({ year: 2026, month: 3, day: 10 }, { start1: 1, start2: 16 });
    const txs: Transaction[] = [
      // Gasto esencial propio: $160.00 (80% de $200)
      makeTx({ id: 't1', amountCents: 16000, categoryId: 'cat-super', accountId: 'acc-own' }),
      // Gasto discrecional en adicional incluida: $105.00 (105% de $100)
      makeTx({ id: 't2', amountCents: 10500, categoryId: 'cat-ocio', accountId: 'acc-add-included' }),
      // Gasto en tarjeta adicional EXCLUIDA: no debe sumar
      makeTx({ id: 't3', amountCents: 50000, categoryId: 'cat-ocio', accountId: 'acc-add-excluded' }),
      // Ingreso: no debe contar como gasto
      makeTx({ id: 't4', amountCents: 100000, type: 'ingreso', categoryId: null, accountId: 'acc-own' }),
      // Gasto de otra quincena: no debe sumar
      makeTx({ id: 't5', amountCents: 9999, occurredAt: '2026-03-16T08:00:00-06:00' }),
    ];

    const summary = evaluateBudgetSummary({
      transactions: txs,
      accounts,
      categories,
      budget,
      period,
    });

    expect(summary.totalSpentCents).toBe(26500);
    expect(summary.totalIncomeCents).toBe(100000);
    expect(summary.availableCents).toBe(33500); // 60000 - 26500
    expect(summary.discretionarySpentCents).toBe(10500);
    expect(summary.essentialSpentCents).toBe(16000);
    expect(summary.discretionaryAlertLevel).toBe('exceeded_100');

    const superRow = summary.categoryBreakdowns.find((c) => c.categoryId === 'cat-super')!;
    expect(superRow.spentCents).toBe(16000);
    expect(superRow.percent).toBe(80);
    expect(superRow.alertLevel).toBe('warning_80');

    const ocioRow = summary.categoryBreakdowns.find((c) => c.categoryId === 'cat-ocio')!;
    expect(ocioRow.spentCents).toBe(10500);
    expect(ocioRow.percent).toBe(105);
    expect(ocioRow.alertLevel).toBe('exceeded_100');
  });

  it('muestra 0 días restantes hasta que el usuario guarda su primer presupuesto quincenal', () => {
    const period = getPayPeriodForDate({ year: 2026, month: 3, day: 10 }, { start1: 1, start2: 16 });
    const unconfigured: BiweeklyBudget = { ...budget, isConfigured: false };
    const configured: BiweeklyBudget = { ...budget, isConfigured: true };

    expect(getDisplayDaysRemaining({ year: 2026, month: 3, day: 10 }, period, unconfigured)).toBe(0);
    expect(getDisplayDaysRemaining({ year: 2026, month: 3, day: 10 }, period, configured)).toBe(6);
  });
});
