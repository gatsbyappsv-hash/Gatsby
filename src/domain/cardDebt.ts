import { isIncludedExpense } from './budget';
import { addCents } from './money';
import type { Account, Transaction } from './types';

export interface CardSummaryRow {
  account: Account;
  displayName: string;
  bankLabel: string;
  /** Compras propias registradas directamente en esta tarjeta. */
  ownSpentCents: number;
  /** Compras provenientes de tarjetas adicionales del mismo banco sumadas a esta tarjeta titular. */
  additionalSpentCents: number;
  /** Total gastado mostrado para esta tarjeta (en la titular incluye adicionales del mismo banco). */
  spentTotalCents: number;
  /** Compras con fecha estrictamente posterior a la fecha de corte más reciente. */
  purchasesAfterCutoffCents: number;
  /** Si esta tarjeta es adicional y sus compras se suman a una titular del mismo banco. */
  rolledIntoTitularCardId: string | null;
  /** Solo las tarjetas de tipo crédito entran en el cálculo de deuda. */
  isCreditCard: boolean;
  hasStatementBalance: boolean;
  /** Saldo oficial de pago de contado del estado de cuenta más reciente. */
  statementBalanceCents: number | null;
  /** Pago mínimo del estado de cuenta más reciente. */
  minimumPaymentCents: number | null;
  /** Fecha de corte más reciente (YYYY-MM-DD). */
  statementDate: string | null;
  /** Fecha de vencimiento / última fecha de pago más reciente (YYYY-MM-DD). */
  paymentDueDate: string | null;
  /**
   * Deuda de la tarjeta:
   * - Solo aplica a tarjetas de tipo "credito" con estado de cuenta.
   * - Fórmula vigente: saldo_contado del último estado de cuenta + compras posteriores a la fecha de corte.
   * - TODO (pagos a tarjeta): no se restan pagos hasta identificar y agregar el patrón real de correo de confirmación de pago.
   */
  debtCents: number | null;
}

export interface AllCardsOverview {
  /** Suma del gasto propio de todas las tarjetas (sin duplicar adicionales). */
  totalSpentAllCardsCents: number;
  /** Suma de deudas de tarjetas de crédito con estado de cuenta. */
  totalDebtAllCreditCardsCents: number;
  /** Cantidad de tarjetas de crédito que ya tienen saldo oficial de estado de cuenta. */
  creditCardsWithBalanceCount: number;
  cards: CardSummaryRow[];
}

function getNormalizedBankKey(acc: Account): string {
  return (acc.bankNameCustom?.trim() || acc.bank).toLowerCase();
}

/**
 * Calcula totales por tarjeta y deuda según las reglas vigentes:
 * 1. Las compras de tarjetas adicionales se suman al total de la tarjeta titular del mismo banco.
 * 2. Solo las tarjetas de tipo "credito" entran en el cálculo de deuda.
 * 3. Deuda de cada tarjeta de crédito = saldo_contado del último estado de cuenta
 *    + compras de esa tarjeta (y adicionales del mismo banco) con fecha posterior a su fecha de corte.
 * 4. No se restan pagos mientras el correo de confirmación de pago esté pendiente (TODO).
 * 5. Retiros sin tarjeta (accountId = null) no se asignan a ninguna tarjeta ni suman a deuda.
 */
export function evaluateCardsOverview(params: {
  accounts: readonly Account[];
  transactions: readonly Transaction[];
}): AllCardsOverview {
  const { accounts, transactions } = params;
  const accountsById = new Map(accounts.map((a) => [a.id, a]));

  // 1. Gasto propio por tarjeta
  const ownSpentByAccountId = new Map<string, number>();
  for (const acc of accounts) {
    ownSpentByAccountId.set(acc.id, 0);
  }
  for (const tx of transactions) {
    if (!tx.accountId || !accountsById.has(tx.accountId)) continue;
    if (!isIncludedExpense(tx, accountsById)) continue;
    const prev = ownSpentByAccountId.get(tx.accountId) ?? 0;
    ownSpentByAccountId.set(tx.accountId, addCents(prev, tx.amountCents));
  }

  // 2. Identificar tarjeta titular principal por banco (prefiere tipo 'credito')
  const titularByBank = new Map<string, Account>();
  for (const acc of accounts) {
    if (acc.holder !== 'propia') continue;
    const key = getNormalizedBankKey(acc);
    const current = titularByBank.get(key);
    if (!current || (current.type !== 'credito' && acc.type === 'credito')) {
      titularByBank.set(key, acc);
    }
  }

  // 3. Acumular compras de tarjetas adicionales por banco hacia la tarjeta titular del mismo banco
  const additionalSpentByTitularId = new Map<string, number>();
  const rolledIntoTitularByAccId = new Map<string, string>();
  const additionalAccountIdsByTitularId = new Map<string, Set<string>>();

  for (const acc of accounts) {
    if (acc.holder !== 'adicional' || !acc.includeInMyExpenses) continue;
    const key = getNormalizedBankKey(acc);
    const titular = titularByBank.get(key);
    if (!titular) continue;
    const addAmt = ownSpentByAccountId.get(acc.id) ?? 0;
    additionalSpentByTitularId.set(
      titular.id,
      addCents(additionalSpentByTitularId.get(titular.id) ?? 0, addAmt),
    );
    rolledIntoTitularByAccId.set(acc.id, titular.id);
    const set = additionalAccountIdsByTitularId.get(titular.id) ?? new Set<string>();
    set.add(acc.id);
    additionalAccountIdsByTitularId.set(titular.id, set);
  }

  let totalSpentAllCardsCents = 0;
  let totalDebtAllCreditCardsCents = 0;
  let creditCardsWithBalanceCount = 0;

  const cards: CardSummaryRow[] = accounts.map((acc) => {
    const ownSpentCents = ownSpentByAccountId.get(acc.id) ?? 0;
    const additionalSpentCents = additionalSpentByTitularId.get(acc.id) ?? 0;
    const spentTotalCents = addCents(ownSpentCents, additionalSpentCents);
    const rolledIntoTitularCardId = rolledIntoTitularByAccId.get(acc.id) ?? null;

    // Evitar doble conteo en el total general: sumar el gasto propio de cada tarjeta incluida
    if (acc.holder === 'propia' || acc.includeInMyExpenses) {
      totalSpentAllCardsCents = addCents(totalSpentAllCardsCents, ownSpentCents);
    }

    const isCreditCard = acc.type === 'credito';
    const hasStatementBalance =
      typeof acc.lastStatementBalanceCents === 'number' &&
      Number.isSafeInteger(acc.lastStatementBalanceCents);
    const statementDate = acc.lastStatementDate ?? null;

    // Compras con fecha estrictamente posterior a la fecha de corte de esta tarjeta
    let purchasesAfterCutoffCents = 0;
    if (isCreditCard && hasStatementBalance && statementDate) {
      const associatedAdditionalIds = additionalAccountIdsByTitularId.get(acc.id);
      for (const tx of transactions) {
        if (!tx.accountId) continue;
        const belongsToCard =
          tx.accountId === acc.id || (associatedAdditionalIds?.has(tx.accountId) ?? false);
        if (!belongsToCard) continue;
        if (!isIncludedExpense(tx, accountsById)) continue;
        const txDay = tx.occurredAt.slice(0, 10);
        if (txDay > statementDate) {
          purchasesAfterCutoffCents = addCents(purchasesAfterCutoffCents, tx.amountCents);
        }
      }
    }

    // Deuda = saldo_contado del último estado de cuenta + compras posteriores a la fecha de corte.
    // TODO (pagos a tarjeta): no restar pagos hasta confirmar e implementar el patrón de correo de pago.
    const debtCents =
      isCreditCard && hasStatementBalance
        ? addCents(acc.lastStatementBalanceCents!, purchasesAfterCutoffCents)
        : null;

    if (debtCents !== null) {
      totalDebtAllCreditCardsCents = addCents(totalDebtAllCreditCardsCents, debtCents);
      creditCardsWithBalanceCount += 1;
    }

    const bankLabel = acc.bankNameCustom?.trim() || acc.bank;
    const displayName = acc.nickname?.trim() || acc.name;

    return {
      account: acc,
      displayName,
      bankLabel,
      ownSpentCents,
      additionalSpentCents,
      spentTotalCents,
      purchasesAfterCutoffCents,
      rolledIntoTitularCardId,
      isCreditCard,
      hasStatementBalance,
      statementBalanceCents: hasStatementBalance ? acc.lastStatementBalanceCents! : null,
      minimumPaymentCents:
        typeof acc.lastStatementMinimumPaymentCents === 'number' &&
        Number.isSafeInteger(acc.lastStatementMinimumPaymentCents)
          ? acc.lastStatementMinimumPaymentCents
          : null,
      statementDate,
      paymentDueDate: acc.lastPaymentDueDate ?? null,
      debtCents,
    };
  });

  return {
    totalSpentAllCardsCents,
    totalDebtAllCreditCardsCents,
    creditCardsWithBalanceCount,
    cards,
  };
}
