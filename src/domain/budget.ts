import { calculatePercent, subtractCents } from './money';
import {
  getDaysRemainingInPeriod,
  isYmdInPeriod,
  parseYmdIso,
  type PayPeriod,
  type YMD,
} from './payPeriod';
import type {
  Account,
  BiweeklyBudget,
  Category,
  Transaction,
  TransactionType,
} from './types';

export const EXPENSE_TRANSACTION_TYPES: ReadonlySet<TransactionType> = new Set([
  'compra',
  'retiro',
  'transferencia_enviada',
  'pago_servicio',
]);

export const INCOME_TRANSACTION_TYPES: ReadonlySet<TransactionType> = new Set([
  'ingreso',
  'deposito',
  'transferencia_recibida',
]);

export type BudgetAlertLevel = 'ok' | 'warning_80' | 'exceeded_100';

export interface CategoryBudgetBreakdown {
  categoryId: string;
  categoryName: string;
  isDiscretionary: boolean;
  spentCents: number;
  limitCents: number;
  remainingCents: number;
  percent: number;
  alertLevel: BudgetAlertLevel;
}

export interface BudgetSummary {
  expectedIncomeCents: number;
  totalBudgetCents: number;
  totalSpentCents: number;
  totalIncomeCents: number;
  availableCents: number;
  totalPercent: number;
  totalAlertLevel: BudgetAlertLevel;
  discretionaryBudgetCents: number;
  discretionarySpentCents: number;
  discretionaryRemainingCents: number;
  discretionaryPercent: number;
  discretionaryAlertLevel: BudgetAlertLevel;
  essentialSpentCents: number;
  uncategorizedSpentCents: number;
  categoryBreakdowns: CategoryBudgetBreakdown[];
}

export function isExpenseType(type: TransactionType): boolean {
  return EXPENSE_TRANSACTION_TYPES.has(type);
}

export function isIncomeType(type: TransactionType): boolean {
  return INCOME_TRANSACTION_TYPES.has(type);
}

/**
 * Determina si un movimiento cuenta como gasto del usuario.
 * Las tarjetas adicionales con includeInMyExpenses=false quedan excluidas.
 */
export function isIncludedExpense(
  tx: Transaction,
  accountsById: ReadonlyMap<string, Account>,
): boolean {
  if (!isExpenseType(tx.type)) {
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

export function isIncludedIncome(
  tx: Transaction,
  accountsById: ReadonlyMap<string, Account>,
): boolean {
  if (!isIncomeType(tx.type)) {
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

/**
 * Calcula nivel de alerta usando aritmética entera exacta:
 * - >= 100 % -> exceeded_100
 * - >= 80 %  -> warning_80
 * - < 80 %   -> ok
 */
export function getBudgetAlertLevel(
  spentCents: number,
  limitCents: number,
): BudgetAlertLevel {
  if (limitCents <= 0) {
    return 'ok';
  }
  if (spentCents >= limitCents) {
    return 'exceeded_100';
  }
  if (spentCents * 100 >= limitCents * 80) {
    return 'warning_80';
  }
  return 'ok';
}

export function getDisplayDaysRemaining(
  today: YMD,
  period: PayPeriod,
  budget: BiweeklyBudget,
): number {
  if (!budget.isConfigured) {
    return 0;
  }
  return getDaysRemainingInPeriod(today, period);
}

export function filterTransactionsByPeriod(
  transactions: readonly Transaction[],
  period: PayPeriod,
): Transaction[] {
  return transactions.filter((tx) => isYmdInPeriod(parseYmdIso(tx.occurredAt), period));
}

export function evaluateBudgetSummary(params: {
  transactions: readonly Transaction[];
  accounts: readonly Account[];
  categories: readonly Category[];
  budget: BiweeklyBudget;
  period: PayPeriod;
}): BudgetSummary {
  const { transactions, accounts, categories, budget, period } = params;
  const accountsById = new Map(accounts.map((a) => [a.id, a]));
  const categoriesById = new Map(categories.map((c) => [c.id, c]));

  const periodTxs = filterTransactionsByPeriod(transactions, period);

  let totalSpentCents = 0;
  let totalIncomeCents = 0;
  let discretionarySpentCents = 0;
  let uncategorizedSpentCents = 0;
  const spentByCategory = new Map<string, number>();

  for (const tx of periodTxs) {
    if (isIncludedExpense(tx, accountsById)) {
      totalSpentCents += tx.amountCents;
      if (tx.categoryId && categoriesById.has(tx.categoryId)) {
        const cat = categoriesById.get(tx.categoryId)!;
        spentByCategory.set(cat.id, (spentByCategory.get(cat.id) ?? 0) + tx.amountCents);
        if (cat.isDiscretionary) {
          discretionarySpentCents += tx.amountCents;
        }
      } else {
        uncategorizedSpentCents += tx.amountCents;
      }
    } else if (isIncludedIncome(tx, accountsById)) {
      totalIncomeCents += tx.amountCents;
    }
  }

  const essentialSpentCents = subtractCents(totalSpentCents, discretionarySpentCents);

  const sortedCategories = [...categories].sort((a, b) => a.sortOrder - b.sortOrder);
  const categoryBreakdowns: CategoryBudgetBreakdown[] = sortedCategories.map((cat) => {
    const spentCents = spentByCategory.get(cat.id) ?? 0;
    const limitCents = budget.categoryLimits[cat.id] ?? 0;
    const remainingCents = limitCents > 0 ? subtractCents(limitCents, spentCents) : 0;
    const percent = calculatePercent(spentCents, limitCents);
    const alertLevel = getBudgetAlertLevel(spentCents, limitCents);
    return {
      categoryId: cat.id,
      categoryName: cat.name,
      isDiscretionary: cat.isDiscretionary,
      spentCents,
      limitCents,
      remainingCents,
      percent,
      alertLevel,
    };
  });

  const availableCents = subtractCents(budget.totalBudgetCents, totalSpentCents);
  const totalPercent = calculatePercent(totalSpentCents, budget.totalBudgetCents);
  const totalAlertLevel = getBudgetAlertLevel(totalSpentCents, budget.totalBudgetCents);

  const discretionaryRemainingCents = subtractCents(
    budget.discretionaryBudgetCents,
    discretionarySpentCents,
  );
  const discretionaryPercent = calculatePercent(
    discretionarySpentCents,
    budget.discretionaryBudgetCents,
  );
  const discretionaryAlertLevel = getBudgetAlertLevel(
    discretionarySpentCents,
    budget.discretionaryBudgetCents,
  );

  return {
    expectedIncomeCents: budget.expectedIncomeCents,
    totalBudgetCents: budget.totalBudgetCents,
    totalSpentCents,
    totalIncomeCents,
    availableCents,
    totalPercent,
    totalAlertLevel,
    discretionaryBudgetCents: budget.discretionaryBudgetCents,
    discretionarySpentCents,
    discretionaryRemainingCents,
    discretionaryPercent,
    discretionaryAlertLevel,
    essentialSpentCents,
    uncategorizedSpentCents,
    categoryBreakdowns,
  };
}
