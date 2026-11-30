import { describe, expect, it } from 'vitest';
import { evaluateCardsOverview } from '../../src/domain/cardDebt';
import type { Account, Transaction } from '../../src/domain/types';

function makeAccount(overrides: Partial<Account> = {}): Account {
  return {
    id: 'acc-1',
    name: 'BAC 4321',
    nickname: null,
    bank: 'BAC',
    bankNameCustom: null,
    cardBrand: null,
    type: 'por_confirmar',
    last4: '4321',
    holder: 'propia',
    includeInMyExpenses: true,
    lastStatementBalanceCents: null,
    lastStatementMinimumPaymentCents: null,
    lastStatementDate: null,
    lastPaymentDueDate: null,
    createdAt: '2026-03-01T10:00:00-06:00',
    updatedAt: '2026-03-01T10:00:00-06:00',
    ...overrides,
  };
}

function makeTx(overrides: Partial<Transaction> = {}): Transaction {
  return {
    id: 'tx-1',
    type: 'compra',
    amountCents: 1_000,
    currency: 'USD',
    occurredAt: '2026-03-10T12:00:00-06:00',
    categoryId: 'cat-otros',
    accountId: 'acc-1',
    merchant: 'Comercio',
    note: '',
    source: 'correo',
    sourceRef: 'msg-1',
    dedupeKey: 'dedupe-1',
    status: 'confirmado',
    createdAt: '2026-03-10T12:00:00-06:00',
    updatedAt: '2026-03-10T12:00:00-06:00',
    ...overrides,
  };
}

describe('evaluateCardsOverview', () => {
  it('calcula deuda de crédito como saldo_contado + compras con fecha posterior al corte (sin restar pagos)', () => {
    const creditCard = makeAccount({
      id: 'acc-cred',
      type: 'credito',
      nickname: 'Principal',
      lastStatementBalanceCents: 84_025, // $840.25 saldo_contado
      lastStatementMinimumPaymentCents: 3_250,
      lastStatementDate: '2026-03-12',
      lastPaymentDueDate: '2026-04-04',
    });
    const debitCard = makeAccount({
      id: 'acc-deb',
      name: 'BAC 9999',
      last4: '9999',
      type: 'debito',
      lastStatementBalanceCents: 10_000, // débito nunca entra a deuda
    });
    const unconfirmedCard = makeAccount({
      id: 'acc-unc',
      name: 'Cuscatlán 1234',
      bank: 'Cuscatlán',
      last4: '1234',
      type: 'por_confirmar',
    });

    const txs: Transaction[] = [
      // Antes del corte (no se suma a saldo_contado)
      makeTx({
        id: 't-before',
        accountId: 'acc-cred',
        amountCents: 5_000,
        occurredAt: '2026-03-10T12:00:00-06:00',
      }),
      // Exactamente el día del corte (no es posterior -> no se suma a saldo_contado)
      makeTx({
        id: 't-same-day',
        accountId: 'acc-cred',
        amountCents: 4_000,
        occurredAt: '2026-03-12T18:00:00-06:00',
      }),
      // Posterior al corte -> SÍ se suma a saldo_contado ($120.00)
      makeTx({
        id: 't-after',
        accountId: 'acc-cred',
        amountCents: 12_000,
        occurredAt: '2026-03-14T14:22:10-06:00',
      }),
      // Depósito / pago posterior al corte -> NO se resta todavía (pagos a tarjeta pendiente)
      makeTx({
        id: 't-pay',
        type: 'deposito',
        accountId: 'acc-cred',
        amountCents: 30_000,
        occurredAt: '2026-03-15T10:00:00-06:00',
      }),
      // Compra débito
      makeTx({ id: 't-deb', accountId: 'acc-deb', amountCents: 5_000 }),
      // Retiro sin tarjeta (accountId: null): NO se asigna a ninguna tarjeta ni entra a deuda
      makeTx({
        id: 't-cash',
        type: 'retiro',
        accountId: null,
        amountCents: 6_000,
        occurredAt: '2026-03-16T11:30:45-06:00',
      }),
    ];

    const res = evaluateCardsOverview({
      accounts: [creditCard, debitCard, unconfirmedCard],
      transactions: txs,
    });

    // Total gastado en tarjetas excluye el retiro sin tarjeta ($60) y el depósito
    expect(res.totalSpentAllCardsCents).toBe(26_000);
    // Deuda = $840.25 + $120.00 (solo compras posteriores a 2026-03-12, sin restar pagos) = $960.25
    expect(res.totalDebtAllCreditCardsCents).toBe(96_025);
    expect(res.creditCardsWithBalanceCount).toBe(1);

    const credRow = res.cards.find((c) => c.account.id === 'acc-cred')!;
    expect(credRow.displayName).toBe('Principal');
    expect(credRow.isCreditCard).toBe(true);
    expect(credRow.purchasesAfterCutoffCents).toBe(12_000);
    expect(credRow.debtCents).toBe(96_025);
    expect(credRow.minimumPaymentCents).toBe(3_250);
    expect(credRow.statementDate).toBe('2026-03-12');
    expect(credRow.paymentDueDate).toBe('2026-04-04');

    const debRow = res.cards.find((c) => c.account.id === 'acc-deb')!;
    expect(debRow.isCreditCard).toBe(false);
    expect(debRow.debtCents).toBeNull();

    const uncRow = res.cards.find((c) => c.account.id === 'acc-unc')!;
    expect(uncRow.isCreditCard).toBe(false);
    expect(uncRow.debtCents).toBeNull();
  });

  it('suma las compras de la tarjeta adicional a la titular del mismo banco (incluyendo posteriores al corte en deuda)', () => {
    const titular = makeAccount({
      id: 'acc-tit',
      name: 'Cuscatlán 1234',
      bank: 'Cuscatlán',
      last4: '1234',
      type: 'credito',
      holder: 'propia',
      lastStatementBalanceCents: 100_000,
      lastStatementDate: '2026-03-10',
    });
    const adicional = makeAccount({
      id: 'acc-adi',
      name: 'Cuscatlán 5678',
      bank: 'Cuscatlán',
      last4: '5678',
      type: 'por_confirmar',
      holder: 'adicional',
      includeInMyExpenses: true,
    });

    const txs: Transaction[] = [
      makeTx({
        id: 't1',
        accountId: 'acc-tit',
        amountCents: 10_000,
        occurredAt: '2026-03-09T10:00:00-06:00', // antes del corte
      }),
      makeTx({
        id: 't2',
        accountId: 'acc-adi',
        amountCents: 4_500,
        occurredAt: '2026-03-15T10:00:00-06:00', // posterior al corte
      }),
    ];

    const res = evaluateCardsOverview({ accounts: [titular, adicional], transactions: txs });

    const titRow = res.cards.find((c) => c.account.id === 'acc-tit')!;
    const adiRow = res.cards.find((c) => c.account.id === 'acc-adi')!;

    expect(titRow.ownSpentCents).toBe(10_000);
    expect(titRow.additionalSpentCents).toBe(4_500);
    expect(titRow.spentTotalCents).toBe(14_500);
    expect(titRow.purchasesAfterCutoffCents).toBe(4_500);
    expect(titRow.debtCents).toBe(104_500);

    expect(adiRow.ownSpentCents).toBe(4_500);
    expect(adiRow.rolledIntoTitularCardId).toBe('acc-tit');
    expect(adiRow.debtCents).toBeNull();

    // Total general entre todas las tarjetas no duplica los $45.00 de la adicional
    expect(res.totalSpentAllCardsCents).toBe(14_500);
  });

  it('devuelve debtCents = null para tarjeta de crédito cuando falta el estado de cuenta', () => {
    const creditWithoutStmt = makeAccount({ id: 'acc-c', type: 'credito' });
    const res = evaluateCardsOverview({
      accounts: [creditWithoutStmt],
      transactions: [makeTx({ accountId: 'acc-c', amountCents: 2_500 })],
    });
    expect(res.cards[0].debtCents).toBeNull();
    expect(res.creditCardsWithBalanceCount).toBe(0);
  });
});
