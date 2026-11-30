import { sumCents } from './money';
import {
  addDays,
  compareYmd,
  diffDays,
  formatYmdDisplay,
  formatYmdIso,
  parseYmdIso,
  type PayPeriod,
  type YMD,
} from './payPeriod';
import type {
  Account,
  BiweeklyBudget,
  Transaction,
  TransactionType,
} from './types';

/**
 * Tipos de movimiento contabilizados en el gráfico de gasto diario del Dashboard:
 * compras, retiros y pagos de servicio (sin ingresos, depósitos ni transferencias recibidas).
 */
export const DASHBOARD_DAILY_EXPENSE_TYPES: ReadonlySet<TransactionType> = new Set([
  'compra',
  'retiro',
  'pago_servicio',
]);

export interface DailySpendBar {
  dateIso: string; // YYYY-MM-DD
  dateDisplay: string; // DD/MM/AAAA
  dayNumber: number; // 1..31
  spentCents: number;
  count: number;
  isToday: boolean;
  isFuture: boolean;
  exceedsDailyBudget: boolean;
}

export interface DailySpendSummary {
  period: PayPeriod;
  totalDays: number;
  elapsedDays: number;
  days: DailySpendBar[];
  totalSpentCents: number;
  dailyAverageCents: number;
  dailyBudgetCents: number | null;
  maxBarCents: number;
  hasExpenses: boolean;
}

export function isDashboardExpense(
  tx: Transaction,
  accountsById: ReadonlyMap<string, Account>,
): boolean {
  if (!DASHBOARD_DAILY_EXPENSE_TYPES.has(tx.type)) {
    return false;
  }
  if (tx.accountId) {
    const account = accountsById.get(tx.accountId);
    if (account && account.holder === 'adicional' && !account.includeInMyExpenses) {
      return false;
    }
  }
  return true;
}

export function buildDailySpendSummary(params: {
  transactions: readonly Transaction[];
  accounts: readonly Account[];
  budget: BiweeklyBudget;
  period: PayPeriod;
  today: YMD;
}): DailySpendSummary {
  const { transactions, accounts, budget, period, today } = params;
  const accountsById = new Map(accounts.map((a) => [a.id, a]));
  const totalDays = diffDays(period.start, period.end) + 1;

  const dailyBudgetCents =
    budget.isConfigured && budget.totalBudgetCents > 0
      ? Math.round(budget.totalBudgetCents / totalDays)
      : null;

  const bucketByDate = new Map<string, { spentCents: number; count: number }>();

  for (const tx of transactions) {
    if (!isDashboardExpense(tx, accountsById)) {
      continue;
    }
    const txYmd = parseYmdIso(tx.occurredAt);
    if (compareYmd(txYmd, period.start) < 0 || compareYmd(txYmd, period.end) > 0) {
      continue;
    }
    // Días futuros se muestran vacíos
    if (compareYmd(txYmd, today) > 0) {
      continue;
    }
    const key = formatYmdIso(txYmd);
    const existing = bucketByDate.get(key);
    if (existing) {
      existing.spentCents += tx.amountCents;
      existing.count += 1;
    } else {
      bucketByDate.set(key, { spentCents: tx.amountCents, count: 1 });
    }
  }

  const days: DailySpendBar[] = [];
  let elapsedDays = 0;

  for (let i = 0; i < totalDays; i++) {
    const d = addDays(period.start, i);
    const cmp = compareYmd(d, today);
    const isToday = cmp === 0;
    const isFuture = cmp > 0;
    if (!isFuture) {
      elapsedDays += 1;
    }
    const dateIso = formatYmdIso(d);
    const bucket = isFuture ? undefined : bucketByDate.get(dateIso);
    const spentCents = bucket?.spentCents ?? 0;
    const count = bucket?.count ?? 0;
    const exceedsDailyBudget =
      !isFuture && dailyBudgetCents !== null && spentCents > dailyBudgetCents;

    days.push({
      dateIso,
      dateDisplay: formatYmdDisplay(d),
      dayNumber: d.day,
      spentCents,
      count,
      isToday,
      isFuture,
      exceedsDailyBudget,
    });
  }

  const totalSpentCents = sumCents(days.map((d) => d.spentCents));
  const dailyAverageCents = elapsedDays > 0 ? Math.round(totalSpentCents / elapsedDays) : 0;
  const maxBarCents = Math.max(
    dailyBudgetCents ?? 0,
    ...days.map((d) => d.spentCents),
  );
  const hasExpenses = days.some((d) => d.count > 0);

  return {
    period,
    totalDays,
    elapsedDays,
    days,
    totalSpentCents,
    dailyAverageCents,
    dailyBudgetCents,
    maxBarCents,
    hasExpenses,
  };
}
