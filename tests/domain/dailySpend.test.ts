import { describe, expect, it } from 'vitest';
import { buildDailySpendSummary } from '../../src/domain/dailySpend';
import { getPayPeriodForDate } from '../../src/domain/payPeriod';
import type { Account, BiweeklyBudget, Transaction } from '../../src/domain/types';

const nowIso = '2026-03-10T10:00:00-06:00';

const accounts: Account[] = [
  {
    id: 'acc-own',
    name: 'Cuenta Propia',
    bank: 'BAC',
    type: 'debito',
    last4: '1111',
    holder: 'propia',
    includeInMyExpenses: true,
    createdAt: nowIso,
    updatedAt: nowIso,
  },
  {
    id: 'acc-add-off',
    name: 'Adicional Excluida',
    bank: 'Cuscatlán',
    type: 'credito',
    last4: '2222',
    holder: 'adicional',
    includeInMyExpenses: false,
    createdAt: nowIso,
    updatedAt: nowIso,
  },
  {
    id: 'acc-add-on',
    name: 'Adicional Incluida',
    bank: 'BAC',
    type: 'credito',
    last4: '3333',
    holder: 'adicional',
    includeInMyExpenses: true,
    createdAt: nowIso,
    updatedAt: nowIso,
  },
];

function makeTx(partial: Partial<Transaction> & { id: string; amountCents: number }): Transaction {
  return {
    currency: 'USD',
    merchant: 'Comercio',
    occurredAt: '2026-03-05T12:00:00-06:00',
    categoryId: 'cat-comida',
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

describe('dailySpend (Dashboard — gasto diario de la quincena)', () => {
  const period = getPayPeriodForDate({ year: 2026, month: 3, day: 10 }, { start1: 1, start2: 16 });
  const today = { year: 2026, month: 3, day: 10 };

  it('devuelve estado vacío sin gastos ni línea de presupuesto cuando no hay presupuesto guardado', () => {
    const emptyBudget: BiweeklyBudget = {
      id: 'default',
      isConfigured: false,
      expectedIncomeCents: 0,
      totalBudgetCents: 0,
      discretionaryBudgetCents: 0,
      categoryLimits: {},
      updatedAt: nowIso,
    };

    const res = buildDailySpendSummary({
      transactions: [],
      accounts,
      budget: emptyBudget,
      period,
      today,
    });

    expect(res.totalDays).toBe(15);
    expect(res.elapsedDays).toBe(10);
    expect(res.hasExpenses).toBe(false);
    expect(res.totalSpentCents).toBe(0);
    expect(res.dailyAverageCents).toBe(0);
    expect(res.dailyBudgetCents).toBeNull();
    expect(res.days.find((d) => d.dateIso === '2026-03-10')?.isToday).toBe(true);
    expect(res.days.filter((d) => d.isFuture).length).toBe(5);
  });

  it('agrega compras, retiros y pagos de servicio por día, excluye entradas/adicionales apagadas y marca días sobre presupuesto diario', () => {
    const budget: BiweeklyBudget = {
      id: 'default',
      isConfigured: true,
      expectedIncomeCents: 90000,
      totalBudgetCents: 45000, // $450 / 15 días = $30.00 diarios (3000 centavos)
      discretionaryBudgetCents: 10000,
      categoryLimits: {},
      updatedAt: nowIso,
    };

    const txs: Transaction[] = [
      // Día 3: compra $20 + pago_servicio $15 = $35 (supera $30)
      makeTx({ id: 't1', amountCents: 2000, occurredAt: '2026-03-03T09:00:00-06:00', type: 'compra' }),
      makeTx({ id: 't2', amountCents: 1500, occurredAt: '2026-03-03T18:00:00-06:00', type: 'pago_servicio' }),
      // Día 5: retiro $25 en adicional incluida (bajo $30)
      makeTx({
        id: 't3',
        amountCents: 2500,
        occurredAt: '2026-03-05T11:00:00-06:00',
        type: 'retiro',
        accountId: 'acc-add-on',
      }),
      // Día 5: adicional EXCLUIDA $100 -> no suma
      makeTx({
        id: 't4',
        amountCents: 10000,
        occurredAt: '2026-03-05T14:00:00-06:00',
        type: 'compra',
        accountId: 'acc-add-off',
      }),
      // Día 6: ingreso / depósito / transferencia recibida -> no suma
      makeTx({ id: 't5', amountCents: 50000, occurredAt: '2026-03-06T10:00:00-06:00', type: 'ingreso' }),
      makeTx({ id: 't6', amountCents: 20000, occurredAt: '2026-03-06T12:00:00-06:00', type: 'deposito' }),
      makeTx({
        id: 't7',
        amountCents: 10000,
        occurredAt: '2026-03-06T13:00:00-06:00',
        type: 'transferencia_recibida',
      }),
      // Día futuro (12 de marzo) -> queda vacío
      makeTx({ id: 't8', amountCents: 4000, occurredAt: '2026-03-12T10:00:00-06:00', type: 'compra' }),
    ];

    const res = buildDailySpendSummary({
      transactions: txs,
      accounts,
      budget,
      period,
      today,
    });

    expect(res.dailyBudgetCents).toBe(3000);
    expect(res.totalSpentCents).toBe(6000); // 3500 + 2500
    expect(res.dailyAverageCents).toBe(600); // 6000 / 10 días transcurridos
    expect(res.hasExpenses).toBe(true);

    const day3 = res.days.find((d) => d.dateIso === '2026-03-03')!;
    expect(day3.spentCents).toBe(3500);
    expect(day3.count).toBe(2);
    expect(day3.exceedsDailyBudget).toBe(true);

    const day5 = res.days.find((d) => d.dateIso === '2026-03-05')!;
    expect(day5.spentCents).toBe(2500);
    expect(day5.count).toBe(1);
    expect(day5.exceedsDailyBudget).toBe(false);

    const day6 = res.days.find((d) => d.dateIso === '2026-03-06')!;
    expect(day6.spentCents).toBe(0);
    expect(day6.count).toBe(0);

    const day12 = res.days.find((d) => d.dateIso === '2026-03-12')!;
    expect(day12.isFuture).toBe(true);
    expect(day12.spentCents).toBe(0);
  });
});
