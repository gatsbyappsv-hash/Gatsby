import { getCategoryDisplayName, tr } from '../i18n/i18n';
import { filterTransactionsByPeriod, isIncludedExpense } from './budget';
import { calculatePercent, subtractCents } from './money';
import { normalizeMerchant } from './merchantRules';
import { getPreviousPayPeriod, type PaydayConfig, type PayPeriod } from './payPeriod';
import type { Account, Category, Transaction } from './types';

export interface CategorySpendRow {
  categoryId: string | null;
  categoryName: string;
  spentCents: number;
  sharePercent: number;
  count: number;
}

export interface MerchantSpendRow {
  merchantKey: string;
  merchantDisplay: string;
  spentCents: number;
  count: number;
}

export interface PeriodComparison {
  currentPeriod: PayPeriod;
  previousPeriod: PayPeriod;
  currentSpentCents: number;
  previousSpentCents: number;
  diffCents: number;
  diffPercent: number | null; // null si la quincena anterior tuvo gasto 0
}

export interface PeriodReport {
  period: PayPeriod;
  totalSpentCents: number;
  byCategory: CategorySpendRow[];
  comparison: PeriodComparison;
  topMerchants: MerchantSpendRow[];
}

export function buildPeriodReport(params: {
  transactions: readonly Transaction[];
  accounts: readonly Account[];
  categories: readonly Category[];
  period: PayPeriod;
  paydayConfig: PaydayConfig;
  topMerchantLimit?: number;
}): PeriodReport {
  const {
    transactions,
    accounts,
    categories,
    period,
    paydayConfig,
    topMerchantLimit = 10,
  } = params;

  const accountsById = new Map(accounts.map((a) => [a.id, a]));
  const categoriesById = new Map(categories.map((c) => [c.id, c]));

  const currentExpenses = filterTransactionsByPeriod(transactions, period).filter((tx) =>
    isIncludedExpense(tx, accountsById),
  );

  const previousPeriod = getPreviousPayPeriod(period, paydayConfig);
  const previousExpenses = filterTransactionsByPeriod(transactions, previousPeriod).filter((tx) =>
    isIncludedExpense(tx, accountsById),
  );

  let totalSpentCents = 0;
  const catMap = new Map<string, { id: string | null; name: string; spent: number; count: number }>();
  const merchantMap = new Map<string, { display: string; spent: number; count: number }>();

  for (const tx of currentExpenses) {
    totalSpentCents += tx.amountCents;

    const catKey = tx.categoryId && categoriesById.has(tx.categoryId) ? tx.categoryId : '__none__';
    const catName =
      catKey === '__none__'
        ? tr('common.noCategory')
        : getCategoryDisplayName(categoriesById.get(catKey)!);
    const existingCat = catMap.get(catKey);
    if (existingCat) {
      existingCat.spent += tx.amountCents;
      existingCat.count += 1;
    } else {
      catMap.set(catKey, {
        id: catKey === '__none__' ? null : catKey,
        name: catName,
        spent: tx.amountCents,
        count: 1,
      });
    }

    const display = tx.merchant.trim() || tr('common.noMerchant');
    const mKey = normalizeMerchant(display) || '__sin_comercio__';
    const existingM = merchantMap.get(mKey);
    if (existingM) {
      existingM.spent += tx.amountCents;
      existingM.count += 1;
    } else {
      merchantMap.set(mKey, { display, spent: tx.amountCents, count: 1 });
    }
  }

  let previousSpentCents = 0;
  for (const tx of previousExpenses) {
    previousSpentCents += tx.amountCents;
  }

  const diffCents = subtractCents(totalSpentCents, previousSpentCents);
  let diffPercent: number | null = null;
  if (previousSpentCents > 0) {
    diffPercent = Math.round((diffCents * 100) / previousSpentCents);
  }

  const byCategory: CategorySpendRow[] = [...catMap.values()]
    .map((entry) => ({
      categoryId: entry.id,
      categoryName: entry.name,
      spentCents: entry.spent,
      sharePercent: calculatePercent(entry.spent, totalSpentCents),
      count: entry.count,
    }))
    .sort((a, b) => b.spentCents - a.spentCents);

  const topMerchants: MerchantSpendRow[] = [...merchantMap.entries()]
    .map(([merchantKey, entry]) => ({
      merchantKey,
      merchantDisplay: entry.display,
      spentCents: entry.spent,
      count: entry.count,
    }))
    .sort((a, b) => b.spentCents - a.spentCents)
    .slice(0, topMerchantLimit);

  return {
    period,
    totalSpentCents,
    byCategory,
    comparison: {
      currentPeriod: period,
      previousPeriod,
      currentSpentCents: totalSpentCents,
      previousSpentCents,
      diffCents,
      diffPercent,
    },
    topMerchants,
  };
}
