import { filterTransactionsByPeriod, isIncludedExpense } from './budget';
import { getCardStylePreset } from './cardPresets';
import { buildDailySpendSummary, type DailySpendSummary } from './dailySpend';
import { calculatePercent } from './money';
import { normalizeMerchant } from './merchantRules';
import {
  formatYmdIso,
  getRecentPayPeriods,
  type PaydayConfig,
  type PayPeriod,
  type YMD,
} from './payPeriod';
import type { Account, BiweeklyBudget, Category, Transaction } from './types';
import { formatShortPeriodRange, getCategoryDisplayName, tr } from '../i18n/i18n';

export const CATEGORY_CHART_PALETTE = [
  '#0057A3', // azul retro
  '#1F7A3E', // verde
  '#C93B3B', // rojo
  '#8C4A00', // ocre/dorado oscuro
  '#6B3FA0', // morado
  '#007B83', // petróleo
  '#5A6577', // pizarra
] as const;

export interface CategoryDonutSlice {
  categoryId: string | null;
  label: string;
  spentCents: number;
  percent: number;
  color: string;
  patternIndex: number;
}

export interface CategoryDonutData {
  totalSpentCents: number;
  slices: CategoryDonutSlice[];
}

export interface IncomeExpensesSavingsData {
  hasIncome: boolean;
  incomeCents: number;
  expensesCents: number;
  savingsCents: number;
  expensesPercent: number;
  savingsPercent: number;
  overspentCents: number;
}

export interface TrendPeriodPoint {
  period: PayPeriod;
  shortLabel: string;
  spentCents: number;
  isLatest: boolean;
}

export interface SpendingTrendData {
  points: TrendPeriodPoint[];
  latestSpentCents: number;
  maxSpentCents: number;
  hasAnyData: boolean;
}

export interface TopMerchantBar {
  merchantKey: string;
  merchantDisplay: string;
  spentCents: number;
  count: number;
  sharePercent: number;
}

export interface TopMerchantsData {
  totalSpentCents: number;
  bars: TopMerchantBar[];
}

export interface CardSpendBar {
  accountId: string;
  label: string;
  last4: string | null;
  spentCents: number;
  sharePercent: number;
  color: string;
}

export interface CardSpendData {
  totalSpentCents: number;
  bars: CardSpendBar[];
}

/**
 * Gráfico 1: Gasto diario del periodo.
 */
export function buildChart1DailySpend(params: {
  transactions: readonly Transaction[];
  accounts: readonly Account[];
  budget: BiweeklyBudget;
  period: PayPeriod;
  today: YMD;
}): DailySpendSummary {
  return buildDailySpendSummary(params);
}

/**
 * Gráfico 2: Donut de gasto por categoría (top 6 + "Otros" si hay más).
 */
export function buildChart2CategoryDonut(params: {
  transactions: readonly Transaction[];
  accounts: readonly Account[];
  categories: readonly Category[];
  period: PayPeriod;
}): CategoryDonutData {
  const accountsById = new Map(params.accounts.map((a) => [a.id, a]));
  const categoriesById = new Map(params.categories.map((c) => [c.id, c]));

  const expenses = filterTransactionsByPeriod(params.transactions, params.period).filter((tx) =>
    isIncludedExpense(tx, accountsById),
  );

  let totalSpentCents = 0;
  const totals = new Map<string, { id: string | null; label: string; spent: number }>();

  for (const tx of expenses) {
    totalSpentCents += tx.amountCents;
    const cat = tx.categoryId ? categoriesById.get(tx.categoryId) : undefined;
    const key = cat ? cat.id : '__none__';
    const label = cat ? getCategoryDisplayName(cat) : tr('common.noCategory');
    const prev = totals.get(key);
    if (prev) {
      prev.spent += tx.amountCents;
    } else {
      totals.set(key, { id: cat ? cat.id : null, label, spent: tx.amountCents });
    }
  }

  const sorted = [...totals.values()].sort((a, b) => b.spent - a.spent);
  const maxSlices = 6;
  const top = sorted.slice(0, maxSlices);
  if (sorted.length > maxSlices) {
    const restSpent = sorted.slice(maxSlices).reduce((acc, item) => acc + item.spent, 0);
    top.push({ id: '__rest__', label: tr('common.noCategory'), spent: restSpent });
  }

  const slices: CategoryDonutSlice[] = top.map((item, idx) => ({
    categoryId: item.id,
    label: item.label,
    spentCents: item.spent,
    percent: calculatePercent(item.spent, totalSpentCents),
    color: CATEGORY_CHART_PALETTE[idx % CATEGORY_CHART_PALETTE.length],
    patternIndex: idx,
  }));

  return { totalSpentCents, slices };
}

/**
 * Gráfico 3: Ingresos, gastos y ahorro del periodo.
 */
export function buildChart3IncomeExpensesSavings(params: {
  transactions: readonly Transaction[];
  accounts: readonly Account[];
  budget: BiweeklyBudget;
  period: PayPeriod;
}): IncomeExpensesSavingsData {
  const accountsById = new Map(params.accounts.map((a) => [a.id, a]));
  const periodTxs = filterTransactionsByPeriod(params.transactions, params.period);

  let expensesCents = 0;
  let recordedIncomeCents = 0;

  for (const tx of periodTxs) {
    if (isIncludedExpense(tx, accountsById)) {
      expensesCents += tx.amountCents;
    } else if (tx.type === 'ingreso' || tx.type === 'deposito' || tx.type === 'transferencia_recibida') {
      recordedIncomeCents += tx.amountCents;
    }
  }

  const expectedIncome = params.budget.expectedIncomeCents > 0 ? params.budget.expectedIncomeCents : 0;
  const incomeCents = Math.max(expectedIncome, recordedIncomeCents);

  if (incomeCents <= 0) {
    return {
      hasIncome: false,
      incomeCents: 0,
      expensesCents,
      savingsCents: 0,
      expensesPercent: 0,
      savingsPercent: 0,
      overspentCents: 0,
    };
  }

  const savingsCents = Math.max(0, incomeCents - expensesCents);
  const overspentCents = Math.max(0, expensesCents - incomeCents);
  const expensesPercent = Math.min(100, calculatePercent(expensesCents, incomeCents));
  const savingsPercent = Math.max(0, 100 - expensesPercent);

  return {
    hasIncome: true,
    incomeCents,
    expensesCents,
    savingsCents,
    expensesPercent,
    savingsPercent,
    overspentCents,
  };
}

/**
 * Gráfico 4: Tendencia de gasto de los últimos N periodos (por defecto 6).
 */
export function buildChart4SpendingTrend(params: {
  transactions: readonly Transaction[];
  accounts: readonly Account[];
  latestPeriod: PayPeriod;
  paydayConfig: PaydayConfig;
  periodCount?: number;
}): SpendingTrendData {
  const count = Math.max(6, Math.min(8, params.periodCount ?? 6));
  const accountsById = new Map(params.accounts.map((a) => [a.id, a]));
  const periods = getRecentPayPeriods(params.latestPeriod, params.paydayConfig, count);

  const points: TrendPeriodPoint[] = periods.map((p, idx) => {
    const spentCents = filterTransactionsByPeriod(params.transactions, p)
      .filter((tx) => isIncludedExpense(tx, accountsById))
      .reduce((sum, tx) => sum + tx.amountCents, 0);

    return {
      period: p,
      shortLabel: formatShortPeriodRange(formatYmdIso(p.start), formatYmdIso(p.end)),
      spentCents,
      isLatest: idx === periods.length - 1,
    };
  });

  const maxSpentCents = points.reduce((m, pt) => Math.max(m, pt.spentCents), 0);
  const latestSpentCents = points[points.length - 1]?.spentCents ?? 0;

  return {
    points,
    latestSpentCents,
    maxSpentCents,
    hasAnyData: maxSpentCents > 0,
  };
}

/**
 * Gráfico 5: Top 5 comercios del periodo.
 */
export function buildChart5TopMerchants(params: {
  transactions: readonly Transaction[];
  accounts: readonly Account[];
  period: PayPeriod;
}): TopMerchantsData {
  const accountsById = new Map(params.accounts.map((a) => [a.id, a]));
  const expenses = filterTransactionsByPeriod(params.transactions, params.period).filter((tx) =>
    isIncludedExpense(tx, accountsById),
  );

  let totalSpentCents = 0;
  const map = new Map<string, { display: string; spent: number; count: number }>();

  for (const tx of expenses) {
    totalSpentCents += tx.amountCents;
    const display = tx.merchant.trim() || tr('common.noMerchant');
    const key = normalizeMerchant(display) || '__none__';
    const prev = map.get(key);
    if (prev) {
      prev.spent += tx.amountCents;
      prev.count += 1;
    } else {
      map.set(key, { display, spent: tx.amountCents, count: 1 });
    }
  }

  const bars: TopMerchantBar[] = [...map.entries()]
    .map(([merchantKey, entry]) => ({
      merchantKey,
      merchantDisplay: entry.display,
      spentCents: entry.spent,
      count: entry.count,
      sharePercent: calculatePercent(entry.spent, totalSpentCents),
    }))
    .sort((a, b) => b.spentCents - a.spentCents)
    .slice(0, 5);

  return { totalSpentCents, bars };
}

/**
 * Gráfico 6: Gasto por tarjeta/cuenta usando el color preestablecido de cada tarjeta.
 */
export function buildChart6SpendByCard(params: {
  transactions: readonly Transaction[];
  accounts: readonly Account[];
  period: PayPeriod;
}): CardSpendData {
  const accountsById = new Map(params.accounts.map((a) => [a.id, a]));
  const expenses = filterTransactionsByPeriod(params.transactions, params.period).filter((tx) =>
    isIncludedExpense(tx, accountsById),
  );

  let totalSpentCents = 0;
  const map = new Map<string, number>();

  for (const tx of expenses) {
    totalSpentCents += tx.amountCents;
    const key = tx.accountId ?? '__no_card__';
    map.set(key, (map.get(key) ?? 0) + tx.amountCents);
  }

  const bars: CardSpendBar[] = [...map.entries()]
    .map(([accountId, spentCents]) => {
      const acc = accountsById.get(accountId);
      const preset = getCardStylePreset(acc?.cardStyle);
      const baseName = acc ? acc.nickname?.trim() || acc.name : tr('common.noAccount');
      const last4 = acc?.last4 ?? null;
      const label = last4 && !baseName.includes(last4) ? `${baseName} · ${last4}` : baseName;
      return {
        accountId,
        label,
        last4,
        spentCents,
        sharePercent: calculatePercent(spentCents, totalSpentCents),
        color: acc ? preset.bg : '#5A6577',
      };
    })
    .sort((a, b) => b.spentCents - a.spentCents);

  return { totalSpentCents, bars };
}
