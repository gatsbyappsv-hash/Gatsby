import { describe, expect, it } from 'vitest';
import {
  buildChart1DailySpend,
  buildChart2CategoryDonut,
  buildChart3IncomeExpensesSavings,
  buildChart4SpendingTrend,
  buildChart5TopMerchants,
  buildChart6SpendByCard,
} from '../../src/domain/dashboardCharts';
import { getPayPeriodForDate } from '../../src/domain/payPeriod';
import type { Account, BiweeklyBudget, Category, Transaction } from '../../src/domain/types';

const now = '2026-11-29T10:00:00-06:00';

const categories: Category[] = [
  { id: 'cat-comida', name: 'Comida', isDiscretionary: true, isSystem: true, sortOrder: 1, createdAt: now, updatedAt: now },
  { id: 'cat-supermercado', name: 'Supermercado', isDiscretionary: false, isSystem: true, sortOrder: 2, createdAt: now, updatedAt: now },
];

const accounts: Account[] = [
  {
    id: 'acc-1',
    name: 'Banco Alfa 1111',
    nickname: 'Tarjeta Azul',
    bank: 'BAC',
    type: 'credito',
    last4: '1111',
    cardStyle: 'azul',
    holder: 'propia',
    includeInMyExpenses: true,
    createdAt: now,
    updatedAt: now,
  },
  {
    id: 'acc-2',
    name: 'Banco Beta 2222',
    nickname: 'Tarjeta Roja',
    bank: 'Otro',
    bankNameCustom: 'Banco Beta',
    type: 'debito',
    last4: '2222',
    cardStyle: 'rojo',
    holder: 'propia',
    includeInMyExpenses: true,
    createdAt: now,
    updatedAt: now,
  },
];

const transactions: Transaction[] = [
  {
    id: 'tx-1',
    amountCents: 2500,
    currency: 'USD',
    merchant: 'Café Norte',
    occurredAt: '2026-11-18T09:00:00-06:00',
    categoryId: 'cat-comida',
    accountId: 'acc-1',
    type: 'compra',
    note: '',
    status: 'confirmado',
    source: 'manual',
    sourceRef: null,
    dedupeKey: 'k1',
    createdAt: now,
    updatedAt: now,
  },
  {
    id: 'tx-2',
    amountCents: 7500,
    currency: 'USD',
    merchant: 'Mercado Central',
    occurredAt: '2026-11-22T15:00:00-06:00',
    categoryId: 'cat-supermercado',
    accountId: 'acc-2',
    type: 'compra',
    note: '',
    status: 'confirmado',
    source: 'manual',
    sourceRef: null,
    dedupeKey: 'k2',
    createdAt: now,
    updatedAt: now,
  },
  {
    id: 'tx-prev',
    amountCents: 4000,
    currency: 'USD',
    merchant: 'Café Norte',
    occurredAt: '2026-11-05T10:00:00-06:00',
    categoryId: 'cat-comida',
    accountId: 'acc-1',
    type: 'compra',
    note: '',
    status: 'confirmado',
    source: 'manual',
    sourceRef: null,
    dedupeKey: 'k3',
    createdAt: now,
    updatedAt: now,
  },
];

const budget: BiweeklyBudget = {
  id: 'default',
  isConfigured: true,
  expectedIncomeCents: 50000,
  totalBudgetCents: 30000,
  discretionaryBudgetCents: 10000,
  categoryLimits: {},
  updatedAt: now,
};

describe('Dashboard — Agregaciones de los 6 gráficos pixel art', () => {
  const cfg = { mode: 'biweekly' as const, start1: 1, start2: 16 };
  const period = getPayPeriodForDate({ year: 2026, month: 11, day: 29 }, cfg);

  it('Gráfico 1: suma gasto diario del periodo', () => {
    const res = buildChart1DailySpend({
      transactions,
      accounts,
      budget,
      period,
      today: { year: 2026, month: 11, day: 29 },
    });
    expect(res.totalSpentCents).toBe(10000);
    expect(res.hasExpenses).toBe(true);
    expect(res.days).toHaveLength(15);
  });

  it('Gráfico 2: calcula donut por categoría ordenado de mayor a menor', () => {
    const res = buildChart2CategoryDonut({ transactions, accounts, categories, period });
    expect(res.totalSpentCents).toBe(10000);
    expect(res.slices).toHaveLength(2);
    expect(res.slices[0].spentCents).toBe(7500);
    expect(res.slices[0].percent).toBe(75);
    expect(res.slices[1].percent).toBe(25);
  });

  it('Gráfico 3: calcula ingresos, gastos y ahorro y detecta cuando falta ingreso', () => {
    const withIncome = buildChart3IncomeExpensesSavings({ transactions, accounts, budget, period });
    expect(withIncome.hasIncome).toBe(true);
    expect(withIncome.incomeCents).toBe(50000);
    expect(withIncome.expensesCents).toBe(10000);
    expect(withIncome.savingsCents).toBe(40000);

    const noIncome = buildChart3IncomeExpensesSavings({
      transactions,
      accounts,
      budget: { ...budget, expectedIncomeCents: 0 },
      period,
    });
    expect(noIncome.hasIncome).toBe(false);
  });

  it('Gráfico 4: construye tendencia de los últimos 6 periodos terminando en el actual', () => {
    const res = buildChart4SpendingTrend({
      transactions,
      accounts,
      latestPeriod: period,
      paydayConfig: cfg,
      periodCount: 6,
    });
    expect(res.points).toHaveLength(6);
    expect(res.points[5].isLatest).toBe(true);
    expect(res.points[5].spentCents).toBe(10000);
    expect(res.points[4].spentCents).toBe(4000);
  });

  it('Gráfico 5: ordena top 5 comercios por monto', () => {
    const res = buildChart5TopMerchants({ transactions, accounts, period });
    expect(res.bars).toHaveLength(2);
    expect(res.bars[0].merchantDisplay).toBe('Mercado Central');
    expect(res.bars[0].spentCents).toBe(7500);
  });

  it('Gráfico 6: agrupa gasto por tarjeta conservando el color de cada tarjeta', () => {
    const res = buildChart6SpendByCard({ transactions, accounts, period });
    expect(res.bars).toHaveLength(2);
    expect(res.bars[0].last4).toBe('2222');
    expect(res.bars[0].spentCents).toBe(7500);
    expect(res.bars[1].last4).toBe('1111');
    expect(res.bars[0].color).not.toBe(res.bars[1].color);
  });
});
